# M6 Phase4 实施计划（已实现，p4-gate7 通过）

> 状态：**已实现并通过最终门禁 `p4-gate7`**（2026-12-09 18:06–18:14 CST，12 项串行 exit 0）。**Phase 4 PR #15 已合并**（merge commit `9f99fecfec3a1ed9af862e5b887175b739465e67`，短 `9f99fec`），review 修复代码 head `384a211`，交用户审、**不 merge 阶段已结束**。历史基线（非当前权威）`p4-gate6`（2026-12-09 17:51–17:55 CST，Phase 4 review 前 head（省略哈希））、`p4-gate5`（HEAD `f235161`）与 `p4-gate3`（2026-12-09 14:31 CST，HEAD `fdc09f0`，即 Phase 3 合并基线）。能力与协议细节以本文与 [`docs/M6-phase4-protocol4.md`](M6-phase4-protocol4.md) 为准；M1/protocol 1、M2/protocol 2、M3/protocol 3 冻结不变。
> 基线：**PR #10 已合并**，mergeCommit `fdc09f0ae584e4ee53032bf0a430c268899bb452`（短 `fdc09f0`，`main@fdc09f0`）；分支 `feat/m6-phase4-run`。
> 依据：`docs/M6-落地方案.md`（Phase 4 / AC-8、AC-9）、`docs/M6-phase2-protocol2.md`、`docs/M6-phase3-protocol3.md`（附录格式与冻结边界）。
> 发布：**Phase 4 单个 PR #15 已合并**（merge commit `9f99fecfec3a1ed9af862e5b887175b739465e67`，短 `9f99fec`；review 修复代码 head `384a211`），交用户审、**不 merge 阶段已结束**。

## 1. 范围 / 非范围

**范围**：一键 Build/Run（RunPanel + 工具栏 `toolbar-run`）、Visualizer RViz/Gazebo/None（`none` 产生空 argv + warning）、每节点 dry-run 启动入口（DriverNode 卡片 `driver-start` 只走 plan）、进程 stdout/stderr ring buffer 日志（`POST /api/execution/logs` 成功 `data.protocol=4`）、显式确认 + 默认 dry-run、进程组 + starttime 回收；同时修复 issues #11/#12/#13/#14（v3 `file/read` 拒绝 root 内软链、FIFO `O_NONBLOCK` 快速失败、`O_NOFOLLOW`/`fstat`/1MB；topic scan 总预算 10s/剩余超时；Phase 3 文档 HEAD/加固语义；+Topic 循环与畸形 `.rosui.json` e2e 覆盖）。

**非范围**：M1/protocol 1、M2/protocol 2、M3/protocol 3 的字段与语义变更；新增 ErrorCode；GraphIR 变更；ROSWORK 源文件写入；真跑 colcon/launch/RViz/Gazebo；通用代码编辑器；DDS 抓包；SSE/WebSocket；初始画布仍 5 节点 / 1 连线。

## 2. AC-8 / AC-9 完成表

| AC | 验收点 | 结果 |
|---|---|---|
| AC-8 一键 Build/Run | 工具栏 `toolbar-run` 聚焦并展开 RunPanel；build/launch 走 plan →（显式确认）→ start → `execution/logs` 轮询；Visualizer 三选 RViz/Gazebo/None，`none` 空 argv + warning；默认 dry-run 只预览 argv，不启动进程 | ✅ 已实现，m6-run 8/8 覆盖 |
| AC-9 每节点启动 | DriverNode 卡片 `driver-start` 提供 dry-run plan 入口（toast `dry-run argv: ros2 run`）；禁用驱动不参与启动；真执行/Stop 仍在 RunPanel；进程独立 PGID，starttime 校验回收，`ps`/`/proc` 无残留；不写 ROSWORK | ✅ 已实现，m6-nodes 7/7 覆盖 |

## 3. 交付清单

- 前端：`apps/web/src/execution/{RunPanel.tsx,model.ts,RunPanel.test.tsx,model.test.ts}`、`apps/web/src/services/m2Client.ts`（`ExecutionLogsData.protocol: 4`）、`apps/web/src/App.tsx`（`toolbar-run`）、`apps/web/src/workspace/{mockTransport.ts,mockTransport.test.ts}`。
- 后端：`services/rosui-agent/api/execution_routes.py`（`POST /api/execution/logs`）、`services/rosui-agent/execution/{process.py,templates.py}`（ring buffer、日志抓取、PGID + starttime 回收）。
- 测试：`e2e/{m6-run.spec.ts,m6-nodes.spec.ts,binding.spec.ts}`；issues #11–#14 相关 `services/rosui-agent/api/v3_routes.py`、`scanner/topic_scanner.py` 与单测。
- 文档：`docs/M6-phase4-plan.md`、`docs/M6-phase4-protocol4.md`、`docs/reviews/M6-phase4-acceptance.md`、`README.md`、`docs/backlog.md`。

