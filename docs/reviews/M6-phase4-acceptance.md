# M6 Phase4 验收报告（AC-8/9 + protocol 4）

> 结论：**可发布**，无 P0/P1。Phase 4 已实现并通过最终门禁 `p4-gate7`（2026-12-09 18:06–18:14 CST，12 项串行 exit 0）；**Phase 4 PR #15 已合并**（merge commit `9f99fecfec3a1ed9af862e5b887175b739465e67`，短 `9f99fec`），review 修复代码 head `384a211`，交用户审、**不 merge 阶段已结束**；历史基线（非当前权威）`p4-gate6`（Phase 4 review 前 head（省略哈希））、`p4-gate5`（HEAD `f235161`）与 `p4-gate3`（HEAD `fdc09f0`，Phase 3 合并基线）。

## 1. 基线与冻结边界

- 基线：**PR #10 已合并**（mergeCommit `fdc09f0ae584e4ee53032bf0a430c268899bb452`，短 `fdc09f0`，`main@fdc09f0`，历史 `p4-gate3` 基线）；分支 `feat/m6-phase4-run`；最终门禁 `p4-gate7` 后，**PR #15 已合并** `9f99fec`，review 修复代码 head `384a211`，不 merge 阶段已结束。
- M1/protocol 1、M2/protocol 2、M3/protocol 3 冻结不变；不新增 ErrorCode；GraphIR v1 与 `parseGraph().strict()` 不变；初始画布仍 5 节点 / 1 连线；不写 ROSWORK；不新增事件通道。

## 2. 范围与非范围

- **范围**：一键 Build/Run（RunPanel + `toolbar-run`）、Visualizer RViz/Gazebo/None（none 空 argv + warning）、每节点 dry-run 启动入口（DriverNode 卡片 `driver-start`）、stdout/stderr ring buffer 日志（protocol 4）、显式确认 + 默认 dry-run、进程组 + starttime 回收；issues #11/#12/#13/#14 修复。
- **非范围**：改 M1/M2/M3 协议、新 ErrorCode、GraphIR 变更、ROSWORK 写入、真跑 colcon/launch、通用代码编辑器、DDS 抓包、SSE/WebSocket。

## 3. 交付清单

- 前端：`apps/web/src/execution/{RunPanel.tsx,model.ts,RunPanel.test.tsx,model.test.ts}`、`apps/web/src/services/m2Client.ts`（`ExecutionLogsData.protocol: 4`）、`apps/web/src/App.tsx`（`toolbar-run`）、`apps/web/src/workspace/{mockTransport.ts,mockTransport.test.ts}`。
- 后端：`services/rosui-agent/api/execution_routes.py`（`POST /api/execution/logs`）、`services/rosui-agent/execution/{process.py,templates.py}`（ring buffer、日志抓取、PGID + starttime 回收）。
- 测试：`e2e/{m6-run.spec.ts,m6-nodes.spec.ts,binding.spec.ts}`；issues 相关 `services/rosui-agent/api/v3_routes.py`、`scanner/topic_scanner.py` 及单测。
- 文档：plan / protocol4 / 本验收报告 / README / backlog。

## 4. 门禁表（`p4-gate7`，2026-12-09 18:06–18:14 CST）

12 项串行 exit 0；PR #15 已合并 `9f99fec`，review 修复代码 head `384a211`。

| 项 | 结果 |
|---|---|
| `corepack pnpm build` | 0（Vite 241 modules） |
| `corepack pnpm check` | 0（IR 5/5） |
| 全量 vitest | 34 files / 204 tests |
| Python agent / project / root | 104（103 passed + 1 skipped，agent）/ 23 / 127（126 passed + 1 skipped，root） |
| `python3 -m py_compile` | 45 个 tracked py 全通过（本次改动 2 个） |
| `server.py --help` | 0 |
| 默认全量 e2e | 86 tests → 84 passed + 2 skipped + 0 failed（138s / 2.3m；Phase 5 新增用例另计） |
| 重点 spec | binding 5 / m6-run 8 / m6-nodes 7 / lod 5 / workspace-shell 4 / m4-inspector 1 全绿 |
| 隔离 perf | 2 passed（约 650–700ms / 270–300ms，测量时点 2026-12-09T18:20 CST，dragAvg 0.0125，200 节点 / 149 连线，保留 `<0.85×full` 阈值结论） |
| `git diff --check` | 0 |
| 端口/进程 | 干净 |
| 初始画布 | 5 节点 / 1 连线 |

历史基线（**非当前权威**）：`p4-gate6`（2026-12-09 17:51–17:55 CST，12 项串行 exit 0，Phase 4 review 前 head（省略哈希））为 build 1.13s、vitest 34 files / 203 tests、Python 102 passed + 1 skipped (agent) / 23 / 125 passed + 1 skipped (root)、py_compile 5、perf full 668.2ms / placeholder 262.8ms、e2e 86 → 84 passed + 2 skipped（143s / 2.4m）；`p4-gate5`（2026-12-09 16:46–16:49 CST，12 项串行 exit 0，HEAD `f235161`）为 build 1.14s、vitest 34 files / 200 tests、Python 101 passed + 1 skipped (agent) / 23 / 124 passed + 1 skipped (root)、py_compile 5、perf full 660.2ms / placeholder 273.2ms、e2e 84 tests（历史，82 通过 + 2 skipped，136s）；`p4-gate3`（2026-12-09 14:31 CST，12 项串行 exit 0，HEAD `fdc09f0`）为 build 1.13s、vitest 34 files / 198 tests、Python 98 passed + 1 skipped (agent) / 23 / 121 passed + 1 skipped (root)、py_compile 8、perf full 698.7ms / placeholder 290.4ms、e2e 84 tests（历史，82 通过 + 2 skipped）。

