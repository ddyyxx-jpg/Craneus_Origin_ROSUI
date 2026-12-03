# M6 Phase2-M2 实施计划（候选，待用户确认后开工）

> 状态：**实施计划（候选，待用户确认后开工）**。本文只定范围、接口与门禁，不含实现代码；未经用户当前对话确认不写代码、不 commit/push、不跑 e2e。
>
> 依据：`docs/M6-落地方案.md`（M2/Phase 定义）、`docs/M6-D2-D8-通用工作区与参数节点方案.md`（§2A.5 模式边界、§3.4 YAML 写回边界）、`docs/M6-phase2-contract.md`（冻结的 `M1 / protocol 1`：envelope/ErrorCode/`WRITE_DISABLED`/备份命名 §4.7/原子写）、`docs/reviews/M6-phase2-m1-acceptance.md`（M1 已交付能力与门禁口径），以及代码现状 `apps/web/src/services/agentClient.ts`、`apps/web/src/ros/RosClient.ts`、`apps/web/src/workspace/**`、`services/rosui-agent/{server.py,api/*_routes.py,param_index/yaml_index.py,sidecar/atomic.py,scanner/workspace.py,security.py}`、`e2e/demo-stack.ts`、`playwright.config.ts`。
>
> 当前基线：分支 `feat/m6-phase2-workspace-agent` @ `96ba170`（PR #8 未 merge，最终 head 以 PR #8 `headRefOid` 为准）；M1/protocol 1 冻结不变，M2 不得回退其 envelope、ErrorCode、token、loopback 8787、白名单 realpath、默认 `dryRun=true` 与备份命名/原子写语义。

## 0. 结论先行与推荐范围

- **推荐首轮 M2a = S1 + S2 + S3**（YAML 写回核心库 → 写回 API + 权限 → 前端预览/确认 UI）。取舍理由：三步构成“能安全写一个小范围 YAML 文件并让用户看见/确认”的最小闭环；S1/S2 可在 `tempfile.TemporaryDirectory()` 中完全离线验证，S3 用 mock transport/e2e 不触碰真实 ROS 工作区，因而能守住 M1 冻结边界与默认门禁。
- **S4（watcher/变更回灌）、S5（真执行链）、S6（ROSWORK 真机 smoke）列入下一轮候选**：S4 依赖 S2 的写回事件/origin token 与 UI 侧参数源刷新链路稳定；S5 依赖 S3 的确认 UI 与独立进程/授权流程；S6 依赖 S5 且必须单独 opt-in 归档。三者都不进首轮 M2a，也不进默认 e2e。
- **协议判断**：M2a **沿用 `M1 / protocol 1`**，不新增 ErrorCode、不改 envelope、不改 health 的 `protocol/mode` 字段；写回能力通过新路由 + 新请求字段表达，旧 M1 路由与 DTO 零改动。若后续 S4 引入新事件通道、或 S5 引入进程/执行类错误码，届时另开 **M2/protocol 2 附录**（由用户/lead 拍板），不在 M1 协议上追加字段。

## 1. 冻结边界（M1/protocol 1 不可回退）

- `GraphIR v1`（`packages/ir/src/index.ts` 的 `GraphIR` 与 `parseGraph().strict()`）不变；workspace/package/launch/param source/diagnostics/UI session 不进 GraphIR；折叠状态进 UI sidecar。
- 所有 `/api/*` 仍为 `{ ok, data?, error? }` envelope 与既有 `ErrorCode` 集合：`UNAUTHORIZED | ROOT_NOT_ALLOWED | PATH_ESCAPE | NOT_FOUND | SCAN_FAILED | VSCODE_NOT_FOUND | PROJECT_INVALID | WRITE_DISABLED | BAD_REQUEST`；transport 本地失败仍映射 `BAD_REQUEST`，不新增 `TIMEOUT`/`UNAVAILABLE`。
- agent 仍只绑 `127.0.0.1:8787`，所有 `/api/*` 带 `X-Rosui-Token`，路径 realpath 后必须在白名单 root 内；`WRITE_DISABLED` 仍是“写回未启用”的显式错误码，本项目内仅用于“无明确 allowWrite 时的拒绝”。
- 原子写/备份沿用契约 §4：同目录临时文件 → `flush`/`fsync` → `os.replace` → 目录 `fsync`（可行时）；备份命名 `<basename>.bak-<UTCCompact>-<pid>-<uuid>`，冲突不覆盖；失败原文件不变；禁止跟随 symlink 写入。
- 现有 `data-testid` 全部保持；新增 e2e 只用新 testid，不复用/覆盖旧选择器。初始画布仍为 5 节点 / 1 连线，`e2e/workspace-shell.spec.ts` 断言不放宽。

