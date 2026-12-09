# M6 Phase4 验收报告（AC-8/9 + protocol 4）

> 结论：**可发布**，无 P0/P1。Phase 4 已实现并通过最终门禁 `p4-gate5`（2026-12-09 16:46–16:49 CST，12 项串行 exit 0，HEAD 全程 `f235161`）；历史基线 `p4-gate3`（HEAD `fdc09f0`，Phase 3 合并基线）非当前权威。**Phase 4 PR #15 已开**（初始 head `f235161`，state=`OPEN`），review 修复后的最终 head 以 GitHub PR `headRefOid` 为准，不写死未发生的后续 hash；单 PR 交用户审，**不 merge**。

## 1. 基线与冻结边界

- 基线：**PR #10 已合并**（mergeCommit `fdc09f0ae584e4ee53032bf0a430c268899bb452`，短 `fdc09f0`，`main@fdc09f0`，历史 `p4-gate3` 基线）；分支 `feat/m6-phase4-run`；最终门禁 `p4-gate5` 全程 HEAD `f235161`，PR #15 初始 head `f235161`、review 修复后的最终 head 以 `headRefOid` 为准。
- M1/protocol 1、M2/protocol 2、M3/protocol 3 冻结不变；不新增 ErrorCode；GraphIR v1 与 `parseGraph().strict()` 不变；初始画布仍 5 节点 / 1 连线；不写 ROSWORK；不新增事件通道。

## 2. 范围与非范围

- **范围**：一键 Build/Run（RunPanel + `toolbar-run`）、Visualizer RViz/Gazebo/None（none 空 argv + warning）、每节点 dry-run 启动入口（DriverNode 卡片 `driver-start`）、stdout/stderr ring buffer 日志（protocol 4）、显式确认 + 默认 dry-run、进程组 + starttime 回收；issues #11/#12/#13/#14 修复。
- **非范围**：改 M1/M2/M3 协议、新 ErrorCode、GraphIR 变更、ROSWORK 写入、真跑 colcon/launch、通用代码编辑器、DDS 抓包、SSE/WebSocket。

## 3. 交付清单

- 前端：`apps/web/src/execution/{RunPanel.tsx,model.ts,RunPanel.test.tsx,model.test.ts}`、`apps/web/src/services/m2Client.ts`（`ExecutionLogsData.protocol: 4`）、`apps/web/src/App.tsx`（`toolbar-run`）、`apps/web/src/workspace/{mockTransport.ts,mockTransport.test.ts}`。
- 后端：`services/rosui-agent/api/execution_routes.py`（`POST /api/execution/logs`）、`services/rosui-agent/execution/{process.py,templates.py}`（ring buffer、日志抓取、PGID + starttime 回收）。
- 测试：`e2e/{m6-run.spec.ts,m6-nodes.spec.ts,binding.spec.ts}`；issues 相关 `services/rosui-agent/api/v3_routes.py`、`scanner/topic_scanner.py` 及单测。
- 文档：plan / protocol4 / 本验收报告 / README / backlog。

## 4. 门禁表（`p4-gate5`，2026-12-09 16:46–16:49 CST）

12 项串行 exit 0，HEAD 全程 `f235161`（PR #15 初始 head，review 修复后最终 head 以 `headRefOid` 为准）。

| 项 | 结果 |
|---|---|
| `corepack pnpm build` | 0（Vite 241 modules，1.14s） |
| `corepack pnpm check` | 0（IR 5/5） |
| 全量 vitest | 34 files / 200 tests |
| Python agent / project / root | 102（101 passed + 1 skipped）/ 23 / 125（124 passed + 1 skipped） |
| `python3 -m py_compile` | 5 个本次改动 py |
| `server.py --help` | 0 |
| 默认全量 e2e | 84 tests → 82 passed + 2 skipped + 0 failed（136s / 2.3m） |
| 重点 spec | binding / m6-run / m6-nodes / lod / workspace-shell / m4-inspector 全绿 |
| 隔离 perf | 2 passed（full 660.2ms / placeholder 273.2ms，dragAvg 0.0125/0.010） |
| `git diff --check` | 0 |
| 端口/进程 | 干净 |
| 初始画布 | 5 节点 / 1 连线 |

历史基线（**非当前权威**）：`p4-gate3`（2026-12-09 14:31 CST，12 项串行 exit 0，HEAD `fdc09f0`）为 build 1.13s、vitest 34 files / 198 tests、Python agent 99 / project 23 / root 122、py_compile 8、perf full 698.7ms / placeholder 290.4ms、e2e 84 → 82 passed + 2 skipped。

