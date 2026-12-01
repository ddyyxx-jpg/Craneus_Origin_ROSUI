# M6 Phase 2-M1 验收报告 — 工作区 / 本机只读 agent / 参数源

- 分支：`feat/m6-phase2-workspace-agent`（PR #8 基线 head `fe04efe72cd2aee8981ce34ae2502617b3401f7a`；最终远端 head 以 PR #8 `headRefOid` 为准；OPEN/MERGEABLE，未 merge）
- 日期：2026-11-29（更新 2026-12-01）
- 契约：[`docs/M6-phase2-contract.md`](../M6-phase2-contract.md)（`M1 / protocol 1`）
- 状态：PR #8 review `6101196537` 的 4 个 P1（含 P1-4 三份文档同步）与本轮 P2 已修，最终门禁数字已回填；`pr8-reviewer-final` 增量终审无新 P0/P1，结论为可发布；PR #8 OPEN/MERGEABLE、未 merge，本轮普通 push 更新 PR #8，最终 head 以 PR #8 `headRefOid` 为准。
- 门禁口径：`pr8-gate-final2` 默认全量 e2e + 其它门禁全绿，加 `pr8-gate-final3` 隔离 perf `2 passed`，组合为最终 `GATE_PASS`；本报告只记录文档与结果，不代表已合入主线。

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

- `services/rosui-agent/server.py`、`services/rosui-agent/security.py`、`services/rosui-agent/README.md`。
- `services/rosui-agent/api/workspace_routes.py`、`services/rosui-agent/api/vscode_routes.py`、`services/rosui-agent/api/project_routes.py`。
- `services/rosui-agent/scanner/{types.py,workspace.py,package_scanner.py,launch_scanner.py}`、`services/rosui-agent/param_index/yaml_index.py`。
- `services/rosui-agent/project/{model.py,manager.py,paths.py}`、`services/rosui-agent/sidecar/{workspaces.py,atomic.py}`。
- `services/rosui-agent/tests/agent/{test_routes.py,test_scanner.py,test_security.py}`（agent 24 passed）、`services/rosui-agent/tests/project/test_project.py`（project 23 passed）、`services/rosui-agent/tests/_bootstrap.py`/`conftest.py`（root discover 47 passed）。

**前端（TypeScript / React）**

- `apps/web/src/services/agentClient.ts`（+ `agentClient.test.ts`）、`apps/web/src/services/httpAgentTransport.ts`（+ `test`）：可注入 transport 的 `AgentClient`、envelope 校验与默认 10s timeout/caller signal；token 只经 transport 注入，前端仓库/bundle 零 token。
- `apps/web/src/workspace/{store.ts,store.test.ts,mockTransport.ts,styles.css}`：工作区状态、扫描结果展示与 mock transport；`store.ts` 本轮补 generation/`AbortSignal`/`loadRecent` 竞态防护。
- `apps/web/src/paramNodes/{index.ts,injection.ts,model.ts,model.test.ts,nodes.ts,nodes.test.ts,renderers.tsx,renderers.test.tsx,skeleton.tsx}`：参数节点/参数源展示与注入。
- `apps/web/src/rete/nodes.ts`、`apps/web/src/rete/nodeRenderers.tsx`、`apps/web/src/rete/LodNode.tsx`、`apps/web/src/rete/serialize.ts`：参数节点接入与序列化适配（+ `apps/web/src/rete/serialize.param.test.ts`）。
- `apps/web/src/ui/Explorer.tsx`、`apps/web/src/ui/BottomPanel.tsx`、`apps/web/src/ui/StatusBar.tsx`、`apps/web/src/App.tsx` 的 workspace 集成；切根改为 `workspaceStateRef` + `getState()` 读最新 `activeId`。

**e2e / fixture**

- `e2e/m6-workspace.spec.ts`、`e2e/m6-param-nodes.spec.ts`、`e2e/m6-param-open.spec.ts`、`e2e/m6-workspace-race.spec.ts`（真实注入 transport）。
- `e2e/fixtures/agent-mock/{health.json,open-workspace.json,recent.json,vscode-open.json,README.md}`、`e2e/fixtures/param-nodes/param-graph.json`。

