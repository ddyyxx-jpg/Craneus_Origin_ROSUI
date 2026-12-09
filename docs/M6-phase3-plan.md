# M6 Phase3 实施计划（已实施，p3-gate5 通过）

> 状态：**已实施并通过 `p3-gate5`**（2026-12-09 12:40 CST，12 项串行 exit 0，HEAD 全程 b40e748）。能力与协议细节以本文与 [`docs/M6-phase3-protocol3.md`](M6-phase3-protocol3.md) 为准；M1/protocol 1 与 M2/protocol 2 冻结不变。历史基线（非当前权威）：`p3-gate3`（2026-12-08 22:53 CST，12 项串行 exit 0，HEAD 全程 `8b12147`）。
> 基线：**PR #9 已合并**，mergeCommit `8b121479f066c0242b145b4766eb5c3052e9f162`（base `main`）；分支 `feat/m6-phase3-nodes` 从该基线切出。
> 依据：`docs/M6-落地方案.md`（Phase 3 / AC-5/6/7）、`docs/M6-phase2-protocol2.md`（附录格式与冻结边界）、`docs/M6-phase2-m2-plan.md`（分步/写域/门禁口径）、`apps/web/src/ui/EditorTabs.tsx`（旧 tab/testid 现状）。
> 发布：**Phase 3 合成单个 PR 交用户审，不 merge**；Phase 3 PR #10 已创建（初始 head b40e748，OPEN，MERGEABLE）；review 修复后的最终 head 以 PR headRefOid 为准。

## 0. 结论先行与最终范围

- M3 新能力统一归 **M6 Phase 3 / protocol 3**：3 条新路由 + 前端三类动态节点 + Inspector + 只读 Topic / Code Tab；新响应 `data.protocol=3`。
- **不新增 ErrorCode**、**GraphIR v1 不变**、**不新增事件通道**、**不写 ROSWORK**、**不内置通用代码编辑器**；初始画布仍 **5 节点 / 1 连线**，`current-ir` 快照断言未放宽。
- `WorkspaceParam` / `WorkspaceDriver` / `WorkspaceTopic` 只用 registry key `workspaceParam` / `workspaceDriver` / `workspaceTopic` 动态注册，**不进入初始 5 节点**。
- 服务端只新增 `V3_ROUTES` / `handle_v3_request`，`server.py` 在 M2 路由之后注册；token 由 dispatch 统一校验，envelope 沿用 `{ ok, data?, error? }`。
- 验收报告：`docs/reviews/M6-phase3-acceptance.md`；`git diff --check` exit 0。

## 1. 冻结边界

### 1.1 M1 / protocol 1 与 M2 / protocol 2 不可回退

- `GET /api/health` 仍 `protocol:1 / mode:'m1'`；M2 路由仍 `protocol:2`；不新增 health 字段。
- `ErrorCode` 仍为 `UNAUTHORIZED | ROOT_NOT_ALLOWED | PATH_ESCAPE | NOT_FOUND | SCAN_FAILED | VSCODE_NOT_FOUND | PROJECT_INVALID | WRITE_DISABLED | BAD_REQUEST`；M3 全部错误复用既有码。
- `GraphIR v1` 与 `parseGraph().strict()` 不变；参数树、驱动、话题、代码视图与 UI session 不进 IR；`editor-tab-graph`、`editor-tab-ir`、`editor-pane-graph`、`editor-pane-ir`、`current-ir` 等旧 testid 原样保留。
- token / `127.0.0.1:8787` / realpath 白名单 / 备份命名与原子写 / M2 sidecar `rosui.m2.settings.v1` 不变；v3 handler 不做二次鉴权、不写文件。

### 1.2 产品边界

- 驱动启动按钮先 dry-run，复用 M2 execution plan；M3 不新增执行/写回路由。
- 代码 Tab 只读、带行号；大批量编辑仍在用户 VSCode；`launch_arg` 类参数首版只读 + 建议 diff，runtime 参数复用既有 `rosapi/set_param`。
- 话题信息不足时用 `ros2 topic info --verbose` / `ros2 node info` 补齐；失败显示 raw output warning，不做 DDS 抓包。
- e2e 默认 mock 或隔离 `ROS_DOMAIN_ID=42`；不写 ROSWORK。

## 2. 实施完成情况（S1–S6 全部交付）

| 步骤 | 写域 | 落地结果 |
|---|---|---|
| S1 后端 protocol 3 路由 | `services/rosui-agent/api/v3_routes.py`、`tests/agent/test_v3_routes.py`、`server.py`（仅注册） | 3 条路由注册于 M2 之后；token 由 dispatch 校验；单测/编译全绿 |
| S2 前端 client 与数据仓 | `apps/web/src/services/m3Client.ts`、`apps/web/src/workspace/dataStore.ts` | `createM3Client` 三方法与 `ApiEnvelope<T>` DTO；不写 IR、不落盘 |
| S3 三类节点、参数树与 Inspector | `apps/web/src/rete/**`、`apps/web/src/inspector/**` | 三类 registry key 动态注册；Inspector command/cwd/env/log；LOD 尺寸实测入 `TYPE_SIZES` |
| S4 Topic Graph | `apps/web/src/topic/**` | QoS 徽标、流向边、不兼容警告；fixture 三题全绿 |
| S5 代码 Tab 与 EditorTabs | `apps/web/src/code/**`、`apps/web/src/ui/EditorTabs.tsx` | 只读带行号；旧 testid 与 `current-ir` 不丢 |
| S6 e2e / 门禁 / 验收 | `e2e/m6-nodes.spec.ts`、fixture 内联在 `apps/web/src/workspace/mockTransport.ts`、`docs/reviews/M6-phase3-acceptance.md` | AC-5/6/7 覆盖；默认全量 e2e + 隔离 perf 通过 |