## 2. 分步实施计划（S1–S6）

### S1 — YAML 写回核心库（首轮 M2a）

- **目标**：在 `services/rosui-agent/param_write/**` 实现按 `ParamSourceRef` 定位的单键写回核心；只改目标 key，保留注释/缩进/其他内容；失败原文件字节不变。真实写回首轮**只允许 `tempfile.TemporaryDirectory()`**中的临时 YAML，生产 ROS 工作区写回留到 S-later 显式 opt-in。
- **改动/新增文件**：新增 `services/rosui-agent/param_write/__init__.py`、`services/rosui-agent/param_write/yaml_rewrite.py`、`services/rosui-agent/tests/agent/test_yaml_rewrite.py`；只读复用 `param_index/yaml_index.py` 的 `ParamSourceRef`/`keyPath` 语义、`sidecar/atomic.py` 的 `atomic_write_bytes` + `backup_path_for` + `utc_compact`；不改 scanner/security/server。
- **接口形状（Python，伪签名）**：
  - `preview_yaml_key_rewrite(ref: ParamSourceRef, expectedValue: ParamJsonValue, newValue: ParamJsonValue, *, text: str | None = None) -> RewritePreview`，返回 `{ sourceId, keyPath, line, column, before: str, after: str, unifiedDiff: str, wouldWrite: bool }`；只读、不落盘。
  - `rewrite_yaml_key(ref: ParamSourceRef, expectedValue: ParamJsonValue, newValue: ParamJsonValue, *, targetRoot: str, backupDir: str) -> RewriteResult`，返回 `{ sourceId, backupPath: str | None, bytesWritten: int, rewrittenPath: str }`；内部按 `keyPath|line|column` 定位后调用 `atomic_write_bytes`。
  - 校验：`expectedValue` 必须与索引中的当前值完全相等（含类型与数组顺序）才允许写；否则返回不匹配错误，preview 与 rewrite 行为一致。
  - 拒绝：alias（`&`/`*`）、merge key（`<<`）、multiline 标量（`|`/`>`）、复杂节点（map/list/含注释缠绕的目标值）、目标行不是唯一标量键、size/alias 超过 `yaml_index.py` 既有上限 → 统一映射 `BAD_REQUEST`，不写任何字节。
- **协议版本**：不新增（核心库无 HTTP 面）。
- **测试（Python unittest，全在临时目录）**：happy path（嵌套 key/数组索引 `[n]`/转义点号）、`expectedValue` 不匹配拒绝、alias/merge/multiline/复杂节点拒绝、注释/缩进/其他 key 保持不变、失败时原文件 mtime+bytes 不变、备份名含 UTCCompact+pid+uuid 且冲突不覆盖、symlink 目标拒绝。
- **门禁**：`python3 -m unittest discover -s services/rosui-agent/tests/agent -p 'test_*.py' -v`、`python3 -m py_compile <新增 py>`、`git diff --check`；不跑 e2e。入口仅 `tempfile.TemporaryDirectory()`，禁止 `/home/ddyyxx/ROSWORK`。
- **风险与回滚**：风险是文本级改写误伤注释或相邻 key。回滚：S1 全部为新增文件，删除即回滚；真实文件只在临时目录中生成，用户工作区零写入。

### S2 — 写回 API + 权限（首轮 M2a）