## 4. 安全边界

- 默认 dry-run：未带显式确认只返回 plan；真执行需前端设置 opt-out + `run-confirm-accept` + `allowExecute=true`；未真跑 colcon/launch。
- 进程隔离：`start_new_session` 独立 PGID，`/proc` starttime 校验后回收；重复 argv+cwd 与并发上限（8）守卫；子进程 env 白名单。
- 日志仅内存 ring buffer（后端上限 2000 行），`truncated=true` 表示已有行被丢弃；前端仅展示最近 500 行（`LOG_DISPLAY_LIMIT`），UI 以 `run-log-limit` 提示，截断时提示 `run-log-truncated`；单行超过 8192 bytes 按 8192-byte 块逐块读取并截断（避免无换行长行整行峰值）、历史进程淘汰上限 128 条（仅退出进程，running 永不淘汰；被淘汰的旧 `processId` 再查 `/logs` 返回 `NOT_FOUND`）、日志自动跟随（距底 ≤40px）均已在 PR #15 review 修复中落地。agent 重启后进程与日志不持久化。
- v3 加固：root 内软链一律 `PATH_ESCAPE`；FIFO 以 `O_NONBLOCK` 快速失败；`O_NOFOLLOW` + `fstat(S_ISREG)` + 1MB 复核；topic scan 总预算 10s / 每 topic 剩余超时；不写 ROSWORK。
- token 仍由 dispatch 校验，不进前端 bundle；不新增 ErrorCode，错误复用既有 9 个。

## 5. 门禁 `p4-gate7`（权威）

2026-12-09 18:06–18:14 CST，12 项串行 exit 0；PR #15 已合并 `9f99fec`，review 修复代码 head `384a211`。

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

历史基线（**非当前权威**）：`p4-gate6`（2026-12-09 17:51–17:55 CST，12 项串行 exit 0，Phase 4 review 前 head（省略哈希））为 build 0（Vite 241 modules，1.13s）、check 0、vitest 34 files / 203 tests、Python 102 passed + 1 skipped (agent) / 23 / 125 passed + 1 skipped (root)、py_compile 45 个 tracked py 全通过（本次改动 2 个）、默认全量 e2e 86 → 84 passed + 2 skipped + 0 failed（143s / 2.4m）、perf 2 passed（full 668.2ms / placeholder 262.8ms，dragAvg 0.015/0.0125）、diff --check 0、端口/进程干净、初始 5 节点 / 1 连线；`p4-gate5`（2026-12-09 16:46–16:49 CST，12 项串行 exit 0，HEAD `f235161`）为 build 0（Vite 241 modules，1.14s）、check 0、vitest 34 files / 200 tests、Python 101 passed + 1 skipped (agent) / 23 / 124 passed + 1 skipped (root)、py_compile 5 个本次改动 py、默认全量 e2e 84 tests（历史，82 通过 + 2 skipped + 0 failed，136s / 2.3m）、perf 2 passed（full 660.2ms / placeholder 273.2ms）、diff --check 0、端口/进程干净、初始 5 节点 / 1 连线；`p4-gate3`（2026-12-09 14:31 CST，12 项串行 exit 0，HEAD `fdc09f0`，即 Phase 3 合并基线）为 build 0（Vite 241 modules，1.13s）、check 0、vitest 34 files / 198 tests、Python 98 passed + 1 skipped (agent) / 23 / 121 passed + 1 skipped (root)、py_compile 8、默认全量 e2e 84 tests（历史，82 通过 + 2 skipped + 0 failed）、perf 2 passed（full 698.7ms / placeholder 290.4ms，dragAvg 0.015/0.015）、diff --check 0、端口/进程干净、初始 5 节点 / 1 连线。

## 6. 风险

- 低风险 P2：日志 ring buffer 仅内存、2000 行上限，超出即 `truncated=true`；真执行默认 dry-run，未真跑 colcon/launch；per-node Stop 仍走 RunPanel（卡片 start 为 dry-run plan 入口）；product “用户已编辑时忽略迟到 init” 是另行评估项。
- Phase 4 PR #15 已合并 `9f99fec`，review 修复代码 head `384a211`；不 merge 阶段已结束。

## 7. 发布方式

S1–S6 合成**单个 Phase 4 PR #15 并已合并**（merge commit `9f99fecfec3a1ed9af862e5b887175b739465e67`，短 `9f99fec`；review 修复代码 head `384a211`），交用户审、**不 merge 阶段已结束**；未经当前对话明确授权不 push。