## 5. AC 逐条证据

| AC | 证据 |
|---|---|
| AC-8 一键 Build/Run | `toolbar-run` 聚焦展开 `run-panel`（m6-run 6/6）；dry-run plan 只出 argv、不调 start（m6-run 第 1 条）；显式确认后 start → running → stop；Visualizer `none` 空 argv + warning（第 3 条）；logs 轮询渲染 `run-log-line` 并在 stop 后记 `exitCode=0`（第 5 条） |
| AC-9 每节点启动 | 4 个 `driver-card`、3 个 `driver-start`，禁用态不参与启动；点击只走 dry-run plan（toast `dry-run argv: ros2 run`），不调 `/api/execution/start`（m6-nodes 7/7）；进程独立 PGID、starttime 回收；不写 ROSWORK |

## 6. 协议边界（protocol 4）

- 仅 `POST /api/execution/logs` 成功响应 `data.protocol=4`；body `{processId, after?}`；`lines` 为 `seq > after` 的日志；`nextSeq` 是**下一条待分配序号**（最后已消费 `seq = nextSeq - 1`）；`running`/`exitCode`/`truncated` 随快照返回。
- 后端 ring buffer 每进程 2000 行上限，仅内存，丢弃后置 `truncated=true`；序号不回退。前端仅展示最近 500 行（`LOG_DISPLAY_LIMIT`），UI 有 `run-log-limit` 提示（不代表后端只保留 500 行）。
- 单行日志超过 8192 bytes 截断并置 `truncated=true`、历史进程仅淘汰已退出且最老记录（running 永不淘汰）、visualizer `none` 空 argv 且 start 拒绝，均为 PR #15 review 修复的实现语义，已由 `p4-gate5` 验证。
- 日志口为 `protocol:4`；M2 的 plan/start/stop/processes 仍 `protocol:2`（旧路由不变）；M3 三条路由仍 `protocol:3`；M1 health 仍 `protocol:1/mode:'m1'`；envelope `{ok,data?,error?}` 与 9 个 ErrorCode 不变。
- 附录见 [`docs/M6-phase4-protocol4.md`](../M6-phase4-protocol4.md)。

## 7. Issue 修复映射

| Issue | 修复 | 证据 |
|---|---|---|
| #11 v3 `file/read` 软链逃逸 | 先 `lstat` 拒绝 root 内软链（即使 realpath 仍白名单），`O_NOFOLLOW`/`fstat`/1MB 复核；FIFO `O_NONBLOCK` 快速失败 | v3_routes 单测 + p4-gate5 vitest 34/200 |
| #12 topic scan 超时 | 总预算 10s / 每 topic 剩余超时，耗尽回传已采集结果并 warning | topic_scanner 单测 + e2e |
| #13 Phase 3 文档语义 | HEAD/加固语义同步到 protocol3 附录与 Phase 3 验收报告 | 文档 diff |
| #14 +Topic 循环 / 畸形 `.rosui.json` | 新增 e2e 覆盖 +Topic 循环，并对畸形文件降级渲染（不崩溃、保留可恢复提示），非硬拒绝 | m6-nodes / binding e2e，默认全量 84 tests |

## 8. 安全与风险

- 默认 dry-run；真执行需解除设置 + 显式确认 + `allowExecute=true`；未真跑 colcon/launch；PGID + starttime 回收；并发/重复守卫；子进程 env 白名单。
- 低风险 P2：日志 ring buffer 仅内存、后端 2000 行上限、前端展示 500 行（`LOG_DISPLAY_LIMIT` + `run-log-limit` 提示）；8192 bytes 单行截断与历史进程淘汰（仅退出进程）已在 PR #15 review 修复中落地并经 `p4-gate5` 验证；真执行默认 dry-run、未真跑 colcon/launch；per-node Stop 仍走 RunPanel（卡片 start 为 dry-run plan 入口）；product “用户已编辑时忽略迟到 init” 为另行评估项。
- token 不进前端 bundle；端口/进程干净；不写 ROSWORK。

## 9. 发布方式

S1–S6 合成**单个 Phase 4 PR #15**（初始 head `f235161`，OPEN），交用户审，**不 merge**；review 修复后的最终 head 以 PR `headRefOid` 为准；未经当前对话明确授权不 push。