**文档（本次变更仅限文档）**

- `README.md`、`docs/backlog.md`、本报告 `docs/reviews/M6-phase2-m1-acceptance.md`；本轮同步范围为 PR #8 review 修复后的状态/门禁/e2e 占位/风险与审查结论。
- 契约 `docs/M6-phase2-contract.md` 为 Phase2-M1 已存在的工作树文件，本次未改动。
- `services/rosui-agent/README.md` 是 agent 本地启动说明，不属于 `docs/reviews` 写域。

## 3. 门禁（pr8-gate-final2 + final3 隔离 perf，组合 GATE_PASS）

| 项目 | 结果 |
|---|---|
| `corepack pnpm build` | exit 0；Vite `✓ built in 2.67s`（日志 `/tmp/pr8-gate-final2-*`） |
| `corepack pnpm check` | exit 0；含 tsc 双包检查 + IR vitest 1 file / 5 tests passed |
| `corepack pnpm -w exec vitest --run apps/web/src packages/ir`（全量） | 17 files / 99 tests passed |
| Python agent unittest | 24 tests OK（4.100s） |
| Python project unittest | 23 tests OK（0.132s） |
| Python root unittest discover | 47 tests OK（3.763s；含 `_bootstrap.py`/`conftest.py` 引导） |
| `python3 -m py_compile`（7 个 Python 文件） | exit 0 |
| `timeout 5 python3 services/rosui-agent/server.py --help` | exit 0；打印 usage：`server.py [-h] [--allowed-root ALLOWED_ROOT] [--host HOST] [--port PORT] [--token TOKEN] [--workspaces-path WORKSPACES_PATH] [--project-base PROJECT_BASE] [--vscode-executable VSCODE_EXECUTABLE]`，描述 `read-only ROSUI workspace agent`；未超时、未绑定端口 |
| HTTP token / timeout / Content-Length | 24 agent tests 覆盖 token header、默认 10s timeout + caller signal、Content-Length 0..1MiB 严格校验、拒绝 chunked、短读/非法长度 400 + `Connection: close`、错误 envelope 不回显绝对路径 |
| 默认全量 e2e | 67 tests / 65 passed + 2 skipped / 0 failed（3.3m），`E2E_DEFAULT_EXIT=0`；race e2e 通过（`e2e/m6-workspace-race.spec.ts:140`，427ms），AC-4 通过（`e2e/ac-acceptance.spec.ts:173`，5.1s，杀 rosbridge 到页面 connected 用时 1548ms）；日志 `/tmp/pr8-gate-final2-e2e_default.log` |
| 隔离 perf e2e（最终权威） | `pr8-gate-final3`：`2 passed (21.8s)`，full `firstFrameMs=1485.8, dragAvgMs=0.025, dragMaxMs=0.0300, nodeCount=200, placeholderCount=0, connectionCount=149`；placeholder `firstFrameMs=296.8, dragAvgMs=0.015, dragMaxMs=0.0250, nodeCount=200, placeholderCount=200, connectionCount=149`；日志 `/tmp/pr8-gate-final3-perf.log` |
| `git diff --check` | 0 |
| 端口/进程终态 | `PORTS_CLOSED`；无真实 rosbridge/rosui_demo/vite/rosui-agent 残留（仅 chromium PID 7766 数字误匹配与检查 shell 自身） |

perf 口径保持 `placeholder < 0.85 × full` 与拖动成本 `≤ full × 1.2`：最终隔离复跑首帧比例 `296.8/1485.8≈0.20`，拖动 `0.015 <= 0.025 × 1.2 + 1e-6 ≈ 0.030001`，均满足。final2 紧随 3.3m 全量 e2e 的 perf dragAvg 时序离群已由 `pr8-perf-triage` 分诊与 final3 隔离复跑闭合，未改断言/阈值/产品。T-034（724.9/280.2ms）仅为历史基线，不作为最终门禁数字。旧 `data-testid` 全部保持，初始画布仍为 5 节点 / 1 连线，`e2e/workspace-shell.spec.ts` 断言未放宽；`packages/ir/src/index.ts` 的 GraphIR v1 与 `parseGraph().strict()` 不变。

