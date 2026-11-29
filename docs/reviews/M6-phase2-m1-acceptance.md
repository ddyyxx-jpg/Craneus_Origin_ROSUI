# M6 Phase 2-M1 验收报告 — 工作区 / 本机只读 agent / 参数源

- 分支：`feat/m6-phase2-workspace-agent` @ `865b1cf`
- 日期：2026-11-29
- 契约：[`docs/M6-phase2-contract.md`](../M6-phase2-contract.md)（`M1 / protocol 1`）
- 状态：**已通过最终门禁与独立复评，可合并（代码/测试层）**；本分支代码/测试/契约未提交、未 push、未 merge。
- 门禁口径：最新真实门禁 phase2-gate4；独立复评 `phase2-reviewer3` 无新 P0/P1，4 个终审 P1（token、project 白名单、GraphIR strict、真实 transport）与 dispatch P0 均闭合；本报告只记录文档与结果，不代表已合入主线。

## 1. 范围 / 非范围

**M1 范围**

1. 通用 workspace root 选择：任意存在目录，不依赖 `nav2027_ws` 名称或固定层级。
2. 只读扫描 `package.xml` / launch / 参数 YAML → `WorkspaceSnapshot` / `Diagnostic`；不修改被扫描工作区。
3. `.rosui` 工程 / sidecar scaffold：只建目录骨架与最小元数据，不复制源码、不导入 2027 仓库。
4. 参数源索引：`ParamSourceRef` 记录 YAML key 的绝对路径、1-based 行/列与 keyPath；前端展示参数源列表。
5. 参数节点 VSCode 打开：`code -g <abs>:<line>:<column>`，默认 `dryRun=true`，只返回 argv，不启动编辑器。
6. 本机 agent 仅绑定 `127.0.0.1:8787`；全部 `/api/*` 带 `X-Rosui-Token`；root 与所有 path 必须 realpath 后在白名单 root 内。

**非范围（M1 明确不做）**

- Tauri / Electron 桌面壳。
- 真 `colcon build`、`ros2 launch`、单节点启动、RViz、Gazebo、进程管理。
- `/home/ddyyxx/ROSWORK` 写入或真实工作区扫描（后者为 opt-in，需用户当前对话明确授权，不进默认 e2e）。
- 节点内 YAML 写回：M1 为 `WRITE_DISABLED`，写回留 M2。
- runtime `set_param`、文件 watcher / SSE / WebSocket、Monaco / CodeMirror。

## 2. 交付文件

**agent 后端（Python）**

- `services/rosui-agent/server.py`、`services/rosui-agent/security.py`。
- `services/rosui-agent/api/workspace_routes.py`、`services/rosui-agent/api/vscode_routes.py`、`services/rosui-agent/api/project_routes.py`。
- `services/rosui-agent/scanner/{types.py,workspace.py,package_scanner.py,launch_scanner.py}`、`services/rosui-agent/param_index/yaml_index.py`。
- `services/rosui-agent/project/{model.py,manager.py,paths.py}`、`services/rosui-agent/sidecar/{workspaces.py,atomic.py}`。
- `services/rosui-agent/tests/agent/{test_routes.py,test_scanner.py,test_security.py}`（agent 17 passed）、`services/rosui-agent/tests/project/test_project.py`（project 20 passed）。

**前端（TypeScript / React）**

- `apps/web/src/services/agentClient.ts`（+ `agentClient.test.ts`）：可注入 transport 的 `AgentClient` 与 envelope 校验；token 只经 transport 注入，前端仓库/bundle 零 token。
- `apps/web/src/workspace/{store.ts,store.test.ts,mockTransport.ts,styles.css}`：工作区状态、扫描结果展示与 mock transport。
- `apps/web/src/paramNodes/{index.ts,injection.ts,model.ts,model.test.ts,nodes.ts,nodes.test.ts,renderers.tsx,renderers.test.tsx,skeleton.tsx}`：参数节点/参数源展示与注入。
- `apps/web/src/rete/nodes.ts`、`apps/web/src/rete/nodeRenderers.tsx`、`apps/web/src/rete/LodNode.tsx`、`apps/web/src/rete/serialize.ts`：参数节点接入与序列化适配（+ `apps/web/src/rete/serialize.param.test.ts`）。
- `apps/web/src/ui/Explorer.tsx`、`apps/web/src/ui/BottomPanel.tsx`、`apps/web/src/ui/StatusBar.tsx`、`apps/web/src/App.tsx` 的 workspace 集成。

**e2e / fixture**

- `e2e/m6-workspace.spec.ts`、`e2e/m6-param-nodes.spec.ts`、`e2e/m6-param-open.spec.ts`。
- `e2e/fixtures/agent-mock/{health.json,open-workspace.json,recent.json,vscode-open.json,README.md}`、`e2e/fixtures/param-nodes/param-graph.json`。

**文档（本次变更仅限文档）**

- `README.md`、`docs/backlog.md`、本报告 `docs/reviews/M6-phase2-m1-acceptance.md`。
- 契约 `docs/M6-phase2-contract.md` 为 Phase2-M1 已存在的工作树文件，本次未改动。