- **目标**：把 S1 暴露为受双写守卫控制的 HTTP 路由；preview 可默认只读，write 必须显式 `allowWrite=true` 且 `dryRun=false` 才落盘；首轮 `allowWrite=true` 仅接受临时目录根，`/home/ddyyxx/ROSWORK` 等生产 root 一律 `WRITE_DISABLED`。
- **改动/新增文件**：新增 `services/rosui-agent/api/param_write_routes.py`、`services/rosui-agent/tests/agent/test_param_write_routes.py`；小改 `services/rosui-agent/server.py`（注册 `PARAM_WRITE_ROUTES` 到 dispatch）、`services/rosui-agent/security.py`（复用 `AgentError`/envelope/HTTP_STATUS，不改 ErrorCode 集合）；只读复用 `param_write/yaml_rewrite.py`、`sidecar/atomic.py`。
- **接口形状（沿用 envelope，protocol 1）**：
  - `POST /api/param/write/preview`：请求 `{ sourceId, keyPath, expectedValue, newValue, dryRun?: true }`；响应 `data = RewritePreview`（同 S1，含 unifiedDiff），不落盘。错误：`BAD_REQUEST | NOT_FOUND | PATH_ESCAPE | WRITE_DISABLED`。
  - `POST /api/param/write`：请求 `{ sourceId, keyPath, expectedValue, newValue, dryRun: boolean, allowWrite: boolean }`；`sourceId` 必须由当前已索引 `ParamSourceRef` 解析到白名单 root 内的普通文件；响应 `data = RewriteResult`，`dryRun=true` 时 `wouldWrite=true` 且 `backupPath=null`、不落盘。错误：`BAD_REQUEST | NOT_FOUND | ROOT_NOT_ALLOWED | PATH_ESCAPE | WRITE_DISABLED`（生产 root 或 `allowWrite!==true` 均走 `WRITE_DISABLED`，复用而非新增码）。
  - **双写守卫**：`dryRun` 默认 `true`（缺省即不写）；`allowWrite` 默认 false 且必须显式为 `true`；两者同时满足才允许 `rewrite_yaml_key()`。token/`X-Rosui-Token`、loopback、白名单 realpath 校验不变；不接任意 shell、不走 sudo。
- **协议版本**：**沿用 protocol 1**，理由：新路由是能力增量，请求/响应全部用既有 envelope 与 ErrorCode，`WRITE_DISABLED` 语义（显式拒绝写回）完整复用；health 仍报 `protocol:1, mode:'m1'`；不为写回追加新 ErrorCode，避免破坏 M1 冻结的 ErrorCode 集合。
- **测试（Python unittest + dispatch 级）**：经 `RosuiAgent.dispatch()` 的真实路由断言 token 缺失→`UNAUTHORIZED`、未知字段→`BAD_REQUEST`、生产 root 即使 `allowWrite=true` 也 `WRITE_DISABLED`、`dryRun=true` 不生成备份、`allowWrite` 缺省被拒、alias/expectedValue 不匹配不落盘、原文件 bytes 不变。
- **门禁**：agent/project/root 三套 unittest、`python3 -m py_compile` 新增 py、`timeout 5 python3 services/rosui-agent/server.py --help` exit 0 且描述仍为 read-only 起步、`git diff --check`；不跑 e2e。
- **风险与回滚**：风险是新路由误把生产路径当可写。回滚：从 dispatch 移除 `PARAM_WRITE_ROUTES` 并删新增路由/测试文件；不改任何既有路由行为。

### S3 — 前端预览/确认 UI（首轮 M2a）

- **目标**：在参数节点/Inspector 上提供“编辑 → diff 预览 → 逐项确认 → 失败提示”的闭环；用户未确认前只调 preview，不触发 write。
- **改动/新增文件**：新增 `apps/web/src/paramWrite/{model.ts,diff.ts,confirmDialog.tsx,index.ts}` 与对应 `*.test.ts`；小改 `apps/web/src/services/agentClient.ts`（`AgentClient` 增加 `previewParamWrite` / `writeParam` 两个方法与请求/响应 DTO，不改既有 DTO/ErrorCode）、`apps/web/src/paramNodes/{nodes.tsx,renderers.tsx}` 中挂写入口、`apps/web/src/workspace/store.ts`（仅转发写回结果/错误，不改快照结构）、新增 `e2e/m6-param-write.spec.ts` 与 `e2e/fixtures/param-write/**`（mock preview/write envelope）。不改 `packages/ir/**`、`playwright.config.ts`、`apps/web/src/ros/RosClient.ts`（runtime `set_param` 仍走既有 binding，与本步源文件写回分离）。
- **接口形状（TS DTO，伪签名）**：
  - `previewParamWrite(req: { sourceId; keyPath; expectedValue; newValue; dryRun?: true }): Promise<ApiEnvelope<RewritePreview>>`
  - `writeParam(req: { sourceId; keyPath; expectedValue; newValue; dryRun: boolean; allowWrite: boolean }): Promise<ApiEnvelope<RewriteResult>>`
  - UI 先 preview 展示 before/after + unifiedDiff；逐项勾选确认后才以 `dryRun:false, allowWrite:true` 调用 write；错误按 `error.code` 显示（`WRITE_DISABLED` 明确提示“当前 root 未开放写回”）。
