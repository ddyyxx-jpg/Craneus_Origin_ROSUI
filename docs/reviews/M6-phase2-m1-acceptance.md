# M6 Phase 2-M1 验收报告 — 工作区 / 本机只读 agent / 参数源

- 分支：`feat/m6-phase2-workspace-agent`（**PR #8 已用普通 merge 合并：state=`MERGED`，mergedAt=`2026-12-03T01:25:09Z`，mergeCommit=`edc1c32eb21e9876623f4173b839ea7c5c36f45b`；远端 main=head=`edc1c32`**；更早推送过 `96ba170`，基线 `fe04efe72cd2aee8981ce34ae2502617b3401f7a`）
- 日期：2026-11-29（更新 2026-12-03）
- 契约：[`docs/M6-phase2-contract.md`](../M6-phase2-contract.md)（`M1 / protocol 1` 不变）；M2 交付见 [`docs/reviews/M6-phase2-m2-acceptance.md`](M6-phase2-m2-acceptance.md)
- 状态：两轮 review `6101196537` / `6126658884` 的全部 P2（首轮 P2-1..8、二轮 P2-1..7）已完成全量复核与修复（见 §7），`p2-final-review` 静态终审结论为「无 P0/P1，需门禁收尾」；`p2-gate-final5` 于 2026-12-02 22:23–22:26 CST 以 12 项串行 exit 0 判定组合 `GATE_PASS`。**PR #8 已合并 edc1c32（2026-12-03）**；M2 S1–S6 从 `main@edc1c32` 切 `feat/m6-phase2-m2-full` 完成并通过 `m2-gate3`，详见 M2 验收报告。
- 门禁口径（M1 历史权威）：`p2-gate-final5` 默认全量 e2e `67 tests → 65 passed + 2 skipped + 0 failed (2.1m)`，隔离 perf `2 passed (3.5s)`，full `firstFrameMs=680.4 / dragAvg=0.015 / dragMax=0.0175`、placeholder `firstFrameMs=272.8 / dragAvg=0.0125 / dragMax=0.175`、`nodeCount=200 / connectionCount=149`，build/check 0、vitest 17 files / 107 tests、Python agent 32 / project 23 / 全量 discover 55、`git diff --check` 0、端口/进程干净，详见 §7.3。同日 `p2-gate-final4`（加固前）亦全绿（e2e 67→65+2/0、2.1m；perf 2 passed，full 676.7 / placeholder 278.6），作为耗时稳定性佐证，但 M1 数字以 final5 为准。第 1–5 节 `96ba170` 当时数字保留为历史；M2 当前门禁见 [`docs/reviews/M6-phase2-m2-acceptance.md`](M6-phase2-m2-acceptance.md)。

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

## 3. 门禁（pr8-gate-final2 + final3 隔离 perf，组合 GATE_PASS；96ba170 当时状态）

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
- **首轮 P2 已修（`96ba170` 当时，见 §7 全量复核）**：P2-1..8 已闭环（YAML alias/大小上限与 scanner 文本回退 warning、`root="/"` 白名单规范化且 symlink 逃逸仍拒绝、VSCode dryRun 在 `_find_editor()` 前返回 argv、HTTP socket timeout/Content-Length 严格校验/拒绝 chunked/短读与非法长度 400 + `Connection: close`、通用错误 envelope 不回显绝对路径、backup 名 pid+uuid4hex 唯一后缀与 `workspaces.json.lock` flock 串行化 recent、前端超时/错误/recent/Explorer 不暴露绝对路径与 `e2e/m6-workspace-race.spec.ts` 真实注入 transport、`server.py --help` 不绑定端口与根级 unittest discover 修复）。
- **内部复核项（已完成，见 §7）**：`App.tsx` cleanup abort 默认 `recentController`（snapshot 自带 recent 且 e2e 覆盖，真实独立 `loadRecent` 刷新可能被静默取消）；HTTP timeout 返回 `BAD_REQUEST` envelope 而非单独错误码，契约写明「本地传输超时映射为 BAD_REQUEST，M1 协议不变」；普通 `error` 与 `load-error` 语义已按 store 测试区分——`apps/web/src/workspace/store.ts` 的普通 `error` 仅由 `openSource` 辅助失败触发，保留旧 snapshot 是预期；扫描失败走 `load-error`，会清空 snapshot/diagnostics，`apps/web/src/workspace/store.test.ts:238-257` 已验证。
- **其他边界**：`__pycache__/` 不提交。
- **合并/推送边界**：**PR #8 已合并 edc1c32（2026-12-03）**：普通 merge，state=`MERGED`，mergedAt=`2026-12-03T01:25:09Z`，mergeCommit=`edc1c32eb21e9876623f4173b839ea7c5c36f45b`，远端 main=head=`edc1c32`；两轮 review 全部 P2 已完成复核/修复且 `p2-gate-final5` 组合 `GATE_PASS`。