## 3. 门禁（phase2-gate4，最新真实结果）

| 项目 | 结果 |
|---|---|
| `corepack pnpm build` | exit 0；217 modules，vite 1.09s |
| `corepack pnpm check` | exit 0；IR vitest 5/5 |
| `corepack pnpm -w exec vitest --run apps/web/src packages/ir`（全量） | 17 files / 92 tests passed |
| Python agent unittest | 17 passed |
| Python project unittest | 20 passed（合计 37） |
| 全量 e2e | 66 tests / 64 passed + 2 skipped（perf 2 跳过），0 failed，2.2m，`GATE_PASS` |
| `ROSUI_PERF=1` perf e2e | 2 passed；full firstFrameMs 683.9ms / placeholder firstFrameMs 292.9ms |
| `git diff --check` | 0 |

perf 口径保持 `placeholder < 0.85 × full` 与拖动成本 `≤ full × 1.2`；本次 full 683.9ms 低于 T-034 的 724.9ms，placeholder 292.9ms 略高于 T-034 的 280.2ms 但仍满足 perf 口径，不阻塞合并。旧 `data-testid` 全部保持，初始画布仍为 5 节点 / 1 连线，`e2e/workspace-shell.spec.ts` 断言未放宽；`packages/ir/src/index.ts` 的 GraphIR v1 与 `parseGraph().strict()` 不变。

## 4. e2e 失败修复摘要

Phase2-M1 全量 e2e 从首轮执行到 phase2-gate4 的 `GATE_PASS` 过程中，针对暴露出的失败做了以下收敛（细节以工作树中的测试/实现与最新门禁数字为准）：

- **workspace 用例**：修正 root 选择/扫描展示与 mock fixture 的对齐，使 `m6-workspace.spec.ts` 在 agent-mock 下稳定拿到 envelope DTO，消除 root realpath 白名单路径断言不一致导致的失败。
- **param-nodes 用例**：对齐参数源 DTO 的 1-based 行/列与 keyPath 断言，修正 `m6-param-nodes.spec.ts` 的节点渲染/序列化预期，使 `param-graph.json` fixture 与真实 `ParamSourceRef` 形状一致。
- **param-open 用例**：VSCode 打开默认 `dryRun=true`，`m6-param-open.spec.ts` 只断言 argv 与 `opened=false`，避免真实 spawn 编辑器；路径 realpath 逃逸场景统一走 `PATH_ESCAPE` envelope。
- **token / envelope**：所有 `/api/*` 请求统一由 `AgentClient` transport 注入 `X-Rosui-Token`，fixture 与断言统一使用 `{ ok, data?, error? }` 形状，避免裸 JSON 或缺失 token 的 `UNAUTHORIZED`。
- 最终全量 e2e 66 tests / 64 passed + 2 skipped、0 failed、2.2m、`GATE_PASS`；perf 2 条显式开启后同样通过。

## 5. 已知风险 / 未做项（M2 及以后）

- **M2 YAML 写回未做**：本 M1 对 ROS 源文件只读，节点内写回返回 `WRITE_DISABLED`；备份命名与更强幂等键的细化留 M2（必要时开新契约版本）。
- **真 Tauri / Electron 未做**：M1 不含桌面壳，VSCode 打开仅为默认 dry-run 的 argv 计算。
- **真 ROS 执行未做**：`colcon build` / `ros2 launch` / 单节点启动 / RViz / Gazebo / 进程管理均未接入；不假装本机具备这些能力。
- **真实 ROSWORK 扫描为 opt-in**：默认 e2e 不扫 `/home/ddyyxx/ROSWORK`；真机 smoke 需用户当前对话明确授权后单独执行，不进默认门禁。
- **其他 M1 非范围**：runtime `set_param`、文件 watcher / SSE / WebSocket、Monaco / CodeMirror 未做。
- **P2 跟踪项（不阻塞合并）**：dispatch 尚未覆盖 project/vscode 路由；health body 400 未测；真实 transport 宿主注入缺 e2e 示例；上述及其他验收文档之外风险留后续跟踪，不作为合并阻塞。
- **合并/推送边界**：独立复评已闭环、结论可合并；代码/测试/契约仍在工作树，未 commit、未 push、未 merge，不声称主线已合入。

## 6. 审查状态

- 独立 reviewer：**`phase2-reviewer3` 已产出只读复评结论：可合并（代码/测试层），无新 P0/P1**；4 个终审 P1（token、project 白名单、GraphIR strict、真实 transport）与 dispatch P0 均闭合。
- 最终门禁由 phase2-gate4 记录，证据数字见第 3 节；审查在不降低 T-034 基线（58 e2e / vitest 65 / perf 724.9/280.2ms）与 M6 Phase 2-M1 契约的前提下完成；本次 perf 683.9/292.9ms 满足口径，不阻塞合并。
- 交付边界：代码/测试/契约已在工作树，未 commit、未 push、未 merge；最终合入与推送由 lead 决定，本次文档变更不代表授权上传。