- **协议版本**：不新增（前端只调用 S2 的 protocol 1 路由）。
- **测试（vitest + e2e）**：vitest 覆盖 diff 渲染、confirm 状态机、错误 envelope 映射、旧 testid 不丢；e2e 用 mock agent 断言只 preview 不落盘、确认按钮才发 write、`WRITE_DISABLED` 提示可见。新增 testid 命名规范：统一 `param-write-` 前缀，如 `param-write-preview`、`param-write-diff-row`、`param-write-confirm-item`、`param-write-confirm-all`、`param-write-error`、`param-write-applied`；禁止复用/覆盖 `current-ir`、`node`、`number-control`、`param-browser` 等旧选择器。
- **门禁**：`corepack pnpm build`、`corepack pnpm check`、全量 vitest（17 files / 107 tests passed 基线，进入 M2 后应维持）、默认全量 e2e（当前基线 67 tests → 65 passed + 2 skipped，新增用例另计且不降低既有断言）、隔离 perf e2e、`git diff --check`；`workers: 1` 与 5180/9090 端口不变。
- **风险与回滚**：风险是把折叠/确认状态塞进 GraphIR 或污染初始 5 节点。回滚：删除 `apps/web/src/paramWrite/**` 与新增 e2e/fixture，恢复 `agentClient.ts`/`paramNodes`/`store.ts` 三处的小改；折叠状态始终只在 UI sidecar/组件 state。

### S4 — 文件 watcher / 变更回灌（下一轮候选）

- **目标**：参数 YAML 外部编辑后 UI 能刷新参数源与消费节点参数列表；自写回不产生回声；同 YAML 串行化。
- **通道拍板（必须二选一，本计划默认建议）**：**首轮建议轮询**，理由：M1 契约明确“不做文件 watcher / SSE / WebSocket”，S2 写回是低频、用户显式确认操作，前端在打开参数源面板时按 1s 间隔调 `POST /api/workspace/scan`（或单文件索引接口）即可满足回灌，零新协议通道、零 SSE 连接生命周期/token 传输复杂度，最省门禁成本。**备选 SSE**：若用户要求“实时”，则新增 `GET /api/events`（SSE，携带 token 走 header、仅 loopback），去抖 200–300ms、origin token 抑制回声；SSE 事件通道属 M1/protocol 1 之外，需开 **M2/protocol 2 附录** 并由 lead/用户拍板字段与错误码。
- **改动/新增文件（SSE 备选）**：`services/rosui-agent/watcher/**`、`services/rosui-agent/api/events_routes.py`、`services/rosui-agent/tests/agent/test_events_routes.py`、`apps/web/src/services/agentEvents.ts`、e2e `m6-param-watch.spec.ts`；`server.py` 再注册事件路由。（轮询方案则主要改前端 store 与单测，不动 server。）
- **接口形状（如开 SSE）**：`GET /api/events?workspaceId=...` → `text/event-stream`，事件 `param-source-changed { sourceIds, originToken?, at }`；origin token 由 S2 写回响应带回，客户端收到同 token 事件时只刷新一次、不二次回写；同文件写回串行队列 + 外部改动先提示 diff/重载，不静默覆盖；去抖 200–300ms。
- **依赖**：S2（写回 origin token 与事件源）、S3（UI 侧 diff/提示复用）。**门禁**：若新增 SSE 事件通道必须附 protocol 2 附录；默认 e2e 只验 mock 事件，不触真实文件。
- **风险与回滚**：轮询延迟/多请求 vs SSE 长连接与 token 生命周期。回滚：关闭轮询开关或摘除 events 路由与附录，M1 只读链路不受影响。

### S5 — 真执行链（下一轮候选，默认 dry-run）