## 3. AC 完成表

| AC | 验收点 | 结果 |
|---|---|---|
| AC-5 参数/工作区节点 | `WorkspaceParam` 参数树 ≥3 层（workspace/package → node → parameter group → parameter），`param-tree-group`/`param-tree-row`/`param-tree-toggle` 可见；行内含名称/类型/值/默认/来源文件:行号/`launch_arg` 标记；复用 number/text/boolean/select/pose/json 控件；runtime 绑定走既有 `rosapi/set_param`，`launch_arg` 首版只读 + 建议 diff；初始 5 节点不变 | ✅ 已实现，e2e 覆盖 |
| AC-6 驱动节点与 Inspector | 驱动卡片含启用/禁用态与 dry-run 启动；Inspector 显示 command/cwd/env/log 四 tab；`WorkspaceDriver` 动态注册 | ✅ 已实现，e2e 覆盖 |
| AC-7 话题节点与 Topic Graph | `WorkspaceTopic` 动态注册；Topic Graph 展示 pub/sub 端点、message type、QoS 四元组、流向动画与不兼容警告；不做 DDS 抓包 | ✅ 已实现，e2e 覆盖 |
| 只读 Code Tab | 文件选择 + 行号 + 文本，无写按钮、无通用编辑器 | ✅ 已实现，e2e 覆盖 |

**LOD 实测 `TYPE_SIZES`**：`WorkspaceParam` 448×254、`WorkspaceDriver` 180×243、`WorkspaceTopic` 250×218；k=1→0.2→1 缩放后 socket 中心偏移 ≤2px。

## 4. Protocol 3 实现

- 三条路由：`POST /api/v3/drivers/scan`、`POST /api/v3/topics/scan`、`POST /api/v3/file/read`；成功 `data.protocol=3`（字面量数字 3），失败 `{ ok: false, error }` 不带 `data.protocol`。
- token 由 dispatch 统一校验（v3 handler 不二次鉴权）；envelope 沿用 `{ ok, data?, error? }`；不新增 ErrorCode。
- `file/read` 限制：`startLine` 缺省 1，`maxLines` 缺省 400、上限 **2000**（超限 `BAD_REQUEST`）；白名单 realpath 校验、拒绝 symlink 逃逸；1MB 上限、UTF-8 解码；严格只读，不写 ROSWORK。
- 扫描失败用 `warnings`/`source='unavailable'` 表达，不伪造成功数据；`source` 语义：`ros2-cli`（CLI 解析成功）/ `unavailable`（静态信息不全且 CLI 失败）/ `fixture`（仅前端 mock，非后端产出）。

## 5. 最终门禁 `p3-gate5`（权威）

2026-12-09 12:40 CST，12 项串行 exit 0，HEAD 全程 `b40e748`。

| 项 | 结果 |
|---|---|
| `corepack pnpm build` | 0（Vite 241 modules，1.16s） |
| `corepack pnpm check` | 0（IR 5/5） |
| vitest | 34 files / 194 tests |
| Python agent / project / root | 90 tests（89 passed + 1 skipped）/ 23 / 113（112 passed + 1 skipped） |
| `python3 -m py_compile` | 8 个本次新增/改动 py 通过 |
| `server.py --help` | 0 |
| 默认全量 e2e | 79 tests → 77 passed + 2 skipped + 0 failed（2.2m） |
| 重点 spec | m6-nodes 5/5、lod.spec.ts 5/5（LOD 修复后）、m4-runtime-binding 5/5 |
| 隔离 perf | 2 passed（full 666.8ms / placeholder 274.0ms，dragAvg 0.0125/0.015，200 节点 / 149 连线） |
| `git diff --check` | 0 |
| 端口/进程 | 5180/9090/8787 无监听、无残留进程 |

历史基线（非当前权威）：`p3-gate3`（2026-12-08 22:53 CST，12 项串行 exit 0，HEAD 全程 `8b12147`）：build 0、check 0、vitest 34 files / 189 tests、Python agent 82 passed + 1 skipped (83 total) / project 23 / root 105 passed + 1 skipped (106 total)、py_compile 7 个本次改动 py、e2e 77 passed + 2 skipped + 0 failed、perf full 669.4ms / placeholder 299.4ms。

## 6. 静态终审与风险

- `p3-review2`：可发布，无 P0/P1。
- 低风险 P2：后端 scanner `ParamSourceRef` 尚未产出可选 `defaultValue`/`launchArg`（真实扫描回退显示当前值、无 launch_arg 标记）；`ROS_DOMAIN_ID=42` 为 e2e 隔离域。
- Phase 3 PR #10 已创建（初始 head b40e748，OPEN，MERGEABLE）；review 修复后的最终 head 以 PR headRefOid 为准。

## 7. 发布方式

S1–S6 合成**单个 Phase 3 PR #10（已创建）**，交用户审，**不 merge**；未经当前对话明确授权不 push。
