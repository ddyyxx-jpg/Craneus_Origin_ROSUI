# M6 Phase 5 最终审查报告（四视角终审）

> 结论：**可发布，无 P0/P1**。残余 P2 不阻塞发布，详见 §4。
>
> 基线：分支 `feat/m6-phase5-review`，基线 `main@9f99fec`（PR #15 merge commit `9f99fecfec3a1ed9af862e5b887175b739465e67`，短 `9f99fec`）；Phase 5 PR #19 已合并，**最终交付 head `1894626`、合并提交 `e37b96f`**（`main@e37b96f`）；本轮不 commit / 不 push。
>
> 权威门禁：`p5-gate2`，2026-12-09 18:59 CST 起，12 项验收全绿；预检/收尾脚本聚合 exit 1 系自检误判，事实均复核通过；当时执行 HEAD 为 Phase 5 交付链，最终交付 head `1894626`、合并提交 `e37b96f`；数字见 §6 与 [`docs/reviews/M6-acceptance.md`](M6-acceptance.md)。`p5-gate`（2026-12-09 18:37–18:42 CST，HEAD `9f99fec`）作为历史基线保留。

## 1. 审查范围与方法

- 范围：Phase 5 独立复审（p5-review）、issues #16/#17/#18 修复、M6-AC-1..10 最终验收、文档定稿；对 Phase 1–4 已交付能力做回归级四视角审读，不新增协议、不改 GraphIR、不新增 ErrorCode。
- 冻结边界：M1 / protocol 1、M2 / protocol 2、M3 / protocol 3、M4 / protocol 4 不变；初始画布仍 5 节点 / 1 连线；不写 ROSWORK；不引入 sudo / shell 执行；旧 `data-testid` 未弱化。
- 方法：只读静态审读 + 修复 diff 复核 + 权威门禁 `p5-gate2` 结果 + 验收 grep；未执行真编译 / 真启动（原因见 §4）。

## 2. 四视角结论

### 2.1 UI / 产品视角 — VERDICT: PASS（无 P0/P1，残余 P2 不阻塞）

- 一键 Build/Run（`toolbar-run` → `run-panel`）、Visualizer 三选、每节点 dry-run 启动入口、日志面板与截断提示均为既有交付；Phase 5 仅修日志自动跟随生命周期缺口（#16）并补 e2e（#18）。
- #16 修复：`apps/web/src/execution/RunPanel.tsx` 在 `processId` 变化/卸载时重置 `followLogsRef` / `followUnseenRef` / `followMetricsRef`，首次追加前用容器实际 metrics 兜底判定贴底，用户显式 `onScroll` 后不再被兜底覆盖；单测覆盖"追加前 metrics 判定、显式滚动状态保持"。
- 产品取舍：per-node Stop 仍统一走 RunPanel（卡片 start 为 dry-run plan 入口），记为 P2；"用户已编辑时忽略迟到 init" 仍为另行评估项，不在 Phase 5 范围。

### 2.2 ROS / 安全视角 — VERDICT: PASS（无 P0/P1，残余 P2 不阻塞）

- 默认 dry-run；真执行需解除设置 + 显式确认 + `allowExecute=true`；进程独立 PGID + `/proc` starttime 回收；`launchFile` 不得以 `-` 开头；token 不进前端 bundle。
- ROSWORK 全程只读；`v3 file/read` 拒 root 内软链、FIFO 快速失败、`O_NOFOLLOW`/`fstat`/1MB 复核；topic scan 总预算 10s/剩余超时；未引入 sudo、shell、DDS 抓包或新事件通道。
- 真编译 / 真启动 / 真实 ROSWORK smoke 未执行：未获当前对话明确授权，按 D9 以"未执行 + 原因"结项（P2）。

### 2.3 协议 / 契约视角 — VERDICT: PASS（无 P0/P1，残余 P2 不阻塞）