- **目标**：`colcon build`/`ros2 launch`/单节点/RViz-Gazebo 选择；默认 dry-run 只返回 argv/cwd/env 差异；真执行需当前对话用户授权。
- **改动/新增文件（待下一轮细化）**：`services/rosui-agent/build.py`、`process.py`、`visualizer.py`、`api/process_routes.py`、`tests/agent/test_process*.py`，前端 Toolbar Run 与 e2e/mock fixture；复用 `e2e/demo-stack.ts` 已验证的 detached process group + `/proc/<pid>/stat` starttime 回收模式（`captureDetachedGroup`/`killDetachedGroup` 的 starttime 校验思路，Python 侧等价实现）。
- **接口形状（草案）**：`POST /api/build|/api/process/start|/api/process/stop|/api/visualizer/start`，请求含 `dryRun`（默认 true）、一次性 confirm token（用户当前对话授权后生成）、固定 `templateId` + 枚举 args；拒绝 shell 元字符、无 sudo；`source /opt/ros/jazzy/setup.bash` 再 source workspace setup；RViz 默认沿用 launch 内置、Gazebo 无 world 明确报错。
- **协议版本**：若复用既有 ErrorCode 集合与 envelope 则仍可挂 protocol 1 附录；一旦新增 `CONFIRM_REQUIRED`/`DRY_RUN_REQUIRED`/`CMD_MISSING` 等码，必须开 **M2/protocol 2 附录**（建议）。
- **门禁与风险**：真执行不进默认 e2e；默认门禁只用 mock agent/fixture；进程回收用 PGID + starttime 防 PID 复用误杀。回滚：不注册执行路由，或保持 `dryRun=true` 全局默认。

### S6 — ROSWORK 真机 smoke（opt-in，单独归档）

- **目标**：仅用户当前对话明确授权时，真扫 `/home/ddyyxx/ROSWORK` 并核对包/诊断/参数定位；不改源文件、构建产物；build/install/log 基址与 ROS 日志放临时目录。
- **改动/新增文件**：仅新增 opt-in 脚本/报告（如 `scripts/roswork-smoke.*`、`docs/reviews/M6-phase2-m2-roswork-smoke.md`），不进默认门禁；需 lead 单独指定写域。
- **协议版本**：不新增（复用 S1–S3 路由）。**门禁**：单独归档授权来源、命令、退出码、残留进程与端口检查；不进默认 e2e，不进 PR #8 常规门禁。
- **风险与回滚**：误写 ROSWORK 或残留进程。回滚：授权即明确“只读 smoke”，任何写回/编译/launch 都需另一次显式授权。

## 3. 任务拆解与写域（子代理粒度，写域互不重叠）

| 任务 | 写域文件/目录 | 依赖 | 验收标准 | 并行/串行 | PR #8 merge 后才能在 main 动？ |
|---|---|---|---|---|---|
| T1（S1 核心库） | `services/rosui-agent/param_write/**`、`services/rosui-agent/tests/agent/test_yaml_rewrite.py` | 无 | 仅临时目录写；S1 测试全绿；原文件失败不变 | 可与 T2 并行 | 是（若落到 main，须等 PR #8 merge；当前分支仅追加不覆盖） |
| T2（S2 路由） | `services/rosui-agent/api/param_write_routes.py`、`services/rosui-agent/tests/agent/test_param_write_routes.py`；小改 `server.py`/`security.py` 仅注册与复用 | T1（接口定型） | dispatch 级 token/双写守卫/WRITE_DISABLED 测试全绿；既有路由零回归 | 与 T1 契约对齐后并行实现 | 是 |
| T3（S3 前端） | `apps/web/src/paramWrite/**`、`apps/web/src/services/agentClient.ts`、`apps/web/src/paramNodes/**`、`apps/web/src/workspace/store.ts`、`e2e/m6-param-write.spec.ts`、`e2e/fixtures/param-write/**` | T2（接口 freeze） | build/check/vitest/e2e 全绿；旧 testid 不变；初始 5 节点不变 | 与 T2 并行（按 freeze 的 DTO） | 是 |
| T4（S4 watcher） | `services/rosui-agent/watcher/**`、`api/events_routes.py`、`tests/agent/test_events_routes.py`、`apps/web/src/services/agentEvents.ts`（或仅前端轮询文件） | T2、T3 | 去抖/抑制回声/串行队列测试；若 SSE 则附录落地 | 下一轮，串行 | 是 |
| T5（S5 执行链） | `services/rosui-agent/{build.py,process.py,visualizer.py,api/process_routes.py,tests/agent/test_process*.py}`、前端 Toolbar/Run、`e2e/m6-run.spec.ts` | T3（确认 UI） | dry-run 默认、真执行 opt-in、PGID+starttime 回收测试 | 下一轮 | 是 |
| T6（S6 smoke） | `scripts/roswork-smoke.*`、`docs/reviews/M6-phase2-m2-roswork-smoke.md`（写域由 lead 另定） | T5 + 用户当前对话授权 | 授权/命令/退出码/残留检查归档 | 下一轮，单独 | 是 |