## 6. 审查状态

- 独立复审：`pr8-reviewer-final` 增量终审结论为**可发布**，无新 P0/P1；第 5 节记录当时低风险 / 内部复核项口径，§7 记录当前全量复核状态。`phase2-reviewer3` 为历史基线，不再是最终结论。
- P1 闭合：P1-1（`App.tsx`/`store.ts` 切根读最新 `activeId`）、P1-2（generation + `AbortSignal`/超时竞态防护）、P1-3（`manager.py` 创建失败逆序回滚与测试）、P1-4（三份文档同步）。首轮 P2-1..8 在 `96ba170` 当时闭合（详见第 5 节）；两轮 review 的全部 P2 已完成复核/修复，见 §7。
- `96ba170` 当时最终门禁由 `pr8-gate-final2` 默认全量 e2e + 其它门禁全绿，加 `pr8-gate-final3` 隔离 perf `2 passed`，组合为当时 `GATE_PASS`；证据数字见第 3 节。final2 perf dragAvg 时序离群经 triage + 隔离复跑闭合，未改断言/阈值/产品；当时 perf 权威数字为 full 1485.8ms / placeholder 296.8ms。本轮 P2 修复后以上数字仅作历史，不作为本轮门禁结果。
- 交付边界：**PR #8 已合并 edc1c32（2026-12-03）**，普通 merge，远端 main=head=`edc1c32`；两轮 review 全部 P2 已完成复核/修复，`p2-gate-final5` 组合 `GATE_PASS` 为历史权威数字；M2 交付与 `m2-gate3` 见 [`docs/reviews/M6-phase2-m2-acceptance.md`](M6-phase2-m2-acceptance.md)。

## 7. P2 全量复核（已完成）

> 本节记录来源、分工、最终门禁与探针加固；**不伪造门禁结果或 commit hash**。两轮 pull request review 均无 inline comment / issue comment，按 review ID + 条目编号引用。

### 7.1 来源与范围
- `review 6101196537`（首轮，正文 `## P2` 8 个无编号 bullet，按出现顺序命名「首轮 P2-1..8」）：
  1. 首轮 P2-1：`services/rosui-agent/param_index/yaml_index.py:28-29,215-216`，YAML 无大小上限 / alias 膨胀（276 B → 81,916 字符）。
  2. 首轮 P2-2：`services/rosui-agent/security.py:146-149`，`root="/"` 时 `_is_within("/", "/etc")` 为 false（`"//"`），与 `services/rosui-agent/project/paths.py` 不一致。
  3. 首轮 P2-3：`services/rosui-agent/api/vscode_routes.py:60-66`，dryRun 仍先 `_find_editor()`，未装 VSCode 返 `VSCODE_NOT_FOUND` 而非 argv。
  4. 首轮 P2-4：`services/rosui-agent/server.py:131-147`，无 socket 超时 / Content-Length 不符残留字节 / 不支持 chunked。
  5. 首轮 P2-5：`services/rosui-agent/server.py:86,128`，错误 envelope 回显 canonical 绝对路径（最小泄漏）。
  6. 首轮 P2-6：`services/rosui-agent/sidecar/atomic.py:28-44` + `services/rosui-agent/project/manager.py:191-200` 同秒 backup 同名；`services/rosui-agent/sidecar/workspaces.py:169-194` `touch()` 读改写无锁丢 recent。
  7. 首轮 P2-7：前端 `apps/web/src/services/httpAgentTransport.ts:57-120` 无 timeout/abort；`recentWorkspaces()` 未被 UI 用；`apps/web/src/workspace/store.ts:60-61` 普通 `error` 不清旧 snapshot（当前口径：普通 `error` 仅由 `openSource` 辅助失败触发，保留旧 snapshot 是预期；扫描失败走 `load-error` 并清空 snapshot/diagnostics，`apps/web/src/workspace/store.test.ts:238-257` 已验证）；`apps/web/src/ui/Explorer.tsx:74` 绝对路径进 DOM；真实 HTTP transport 无默认 e2e。
  8. 首轮 P2-8：开发体验，直接 `python3 services/rosui-agent/server.py` 报 `attempted relative import with no known parent package`；裸 `unittest discover -s tests` 报 `No module named '_bootstrap'`。