## 4. e2e 失败修复摘要

Phase2-M1 全量 e2e 从首轮执行到 `pr8-gate-final2` / `pr8-gate-final3` 的过程中，针对暴露出的失败做了以下收敛（细节以工作树中的测试/实现与最终门禁数字为准）：

- **workspace 用例**：修正 root 选择/扫描展示与 mock fixture 的对齐，使 `m6-workspace.spec.ts` 在 agent-mock 下稳定拿到 envelope DTO，消除 root realpath 白名单路径断言不一致导致的失败。
- **param-nodes 用例**：对齐参数源 DTO 的 1-based 行/列与 keyPath 断言，修正 `m6-param-nodes.spec.ts` 的节点渲染/序列化预期，使 `param-graph.json` fixture 与真实 `ParamSourceRef` 形状一致。
- **param-open 用例**：VSCode 打开默认 `dryRun=true`，`m6-param-open.spec.ts` 只断言 argv 与 `opened=false`，避免真实 spawn 编辑器；路径 realpath 逃逸场景统一走 `PATH_ESCAPE` envelope。
- **token / envelope**：所有 `/api/*` 请求统一由 `AgentClient` transport 注入 `X-Rosui-Token`，fixture 与断言统一使用 `{ ok, data?, error? }` 形状，避免裸 JSON 或缺失 token 的 `UNAUTHORIZED`。
- **race e2e 首轮用法错误及修复**：首轮 `e2e/m6-workspace-race.spec.ts:191` 的 `await expect.poll(probe.recentCount).toBeGreaterThan(0);` 报 `Error: expect.poll() accepts only function as a first argument`。根因是 `page.evaluate()` 不序列化返回对象里的 `recentCount` 函数，Node 侧拿到非函数；这是测试 API 用法错误，不是产品回归，也不是端口/ROS 环境残留。改为 Node 侧 `expect.poll(() => page.locator('[data-testid="workspace-recent-item"]').count()).toBeGreaterThan(0)`（或等价 locator 等待），未弱化断言；`pr8-gate-final2` 默认全量 e2e 中该用例已通过（`e2e/m6-workspace-race.spec.ts:140`，427ms）。
- **默认全量 e2e 最终结果**：`pr8-gate-final2` 为 `67 tests / 65 passed + 2 skipped / 0 failed（3.3m）`，`E2E_DEFAULT_EXIT=0`；AC-4 亦通过（`e2e/ac-acceptance.spec.ts:173`，5.1s，日志 `[ac4] 杀 rosbridge 到页面 connected 用时 1548ms`）。
- **`pr8-gate-final2` perf 时序离群与 triage**：final2 紧接 3.3m 全量 e2e 后跑 perf，`E2E_PERF_EXIT=1`，`1 failed / 1 did not run`，失败断言为 `e2e/perf.spec.ts:123:33` 的 `expect(placeholder.dragAvgMs).toBeLessThanOrEqual(full.dragAvgMs * 1.2 + 1e-6);`。full `firstFrameMs=1346.8, dragAvgMs=0.0175, dragMaxMs=0.0275`；placeholder `firstFrameMs=540.2, dragAvgMs=0.025, dragMaxMs=0.0275`；Expected `<= 0.021001000005587935` / Received `0.025`。首帧比例 `540.2/1346.8≈0.401`，仍远好于 `0.85`，`dragMaxMs` 两者相同 `0.0275`。`pr8-perf-triage` 只读分诊结论：时序离群 / 测量噪声，理由包括首轮同代码路径诊断历史（非最终门禁）`2 passed`（full 680.4/271.5ms，dragAvg 0.015/0.0125）、final2 首帧比例与首轮几乎相同（0.401 vs 0.399）但绝对值约 2× 变慢、拖动 median 绝对差 0.0075ms/步（40 步批次仅 0.3ms）、量化步长 0.0025ms/步、`git diff --name-only -- apps/web/src/rete e2e` 为空且 `e2e/perf.spec.ts` 无 diff、端口/进程干净。**不是产品/ROS 回归，不改断言/阈值/产品。**
- **隔离 perf 最终闭合**：`pr8-gate-final3` 执行 `timeout 180 env ROSUI_PERF=1 node node_modules/@playwright/test/cli.js test e2e/perf.spec.ts --workers=1`，exit 0，`2 passed (21.8s)`；full `firstFrameMs=1485.8, dragAvgMs=0.025, dragMaxMs=0.0300`，placeholder `firstFrameMs=296.8, dragAvgMs=0.015, dragMaxMs=0.0250`；首帧比例 `296.8/1485.8≈0.20`，拖动 `0.015 <= 0.030001`。复跑前后 `PORTS_FREE` / `PORTS_CLOSED`，无真实服务残留；Run 1 通过，未执行可选 Run 2。