- 当前 `feat/m6-phase2-workspace-agent` 上 PR #8 未 merge；所有 M2 任务若要在 `main` 上落地，必须等 PR #8 merge 后另切 M2 分支/PR。用户未授权前不 commit、不 push；本文不预设分支策略。
- 写域冲突规避：`server.py`/`security.py` 仅 T2 触碰；`agentClient.ts` 仅 T3 触碰；`packages/ir/**`、`playwright.config.ts`、`package.json`、`AGENTS.md` 无人可写，需变更先报 lead。

## 4. 门禁计划（每步交付前必跑，按序）

1. `corepack pnpm build` exit 0。
2. `corepack pnpm check`（tsc 双包 + IR vitest）exit 0。
3. 全量 vitest：`corepack pnpm -w exec vitest --run apps/web/src packages/ir`，基线 **17 files / 107 tests passed**，进入 M2 后应维持、不减少。
4. Python unittest：`python3 -m unittest discover -s services/rosui-agent/tests/agent -p 'test_*.py' -v`（基线 agent 32 tests）、`.../tests/project`（基线 project 23 tests）、root discover（基线 55 tests，为 `tests` 目录总数，包含 agent 与 project 子树，三者不相加）；新增用例另计，不减少。
5. `python3 -m py_compile` 覆盖所有新增/改动 py；`timeout 5 python3 services/rosui-agent/server.py --help` exit 0，描述仍为只读 agent 起步，不绑定端口。
6. 默认全量 e2e：`corepack pnpm exec playwright test --workers=1`，当前基线 **67 tests → 65 passed + 2 skipped**；新增 e2e 只追加、不降低既有断言，`workers: 1` 与 5180/9090 不变。
7. 隔离 perf e2e：`ROSUI_PERF=1 node node_modules/@playwright/test/cli.js test e2e/perf.spec.ts --workers=1`（基线 2 passed，`e2e/perf.spec.ts:99` / `:129`），full `firstFrameMs ≈680.4ms` / placeholder `≈272.8ms`；`placeholder < 0.85 × full` 与拖动成本 `≤ full × 1.2` 不回归。
8. `git diff --check` exit 0。
9. 端口/进程终态检查：无真实 rosbridge/rosui_demo/vite/rosui-agent 残留；真执行与 ROSWORK smoke 不进默认门禁，单独报告授权/命令/退出码/残留。

## 5. 风险与开放问题（请用户拍板，最多 6 条）

| # | 开放问题 | 默认建议 | 影响面 |
|---|---|---|---|
| 1 | 生产 ROS 工作区写回何时开放？ | 首轮仅 `tempfile.TemporaryDirectory()`；S-later 显式 opt-in 才开放生产 root（如 ROSUI 工程模式 `sources/` 副本），直开原仓库写回另行授权 | S1/S2 的 `allowWrite` 白名单；不开放则生产文件零写入 |
| 2 | 是否开 protocol 2？ | M2a 沿用 protocol 1（新路由 + `WRITE_DISABLED` 复用）；S4 SSE 或 S5 新错误码时再开 M2/protocol 2 附录 | 决定 health/ErrorCode 与附录文档；不影响 M1 冻结 |
| 3 | watcher 通道选型？ | 首轮选**轮询**（低频、零协议增量）；要实时再改 SSE + protocol 2 附录 | S4 工作量、连接生命周期、门禁复杂度 |
| 4 | 真执行授权方式？ | 默认 dry-run；真执行须当前对话明确授权 + 一次性 confirm token；不经 sudo、不接任意 shell；不进默认 e2e | S5 接口、安全边界、e2e 隔离 |
| 5 | ROSWORK smoke 时点与归档？ | 放在 S5 之后、用户当前对话明确授权才跑；脚本/报告单独归档，不改源文件/构建产物 | S6 时点、证据口径、默认门禁不受影响 |
| 6 | M2 分支/PR 策略？ | PR #8 merge 前不碰 main；merge 后另切 M2 分支/PR，按 S1→S2→S3 顺序交付；未经当前对话授权不 push | 决定写域落地分支与 review 范围，避免 PR #8 被扩大 |

> 本文为候选实施计划；用户确认第 5 节问题（至少 1–3 与 6）后再开工。任何时候都不得在未经当前对话授权时 commit/push，不得把真执行或 ROSWORK 写入混入默认门禁。