## 5. AC 逐条证据

| AC | 证据 |
|---|---|
| AC-8 一键 Build/Run | `toolbar-run` 聚焦展开 `run-panel`（m6-run 8/8）；dry-run plan 只出 argv、不调 start（m6-run 第 1 条）；显式确认后 start → running → stop；Visualizer `none` 空 argv + warning（第 3 条）；logs 轮询渲染 `run-log-line` 并在 stop 后记 `exitCode=0`（第 5 条） |
| AC-9 每节点启动 | 4 个 `driver-card`、3 个 `driver-start`，禁用态不参与启动；点击只走 dry-run plan（toast `dry-run argv: ros2 run`），不调 `/api/execution/start`（m6-nodes 7/7）；进程独立 PGID、starttime 回收；不写 ROSWORK |

## 6. 协议边界（protocol 4）

- 仅 `POST /api/execution/logs` 成功响应 `data.protocol=4`；body `{processId, after?}`；`lines` 为 `seq > after` 的日志；`nextSeq` 是**下一条待分配序号**（最后已消费 `seq = nextSeq - 1`）；`running`/`exitCode`/`truncated` 随快照返回。
- 后端 ring buffer 每进程 2000 行上限，仅内存，丢弃后置 `truncated=true`；序号不回退。前端仅展示最近 500 行（`LOG_DISPLAY_LIMIT`），UI 有 `run-log-limit` 提示（不代表后端只保留 500 行），截断时显示 `run-log-truncated`；新日志到达时距底 ≤40px 自动跟随（否则保持用户滚动位置）。
- 日志读取按 8192-byte 固定块以 `read1` 逐块扫描（可用字节即返回，运行中实时可见），单行超过 8192 bytes 即截断丢弃该行剩余内容并置 `truncated=true`（避免无换行长行峰值），前端按 `seq` 去重合并轮询批次；ProcessRegistry 上限 128 条、仅淘汰已退出且最老记录（running 永不淘汰），淘汰后旧 `processId` 再查 `/logs` 返回 `NOT_FOUND`；`launchFile` 不得以 `-` 开头（否则 `BAD_REQUEST`）；visualizer `none` 空 argv 且 start 拒绝。以上均为 PR #15 review 修复的实现语义。
- 日志口为 `protocol:4`；M2 的 plan/start/stop/processes 仍 `protocol:2`（旧路由不变）；M3 三条路由仍 `protocol:3`；M1 health 仍 `protocol:1/mode:'m1'`；envelope `{ok,data?,error?}` 与 9 个 ErrorCode 不变。
- 附录见 [`docs/M6-phase4-protocol4.md`](../M6-phase4-protocol4.md)。

## 7. Issue 修复映射

| Issue | 修复 | 证据 |
|---|---|---|
| #11 v3 `file/read` 软链逃逸 | 先 `lstat` 拒绝 root 内软链（即使 realpath 仍白名单），`O_NOFOLLOW`/`fstat`/1MB 复核；FIFO `O_NONBLOCK` 快速失败 | v3_routes 单测 + p4-gate7 vitest 34/204 |
| #12 topic scan 超时 | 总预算 10s / 每 topic 剩余超时，耗尽回传已采集结果并 warning | topic_scanner 单测 + e2e |
| #13 Phase 3 文档语义 | HEAD/加固语义同步到 protocol3 附录与 Phase 3 验收报告 | 文档 diff |
| #14 +Topic 循环 / 畸形 `.rosui.json` | 新增 e2e 覆盖 +Topic 循环，并对畸形文件降级渲染（不崩溃、保留可恢复提示），非硬拒绝 | m6-nodes / binding e2e，默认全量 86 tests（84 passed + 2 skipped） |

## 8. 安全与风险

- 默认 dry-run；真执行需解除设置 + 显式确认 + `allowExecute=true`；未真跑 colcon/launch；PGID + starttime 回收；并发/重复守卫；子进程 env 白名单。
- 低风险 P2：日志 ring buffer 仅内存、后端 2000 行上限、前端展示 500 行（`LOG_DISPLAY_LIMIT` + `run-log-limit` 提示）；8192 bytes 逐块读取单行截断、128 条历史进程淘汰（仅退出进程，淘汰后旧 `processId` 查日志 `NOT_FOUND`）、距底 ≤40px 自动跟随、`launchFile` 禁 `-` 开头均已在 PR #15 review 修复中落地；真执行默认 dry-run、未真跑 colcon/launch；per-node Stop 仍走 RunPanel（卡片 start 为 dry-run plan 入口）；product “用户已编辑时忽略迟到 init” 为另行评估项。
- 本轮遗留 P2（详见 backlog T-039）：rviz/gazebo 的 mock e2e 已覆盖（task-68 完成，非真启动）；跨进程日志隔离 e2e、true colcon smoke 未做；日志单行整行读取已改为 8192-byte 逐块 `read1` 读取（task-67 单测已补齐并通过 p4-gate7 验证）。
- token 不进前端 bundle；端口/进程干净；不写 ROSWORK。

## 9. 发布方式

S1–S6 合成**单个 Phase 4 PR #15 并已合并**（merge commit `9f99fecfec3a1ed9af862e5b887175b739465e67`，短 `9f99fec`；review 修复代码 head `384a211`），交用户审、**不 merge 阶段已结束**；未经当前对话明确授权不 push。