## 5. 已知风险 / 未做项（M2 及以后）

- **M2 YAML 写回未做**：本 M1 对 ROS 源文件只读，节点内写回返回 `WRITE_DISABLED`；更强的写回幂等语义留 M2（必要时开新契约版本）。
- **真 Tauri / Electron 未做**：M1 不含桌面壳，VSCode 打开仅为默认 dry-run 的 argv 计算。
- **真 ROS 执行未做**：`colcon build` / `ros2 launch` / 单节点启动 / RViz / Gazebo / 进程管理均未接入；不假装本机具备这些能力。
- **真实 ROSWORK 扫描为 opt-in**：默认 e2e 不扫 `/home/ddyyxx/ROSWORK`；真机 smoke 需用户当前对话明确授权后单独执行，不进默认门禁。
- **其他 M1 非范围**：runtime `set_param`、文件 watcher / SSE / WebSocket、Monaco / CodeMirror 未做。
- **P2 本轮已修**：P2-1..8 已闭环（YAML alias/大小上限与 scanner 文本回退 warning、`root="/"` 白名单规范化且 symlink 逃逸仍拒绝、VSCode dryRun 在 `_find_editor()` 前返回 argv、HTTP socket timeout/Content-Length 严格校验/拒绝 chunked/短读与非法长度 400 + `Connection: close`、通用错误 envelope 不回显绝对路径、backup 名 pid+uuid4hex 唯一后缀与 `workspaces.json.lock` flock 串行化 recent、前端超时/错误/recent/Explorer 不暴露绝对路径与 `e2e/m6-workspace-race.spec.ts` 真实注入 transport、`server.py --help` 不绑定端口与根级 unittest discover 修复）。
- **低风险 P2（不阻塞发布，`pr8-reviewer-final` 列出）**：`App.tsx` cleanup 会 abort 默认 `recentController`（snapshot 自带 recent 且 e2e 覆盖，真实独立 `loadRecent` 刷新可能静默失败）；HTTP timeout 返回 `BAD_REQUEST` envelope 而非单独错误码。
- **其他边界**：`__pycache__/` 不提交。
- **合并/推送边界**：PR #8 已开，review 修复随本轮普通 push 更新，不 merge、不 force-push；最终远端 head 以 PR #8 `headRefOid` 为准，不声称主线已合入。

## 6. 审查状态

- 独立复审：`pr8-reviewer-final` 增量终审结论为**可发布**，无新 P0/P1；剩余低风险 P2 见第 5 节。`phase2-reviewer3` 为历史基线，不再是最终结论。
- P1 闭合：P1-1（`App.tsx`/`store.ts` 切根读最新 `activeId`）、P1-2（generation + `AbortSignal`/超时竞态防护）、P1-3（`manager.py` 创建失败逆序回滚与测试）、P1-4（三份文档同步）。P2 闭合：P2-1..8（详见第 5 节）。
- 最终门禁由 `pr8-gate-final2` 默认全量 e2e + 其它门禁全绿，加 `pr8-gate-final3` 隔离 perf `2 passed`，组合为最终 `GATE_PASS`；证据数字见第 3 节。final2 perf dragAvg 时序离群经 triage + 隔离复跑闭合，未改断言/阈值/产品；最终 perf 权威数字为 full 1485.8ms / placeholder 296.8ms。
- 交付边界：PR #8 OPEN/MERGEABLE、未 merge，review 修复随本轮普通 push 更新，最终远端 head 以 PR #8 `headRefOid` 为准；不代表已合入主线。