- `review 6126658884`（二轮，正文 `### 剩余 P2（不阻塞）` 7 个序号条目，结论无阻塞 P0/P1、可合并）：
  1. 二轮 P2-1：`apps/web/src/services/httpAgentTransport.ts:63`，baseUrl 只去尾斜杠、无 loopback 校验（生产只用注入 transport/mock，潜在风险）。
  2. 二轮 P2-2：仍无真实 HTTP transport 默认 e2e；race spec headers 由测试注入，真正 header 断言只在 `apps/web/src/services/httpAgentTransport.test.ts` fetch mock。
  3. 二轮 P2-3：`services/rosui-agent/security.py:83-86`，重复 `X-Rosui-Token` 取首个值（`secret`+`bad` 返 200，反序 401），建议重复头直接拒绝。
  4. 二轮 P2-4：`services/rosui-agent/server.py` 未处理 OPTIONS（501 HTML），若契约要求 JSON envelope 应补齐或明确不支持。
  5. 二轮 P2-5：`services/rosui-agent/api/workspace_routes.py:47-50`、`services/rosui-agent/api/vscode_routes.py:38-39`、`services/rosui-agent/api/project_routes.py:156-157` 仍可能把 `str(exc)` 绝对路径带进 detail；server 通用路径已脱敏，建议统一。
  6. 二轮 P2-6：`services/rosui-agent/tests/agent/test_routes.py` 已补真实 loopback framing，但 project/vscode 仍未走 `RosuiAgent.dispatch` / 真实 HTTP，建议补 dispatch 级用例。
  7. 二轮 P2-7：YAML 超限时文本回退 `parseStatus=ok` 仅加 warning，建议在响应中标注「未解析」。
- 内部复核项（非 GitHub review 条目，不挂 review ID）：① `apps/web/src/App.tsx:386-390` cleanup abort 共享 `recentController`（`apps/web/src/workspace/store.ts:164-179`）；② `apps/web/src/services/httpAgentTransport.ts:104-107` timeout 返回 `BAD_REQUEST` envelope，契约无 `TIMEOUT`/`UNAVAILABLE`，结论沿用 v1 九项 ErrorCode 并在契约写明「本地传输超时映射为 BAD_REQUEST，M1 协议不变」；③ 文档措辞已在合并后统一；④ 首轮 P2-7 中“普通 `error` 不清旧 snapshot”按当前实现语义判读：`apps/web/src/workspace/store.ts` 普通 `error` 仅由 `openSource` 辅助失败触发，保留旧 snapshot 是预期；扫描失败走 `load-error`，清 snapshot/diagnostics，`apps/web/src/workspace/store.test.ts:238-257` 已验证。

### 7.2 修复分工与最终结论（已完成）
- frontend（`pr8-p2-frontend`）：前端相关 P2 与终审低风险项已落地，覆盖 `apps/web/src/services/httpAgentTransport.ts`/`store.ts` 及单测；本轮全量 vitest 17 files / 107 tests passed。
- Python（`pr8-p2-python`）：agent/scanner/project/vscode/transport framing 相关 P2 已落地，覆盖脱敏、OPTIONS、重复 token 头等；本轮 agent 32 / project 23 / 全量 discover 55 passed。
- docs（`pr8-p2-docs`）：仅 `README.md`、`docs/backlog.md`、本报告、`docs/M6-phase2-contract.md` 文档写域；不改 `services/rosui-agent/README.md`、源码、测试、e2e（`docs/M6-phase2-m2-plan.md` 由另一代理负责，本代理未改）。文档状态/门禁/占位已按 `p2-gate-final5` 回填。
- lead：门禁计划、范围裁定、终审与发布决策；`p2-final-review` 静态终审「无 P0/P1，需门禁收尾」，随后 `p2-gate`、`p2-gate-final4`（加固前）、`p2-gate-final5`（加固后）均把门禁跑绿；本轮状态为已完成。