- `POST /api/execution/logs` 成功响应 `data.protocol=4`；`lines` / `nextSeq`（下一条待分配序号）/ `running` / `exitCode` / `truncated` 字段不变；M2 plan/start/stop/processes 仍 `protocol:2`，M3 三路由仍 `protocol:3`，health 仍 `protocol:1/mode:'m1'`；envelope 与 9 个 ErrorCode 不变。
- Phase 5 未改协议字段，仅补 mock 的 burst 日志能力（`window.__rosuiM2LogBurst`，600/2100 行）与 >2000 行持久 `truncated` 语义；前端仍按 500 行 `LOG_DISPLAY_LIMIT` 展示并提示。
- 文档口径已统一（#17）：Phase 4 合并提交 `9f99fec`、review 修复代码 head `384a211`，perf 改为约 650–700ms / 270–300ms 区间并标测量时点，e2e 计数按 86 → 84 passed + 2 skipped 域名义；Phase 5 数字单列 `p5-gate2`，不与历史门禁混用。

### 2.4 测试 / e2e 视角 — VERDICT: PASS（无 P0/P1，残余 P2 不阻塞）

- `p5-gate2` 12 项验收全绿：vitest 34 files / 207 tests；Python agent 104（103 passed + 1 skipped）/ project 23 / root 127（126 passed + 1 skipped）；py_compile review 修复无后端 py 改动（0 个），全仓 tracked py 52 / services 45 口径保留；默认全量 e2e 90 → 88 passed + 2 skipped + 0 failed（2.4m / 142s）；m6-run 12/12、binding 5/5、m6-nodes 7/7、lod 5/5、workspace-shell 4/4、m4-inspector 1/1；perf 2 passed（full 672.9ms / placeholder 267.5ms，dragAvg 0.0125）；`git diff --check` 0；tracked pyc = 0。
- #18 新增四例 e2e：600 行 burst → 最多 500 行 + `run-log-limit`；2100 行 → 持久 `run-log-truncated`；滚到顶部停止跟随、滚回底部恢复；进程 A 上滚后新进程 B 首条日志仍跟随。mock 单测覆盖 600/2100 行、`nextSeq` 单调递增与 `truncated` 高水位。
- p5-review 两条低风险观察（不阻塞）：滚底恢复跟随用例未显式断言"新增日志行"；进程 B 跟随断言较宽。二者只影响断言强度，不影响产品语义；跨进程日志隔离仍只有单测无 e2e（P2）。

## 3. P0 / P1 清单

**无 P0，无 P1。**

独立复审 `p5-review` 曾报 issue #17 文档 grep P1（旧门禁 HEAD 字面量、固定 perf 数值与旧通过计数混在当前权威段落中），已由 `p5-fix-docs-grep` 修复：README、Phase 3/4 计划与验收、protocol4、backlog 统一为 `9f99fec`（review 修复 head `384a211`）+ perf 区间/时点 + 新 e2e 计数；复检文档 grep 无命中。`p5-review` 终审结论为"可发布，无 P0/P1"。

## 4. 残余 P2（不阻塞发布）

1. **真编译 / 真启动未执行**：未获当前对话明确授权，按 D9 结项；AC-8/9 真机部分标 NOT_RUN。
2. **per-node Stop 仍走 RunPanel**：DriverNode 卡片 start 仅提供 dry-run plan 入口，未提供卡片级 Stop。
3. **跨进程日志 e2e 仅单测**：mockTransport 单测覆盖 600/2100 行与 `truncated` 高水位，真实跨进程日志隔离仍无 e2e。
4. **真实 ROSWORK smoke 未跑**：本轮只读审查 + mock/dry-run 证据，未对 `/home/ddyyxx/ROSWORK` 执行真扫 smoke（AC-4 真机部分 NOT_RUN）。
5. **日志内存 ring buffer**：后端每进程 2000 行上限、前端仅展示最近 500 行；不持久化，agent 重启即丢失，`truncated=true` 表示已有旧行被丢弃。
6. **e2e 全部 mock/dry-run，真链路无证据（假绿风险）**：当前 e2e 均由 mock agent / dry-run plan 驱动，未覆盖真实 ROSWORK 扫描、真实 colcon/launch/RViz/Gazebo 与真实进程回收；与 AC-4/8/9 真机部分 NOT_RUN 呼应，全绿只证明 mock/dry-run 路径，不可推定为真链路通过。