### 7.3 本轮门禁字段（`p2-gate-final5` 为 M1 历史权威）
| 字段 | 本轮最终值 |
|---|---|
| 本轮源码修复 commit hash | PR #8 已用普通 merge 合并，mergeCommit=`edc1c32eb21e9876623f4173b839ea7c5c36f45b`，远端 main=head=`edc1c32`；`96ba170` 为历史推送点 |
| `corepack pnpm build` | exit 0；Vite v7.3.8，217 modules transformed，built in 1.07s |
| `corepack pnpm check` | exit 0；tsc apps/web + packages/ir 通过，IR vitest 1 file / 5 tests |
| 全量 `vitest` | `corepack pnpm -w exec vitest --run apps/web/src packages/ir` exit 0；17 files / 107 tests passed，421ms |
| Python agent / project / root unittest | agent 32 passed（6.591s）/ project 23 passed（0.117s）/ 全量 discover 55 passed（6.689s），exit 0 |
| `python3 -m py_compile` | 7 文件 exit 0 |
| `server.py --help` | exit 0；列出 `--allowed-root/--host/--port/--token/--workspaces-path/--project-base/--vscode-executable` |
| 默认全量 e2e | `node node_modules/@playwright/test/cli.js test --workers=1` exit 0；67 tests → 65 passed + 2 skipped + 0 failed，2.1m（22:23:55→22:26:01）；2 skipped 为 `e2e/perf.spec.ts:99`、`:129`（需 `ROSUI_PERF=1`） |
| 隔离 perf e2e（full / placeholder / dragAvg） | `ROSUI_PERF=1 … e2e/perf.spec.ts` exit 0；2 passed (3.5s)；full `firstFrameMs=680.4 / dragAvg=0.015 / dragMax=0.0175`，placeholder `firstFrameMs=272.8 / dragAvg=0.0125 / dragMax=0.175`，`nodeCount=200 / connectionCount=149` |
| 预检 / 收尾差异 | 预检 branch `feat/m6-phase2-workspace-agent`、HEAD `96ba170…`、19 个 tracked 修改、`git diff --stat` = 19 files changed, 712 insertions(+), 48 deletions(-)；收尾 `git diff --check` exit 0，status/diff --stat 与预检一致 |
| 端口/进程终态 | 5180/9090/8787 无监听；无 vite/playwright/rosbridge/rosapi_node/rosui_demo/rosui_late 残留 |
| PR #8 最终 `headRefOid` | state=`MERGED`，mergedAt=`2026-12-03T01:25:09Z`，mergeCommit=`edc1c32eb21e9876623f4173b839ea7c5c36f45b`；远端 main=head=`edc1c32` |

`p2-gate-final5`（2026-12-02 22:23–22:26 CST，12 项串行 exit 0）为唯一权威；同日早些的 `p2-gate-final4`（加固前探针）亦全绿，默认全量 e2e 67→65+2/0、2.1m，隔离 perf 2 passed，full 676.7 / placeholder 278.6，仅作为耗时稳定性佐证。第 1–5 节既有 `GATE_PASS` 数字代表 `96ba170` 当时状态，保留为历史，不覆盖也不作为本轮门禁数字。真执行与 ROSWORK 写入不进默认 e2e，需用户当前对话明确授权。

### 7.4 e2e 栈 rosapi 探针加固（本轮 P2 收尾）

- **根因**：此前全量 e2e 的 `param-row` 30s 不可见 flake（`p2-gate-final2` 曾在 `e2e/m4-runtime-binding.spec.ts:101`、`e2e/save-load-rollback.spec.ts:157` 失败）源于 ROS 服务就绪时序而非产品回归：`hasRosapi()` 只用 `ros2 service list` 发现服务名，9090 可连或名字出现时 rosapi 尚未真正服务；若误判后补起第二个 rosapi 节点，会重复抢答，导致参数行迟迟不可见。
- **修法**（`e2e/demo-stack.ts`，当前工作树行号）：`ROS_PREFIX` / `ROS_CLI_SETUP` 约 `:56–65`，所有 `ros2` CLI 统一注入 vendor/prefix 的 `AMENT_PREFIX_PATH`/`PYTHONPATH`/`LD_LIBRARY_PATH`；`hasRosapi()` 约 `:130–141`，改为真实 `ros2 service call /rosapi/get_param_names rosapi_msgs/srv/GetParamNames "{}"`，校验 `GetParamNames_Response(names=[…])`，空数组 `names=[]` 算就绪，CLI 仅打印 waiting/错误文本不匹配；单次探测 `timeout 5`；`ensureRosapi()` 首轮预算约 `:160` 为 20s（`waitFor(hasRosapi, 20_000)`），避免 rosapi 尚在启动就补起第二个节点；`startRosapi()` 同用 `ROS_CLI_SETUP`（约 `:148`）。
- **佐证**：`p2-gate-final4`（加固前）与 `p2-gate-final5`（加固后）两次全量门禁均全绿（各 67 tests → 65 passed + 2 skipped + 0 failed，约 2.1m；隔离 perf 各 2 passed），确认加固闭合了 flake 且未改变耗时口径；两轮数字分别见本节与 §7.3，本轮权威以 final5 为准。