另含 §2.4 两条 e2e 断言强度观察，均不阻塞。

## 5. Issue 闭合映射

| Issue | 来源 / 状态 | 修复与证据 |
|---|---|---|
| #11 v3 `file/read` 软链逃逸 | PR #15 修复，**已关闭** | `lstat` 拒 root 内软链 + `O_NOFOLLOW`/`fstat`/1MB + FIFO `O_NONBLOCK`；单测 + p4-gate7 |
| #12 topic scan 超时 | PR #15 修复，**已关闭** | 总预算 10s / 每 topic 剩余超时；单测 + e2e |
| #13 Phase 3 文档语义 | PR #15 修复，**已关闭** | HEAD/加固语义同步 protocol3 附录与验收报告 |
| #14 +Topic 循环 / 畸形 sidecar | PR #15 修复，**已关闭** | 降级渲染 + e2e 覆盖 |
| #16 日志自动跟随生命周期缺口 | Phase 5 PR #19 修复 | `RunPanel.tsx` processId 重置 + metrics 兜底 + onScroll；单测 + e2e |
| #17 文档门禁口径 / grep P1 | Phase 5 PR #19 修复 | `p5-fix-docs-grep` 清除命中字面量；README/Phase3/4/protocol4/backlog 口径统一；复检 grep 无命中 |
| #18 日志上限/跟随 e2e 与 truncated 语义 | Phase 5 PR #19 修复 | mock burst 600/2100 + 高水位 truncated；`m6-run.spec.ts` 四例；m6-run 12/12 |

## 6. 门禁摘要（`p5-gate2`，2026-12-09 18:59 CST 起）

12 项验收全绿；预检/收尾脚本聚合 exit 1 系自检误判，事实均复核通过；当时执行 HEAD 为 Phase 5 交付链，最终交付 head `1894626`、合并提交 `e37b96f`。

| 项 | 结果 |
|---|---|
| `corepack pnpm build` | 0（Vite 241 modules，1.17s） |
| `corepack pnpm check` | 0（IR 5/5） |
| 全量 vitest | 34 files / 207 tests |
| Python agent / project / root | 104（103 passed + 1 skipped）/ 23 / 127（126 passed + 1 skipped） |
| `python3 -m py_compile` | review 修复无后端 py 改动（0 个）；全仓 tracked py 52 / services 45 口径保留 |
| `server.py --help` | 0（门禁固定项） |
| 默认全量 e2e | 90 → 88 passed + 2 skipped + 0 failed（2.4m / 142s） |
| 重点 spec | m6-run 12/12、binding 5/5、m6-nodes 7/7、lod 5/5、workspace-shell 4/4、m4-inspector 1/1 |
| 隔离 perf | 2 passed（full 672.9ms / placeholder 267.5ms，dragAvg 0.0125） |
| `git diff --check` | 0 |
| tracked pyc | 0 |
| 端口 / 进程 | 干净 |
| 初始画布 | 5 节点 / 1 连线 |

> 历史基线 `p5-gate`（2026-12-09 18:37–18:42 CST，12 项串行 exit 0，HEAD `9f99fec`）：vitest 34 files / 206 tests；py_compile 全仓 tracked py 52 / services 45、本次改动 2 个；隔离 perf 2 passed（full 674.4ms / placeholder 300.7ms）。仅作历史留存，不作当前权威。

## 7. 发布方式

Phase 5 PR #19 已合并（最终交付 head `1894626`，合并提交 `e37b96f`）。未经当前对话明确授权不 commit / 不 push；Phase 4 PR #15 已合并 `9f99fec`，为 Phase 5 基线。
