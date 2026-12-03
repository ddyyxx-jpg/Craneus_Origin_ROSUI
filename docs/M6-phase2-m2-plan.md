# M6 Phase2-M2 实施计划（定稿 / 已拍板）

> 状态：**S1–S6 全量已完成并通过 `m2-gate8`（2026-12-03 14:01 CST，12 项串行 exit 0，HEAD 全程钉住 `4b13df3`）**。M2 PR #9 已创建并推送 review 修复（初始 head `d9bbe7b`；最终 head 以 PR `headRefOid` 为准），交用户审，不 merge；验收与证据见 [`docs/reviews/M6-phase2-m2-acceptance.md`](reviews/M6-phase2-m2-acceptance.md)。本文只记录范围、接口、门禁与完成口径，不含实现代码。
>
> 依据：`docs/M6-落地方案.md`（M2/Phase 定义）、`docs/M6-D2-D8-通用工作区与参数节点方案.md`（§2A.5 模式边界、§3.4 YAML 写回边界）、`docs/M6-phase2-contract.md`（冻结的 `M1 / protocol 1`：envelope/ErrorCode/`WRITE_DISABLED`/备份命名 §4.7/原子写）、`docs/reviews/M6-phase2-m1-acceptance.md`（M1 已交付能力与门禁口径），以及代码现状 `apps/web/src/services/agentClient.ts`、`apps/web/src/ros/RosClient.ts`、`apps/web/src/workspace/**`、`services/rosui-agent/{server.py,api/*_routes.py,param_index/yaml_index.py,sidecar/atomic.py,scanner/workspace.py,security.py}`、`e2e/demo-stack.ts`、`playwright.config.ts`。
>
> 当前基线：**`main@edc1c32` + `feat/m6-phase2-m2-full`**（`main` 基线锁定为 `edc1c32eb21e9876623f4173b839ea7c5c36f45b`，即 M2 分支基点）。M1/protocol 1 冻结不变，M2 不得回退其 envelope、ErrorCode、token、loopback 8787、白名单 realpath、默认 `dryRun=true` 与备份命名/原子写语义；**M2 新能力以 protocol 2 附录声明**（交付物 [`docs/M6-phase2-protocol2.md`](docs/M6-phase2-protocol2.md)），旧 `M1 / protocol 1` 完全不变。

## 0. 结论先行与最终范围

- **全量 S1–S6，一个 PR（已完成，待发布）**：本次 M2 已完整交付 S1 写回核心、S2 API + protocol 2 附录、S3 前端预览确认/设置面板/VSCode 跳转、S4 轮询 watcher、S5 真执行链（默认 dry-run）、S6 只读 ROSWORK smoke 脚本 + 报告，并通过 `m2-gate8`。合成**单个 M2 PR #9** 已创建并推送 review 修复（初始 head `d9bbe7b`；最终 head 以 PR `headRefOid` 为准），交用户审，**不 merge**；PR #8 已用普通 merge 合并（state=`MERGED`，mergedAt=`2026-12-03T01:25:09Z`，mergeCommit=`edc1c32eb21e9876623f4173b839ea7c5c36f45b`；远端 main=head=`edc1c32`），M2 分支从合并后的 `main@edc1c32` 切出（`feat/m6-phase2-m2-full`）。
- **生产 ROS 工作区写回一直开放（产品能力上，非 S-later opt-in）**：`allowWrite` 默认仍由应用设置控制，但不再限制“只能 tempfile”；写回目标按 `ParamSourceRef` + realpath 白名单 + 备份/原子写执行。**测试仍不得写用户原仓库 `/home/ddyyxx/ROSWORK` 源文件**：所有真实写回测试用 `tempfile.TemporaryDirectory()` 或临时副本，ROSWORK smoke 只读。
- **大量代码编辑只用 VSCode**：产品上 ROSUI **不内置通用代码编辑器**，S3 只做单键 YAML 的 diff 预览/逐项确认 + “在 VSCode 打开”入口（复用现有 `dryRun`/open 路由语义，git 插件由用户 VSCode 自行处理）；协作上本轮大批量实现尽量切成小补丁、写域互不重叠，便于用户在 VSCode 里审。
- **开 protocol 2**：写正式 **M2 / protocol 2 附录**（新建 `docs/M6-phase2-protocol2.md` 作为计划中的交付物），声明新路由/事件/设置的版本归属；旧 `M1 / protocol 1` 完全不变（health 仍报 `protocol:1/mode:'m1'`，旧 envelope/ErrorCode/DTO 冻结）。建议每个新响应的 `data` 里带 `protocol: 2`。
- **危险操作全部进应用设置 UI sidecar（localStorage `rosui.m2.settings.v1`，不落盘到服务端文件，不进 GraphIR、不改 protocol 1 DTO）**：`allowProductionWrite`、`vscodeDryRun`、`watcherEnabled` + `watcherIntervalMs`（默认 1000ms，建议 300–5000ms）、`executionDryRun`。默认值仍是安全侧（生产写回默认关、watcher 默认关、VSCode/执行默认 dry-run）；**前端开关打开（生产写回即发送 `allowWrite=true`）后才生效，且真执行/生产写回仍需当前对话明确授权（推荐）**——该句为**推荐**授权方式而非硬阻塞（用户已接受授权方式且能力“一直开放”）。
- **watcher 通道：轮询**（用户接受推荐）：前端按设置间隔只读轮询 `POST /api/workspace/scan`；去抖 200–300ms、同 YAML 串行化、外部改动提示 diff 不静默覆盖；**不引入 SSE/WebSocket**，S4 不开新事件通道。当前 watcher 只读轮询，不读取写入来源，无 origin token 回声抑制，不声称已实现自写回抑制回声。

## 1. 冻结边界（M1/protocol 1 不可回退）与产品边界

### 1.1 M1/protocol 1 冻结边界

- `GraphIR v1`（`packages/ir/src/index.ts` 的 `GraphIR` 与 `parseGraph().strict()`）不变；workspace/package/launch/param source/diagnostics/UI session 不进 GraphIR；折叠状态进 UI sidecar。
- 所有 M1 `/api/*` 仍为 `{ ok, data?, error? }` envelope 与既有 `ErrorCode` 集合：`UNAUTHORIZED | ROOT_NOT_ALLOWED | PATH_ESCAPE | NOT_FOUND | SCAN_FAILED | VSCODE_NOT_FOUND | PROJECT_INVALID | WRITE_DISABLED | BAD_REQUEST`；transport 本地失败仍映射 `BAD_REQUEST`，不新增 `TIMEOUT`/`UNAVAILABLE`。M2 新路由复用既有 ErrorCode 集合，不新增码（如确需新增，须明确列出并标为待 lead 终审）。
- agent 仍只绑 `127.0.0.1:8787`，所有 `/api/*` 带 `X-Rosui-Token`，路径 realpath 后必须在白名单 root 内；`WRITE_DISABLED` 仍是“写回未启用”的显式错误码。生产写回守卫在前端设置层：`allowProductionWrite` 是应用设置（默认 false），UI 据此决定是否发送 `allowWrite=true`；服务端不识别该设置，只强制 `allowWrite` 与 `dryRun` 双守卫。
- 原子写/备份沿用契约 §4.7：同目录临时文件 → `flush`/`fsync` → `os.replace` → 目录 `fsync`（可行时）；备份命名 `<basename>.bak-<UTCCompact>-<pid>-<uuid>`，冲突不覆盖；失败原文件不变；禁止跟随 symlink 写入。
- 现有 `data-testid` 全部保持；新增 e2e 只用新 testid，不复用/覆盖旧选择器。初始画布仍为 5 节点 / 1 连线，`e2e/workspace-shell.spec.ts` 断言不放宽。

### 1.2 产品边界

- **写回能力**：按 `ParamSourceRef` + realpath 白名单 + 备份/原子写执行，安全护栏不丢：`expectedValue` 校验、拒绝 alias/merge/multiline/复杂节点、token/loopback、失败原文件不变、备份命名与原子写沿用契约 §4.7。生产工作区写回一直开放（产品能力层面），仅受前端设置层 `allowProductionWrite` 默认安全值（决定是否发送 `allowWrite=true`）与服务端 `allowWrite`/`dryRun` 双守卫约束。
- **编辑器边界**：ROSUI **不内置通用代码编辑器**；S3 只做单键 YAML 的 diff 预览/逐项确认 + “在 VSCode 打开”入口（复用现有 `dryRun`/open 路由语义，git 插件由用户 VSCode 自行处理）。大批量代码编辑在用户 VSCode 里完成。
- **设置边界**：危险操作开关全在应用设置 UI sidecar（localStorage `rosui.m2.settings.v1`，不落盘到服务端文件，不进 GraphIR、不改 protocol 1 DTO）；默认安全侧，用户可在设置面板打开。

## 2. 分步实施计划（S1–S6，全量当期交付）

### S1 — YAML 写回核心库 ✅ 已完成

- **目标（已达成）**：在 `services/rosui-agent/param_write/**` 实现按 `ParamSourceRef` 定位的单键写回核心；只改目标 key，保留注释/缩进/其他内容；失败原文件字节不变。生产 ROS 工作区写回在产品能力上开放，写回目标按 `ParamSourceRef` + realpath 白名单 + 备份/原子写执行；**测试入口只允许 `tempfile.TemporaryDirectory()` 或临时副本，禁止写 `/home/ddyyxx/ROSWORK` 源文件**。
- **改动/新增文件**：新增 `services/rosui-agent/param_write/__init__.py`、`services/rosui-agent/param_write/yaml_rewrite.py`、`services/rosui-agent/tests/agent/test_yaml_rewrite.py`；只读复用 `param_index/yaml_index.py` 的 `ParamSourceRef`/`keyPath` 语义、`sidecar/atomic.py` 的 `atomic_write_bytes` + `backup_path_for` + `utc_compact`；不改 scanner/security/server。
- **接口形状（Python，伪签名）**：
  - `preview_yaml_key_rewrite(ref: ParamSourceRef, expectedValue: ParamJsonValue, newValue: ParamJsonValue, *, text: str | None = None) -> RewritePreview`，返回 `{ sourceId, keyPath, line, column, before: str, after: str, unifiedDiff: str, wouldWrite: bool, protocol: 2 }`；只读、不落盘。
  - `rewrite_yaml_key(ref: ParamSourceRef, expectedValue: ParamJsonValue, newValue: ParamJsonValue, *, targetRoot: str, backupDir: str) -> RewriteResult`，返回 `{ sourceId, backupPath: str | None, bytesWritten: int, rewrittenPath: str, protocol: 2 }`；内部按 `keyPath|line|column` 定位后调用 `atomic_write_bytes`。
  - 校验：`expectedValue` 必须与索引中的当前值完全相等（含类型与数组顺序）才允许写；否则返回不匹配错误，preview 与 rewrite 行为一致。
  - 拒绝：alias（`&`/`*`）、merge key（`<<`）、multiline 标量（`|`/`>`）、复杂节点（map/list/含注释缠绕的目标值）、目标行不是唯一标量键、size/alias 超过 `yaml_index.py` 既有上限 → 统一映射 `BAD_REQUEST`，不写任何字节。
- **协议版本**：核心库无 HTTP 面；其产出 DTO 归属 protocol 2（见附录 `docs/M6-phase2-protocol2.md`）。
- **测试（Python unittest，全在临时目录）**：happy path（嵌套 key/数组索引 `[n]`/转义点号）、`expectedValue` 不匹配拒绝、alias/merge/multiline/复杂节点拒绝、注释/缩进/其他 key 保持不变、失败时原文件 mtime+bytes 不变、备份名含 UTCCompact+pid+uuid 且冲突不覆盖、symlink 目标拒绝；真实写回一律 `tempfile.TemporaryDirectory()` 或临时副本，不触 ROSWORK。
- **门禁**：`python3 -m unittest discover -s services/rosui-agent/tests/agent -p 'test_*.py' -v`、`python3 -m py_compile` 全部新增/改动 py、`git diff --check`；不跑 e2e。
- **风险与回滚**：风险是文本级改写误伤注释或相邻 key。回滚：S1 全部为新增文件，删除即回滚；真实文件只在临时目录中生成，用户工作区零写入。

### S2 — 写回 API + protocol 2 附录 ✅ 已完成

- **目标**：把 S1 暴露为受双写守卫控制的 HTTP 路由；preview 可默认只读，write 中 `allowWrite` 可省略（缺省 `false`，更安全），仅显式 `allowWrite=true` 且 `dryRun=false` 才落盘；前端设置层用 `allowProductionWrite`（默认关）决定是否发送 `allowWrite=true`，服务端只强制 `allowWrite` 与 `dryRun` 双守卫。
- **改动/新增文件**：新增 `services/rosui-agent/api/param_write_routes.py`、`services/rosui-agent/tests/agent/test_param_write_routes.py`、`docs/M6-phase2-protocol2.md`；小改 `services/rosui-agent/server.py`（注册 `PARAM_WRITE_ROUTES` 到 dispatch）、`services/rosui-agent/security.py`（复用 `AgentError`/envelope/HTTP_STATUS，不改 ErrorCode 集合）；只读复用 `param_write/yaml_rewrite.py`、`sidecar/atomic.py`。
- **接口形状（M2 新路由，protocol 2；沿用 envelope）**：
  - `POST /api/param/write/preview`：请求 `{ sourceId, filePath, keyPath, expectedValue, newValue }`；响应 `data = RewritePreview & { protocol: 2 }`（同 S1，含 unifiedDiff），不落盘。错误：`BAD_REQUEST | NOT_FOUND | PATH_ESCAPE | WRITE_DISABLED`。
  - `POST /api/param/write`：请求 `{ sourceId, filePath, keyPath, expectedValue, newValue, dryRun: boolean, allowWrite?: boolean }`（`allowWrite` 可省略，缺省 `false`，不传即不写）；`sourceId` 必须由当前已索引 `ParamSourceRef` 解析到白名单 root 内的普通文件；响应 `data = RewriteResult & { protocol: 2 }`，`dryRun=true` 时 `wouldWrite=true` 且 `backupPath=null`、不落盘。错误：`BAD_REQUEST | NOT_FOUND | ROOT_NOT_ALLOWED | PATH_ESCAPE | WRITE_DISABLED`（服务端仅在 `dryRun=false && allowWrite!==true` 时返回 `WRITE_DISABLED`，复用而非新增码；“当前对话授权”仅为前端提示用户确认的推荐做法，非服务端强制）。
  - **双写守卫**：`dryRun` 默认 `true`（缺省即不写）；`allowWrite` 可省略，缺省 `false`（更安全，不写），仅显式 `true` 且 `dryRun=false` 才落盘；这是服务端唯一强制的写入守卫。前端设置层用 `allowProductionWrite`（默认关）决定是否发送 `allowWrite=true`，服务端不识别该设置。token/`X-Rosui-Token`、loopback、白名单 realpath 校验不变；不接任意 shell、不走 sudo。
  - **写回边界**：atomic 写仅通过同目录临时文件 + `os.replace` 保留目标文件原有 mode，**不执行 `fchown`、不改写 owner/group**；因此 M2 只承诺同 owner 文件写回，跨 owner 写入（含需要提升权限改 owner 的场景）不在 M2 承诺范围，避免越权。
- **protocol 2 附录**：新建 `docs/M6-phase2-protocol2.md`，声明 M2 新路由/事件/设置的版本归属；每个新响应的 `data` 带 `protocol: 2`；**不新增 ErrorCode**，复用 `WRITE_DISABLED`/`BAD_REQUEST` 等既有码（若实现中判断必须新增码，明确列出并标为待 lead 终审）。旧 `M1 / protocol 1` 完全不变：health 仍报 `protocol:1/mode:'m1'`，旧 envelope/ErrorCode/DTO 冻结。
- **测试（Python unittest + dispatch 级）**：经 `RosuiAgent.dispatch()` 的真实路由断言 token 缺失→`UNAUTHORIZED`、未知字段→`BAD_REQUEST`（含 preview 带 `dryRun`）、`dryRun=false && allowWrite!==true` → `WRITE_DISABLED`、`dryRun=true` 不生成备份、`allowWrite` 缺省被拒、alias/expectedValue 不匹配不落盘、原文件 bytes 不变；响应 `data.protocol===2`、M1 health 仍 `protocol:1`。`allowProductionWrite` 只在前端设置层覆盖（决定是否发送 `allowWrite=true`），服务端无生产路径专属测试。
- **门禁**：agent/project/root 三套 unittest、`python3 -m py_compile` 全部新增/改动 py、`timeout 5 python3 services/rosui-agent/server.py --help` exit 0 且描述仍为 read-only 起步、`git diff --check`；不跑 e2e。
- **风险与回滚**：风险是新路由误把生产路径当可写。回滚：从 dispatch 移除 `PARAM_WRITE_ROUTES` 并删新增路由/测试/附录文件；不改任何既有 M1 路由行为。

### S3 — 前端预览确认 / 设置面板 / VSCode 跳转 ✅ 已完成

- **目标**：在参数节点/Inspector 上提供“编辑 → diff 预览 → 逐项确认 → 失败提示”的闭环；用户未确认前只调 preview，不触发 write。**不内置通用代码编辑器**，只做单键 YAML 的 diff 预览/逐项确认 + “在 VSCode 打开”入口（复用现有 `dryRun`/open 路由语义，git 插件由用户 VSCode 自行处理）；提供应用设置面板配置危险操作开关。
- **改动/新增文件**：新增 `apps/web/src/paramWrite/{model.ts,diff.ts,confirmDialog.tsx,index.ts}`、`apps/web/src/settings/{SettingsPanel.tsx,settings.ts,index.ts}` 与对应 `*.test.ts`；小改 `apps/web/src/services/agentClient.ts`（`AgentClient` 增加 `previewParamWrite` / `writeParam` 两个方法与请求/响应 DTO，不改既有 DTO/ErrorCode）、`apps/web/src/paramNodes/{nodes.tsx,renderers.tsx}` 中挂写入口与“在 VSCode 打开”入口、`apps/web/src/workspace/store.ts`（仅转发写回结果/错误，不改快照结构）、新增 `e2e/m6-param-write.spec.ts` 与 `e2e/fixtures/param-write/**`（mock preview/write envelope）。不改 `packages/ir/**`、`playwright.config.ts`、`apps/web/src/ros/RosClient.ts`（runtime `set_param` 仍走既有 binding，与本步源文件写回分离）。
- **接口形状（TS DTO，伪签名；请求/响应 DTO 不改既有 M1 类型）**：
  - `previewParamWrite(req: { sourceId; filePath; keyPath; expectedValue; newValue }): Promise<ApiEnvelope<RewritePreview & { protocol: 2 }>>`
  - `writeParam(req: { sourceId; filePath; keyPath; expectedValue; newValue; dryRun: boolean; allowWrite?: boolean }): Promise<ApiEnvelope<RewriteResult & { protocol: 2 }>>`（`allowWrite` 可省略，缺省 `false`）
  - UI 先 preview 展示 before/after + unifiedDiff；逐项勾选确认后才以 `dryRun:false, allowWrite:true` 调用 write；错误按 `error.code` 显示（`WRITE_DISABLED` 明确提示“当前 root 未开放写回或前端设置未打开导致未发送 allowWrite”）。设置面板维护应用设置 UI sidecar（localStorage `rosui.m2.settings.v1`，不落盘到服务端文件，不进 GraphIR、不改 protocol 1 DTO）的 `allowProductionWrite`、`vscodeDryRun`、`watcherEnabled`/`watcherIntervalMs`、`executionDryRun`。
- **协议版本**：M2 新 DTO 归属 protocol 2（见附录）；前端只调用 S2 的 protocol 2 路由，M1 路由零改动。
- **测试（vitest + e2e）**：vitest 覆盖 diff 渲染、confirm 状态机、错误 envelope 映射、设置面板默认值与开关、旧 testid 不丢；e2e 用 mock agent 断言只 preview 不落盘、确认按钮才发 write、`WRITE_DISABLED` 提示可见、“在 VSCode 打开”复用 `dryRun` 语义。新增 testid 命名规范：统一 `param-write-` 前缀，如 `param-write-preview`、`param-write-diff-row`、`param-write-confirm-item`、`param-write-confirm-all`、`param-write-error`、`param-write-applied`；禁止复用/覆盖 `current-ir`、`node`、`number-control`、`param-browser` 等旧选择器。
- **门禁**：`corepack pnpm build`、`corepack pnpm check`、全量 vitest（17 files / 107 tests passed 基线，进入 M2 后应维持）、默认全量 e2e `node node_modules/@playwright/test/cli.js test --workers=1`（当前基线 67 tests → 65 passed + 2 skipped，新增用例另计且不降低既有断言）、隔离 perf e2e `ROSUI_PERF=1 node node_modules/@playwright/test/cli.js test e2e/perf.spec.ts --workers=1`、`git diff --check`；5180/9090 端口不变。
- **风险与回滚**：风险是把折叠/确认状态塞进 GraphIR 或污染初始 5 节点。回滚：删除 `apps/web/src/paramWrite/**`、`apps/web/src/settings/**` 与新增 e2e/fixture，恢复 `agentClient.ts`/`paramNodes`/`store.ts` 三处的小改；折叠状态始终只在 UI sidecar/组件 state。

### S4 — 文件 watcher / 变更回灌（轮询，定稿）✅ 已完成

- **目标**：参数 YAML 外部编辑后 UI 能刷新参数源与消费节点参数列表；同 YAML 串行化；外部改动提示 diff、不静默覆盖。
- **通道（用户已拍板：轮询）**：前端按设置 `watcherIntervalMs`（默认 1000ms，建议范围 300–5000ms）只读轮询 `POST /api/workspace/scan`；去抖 200–300ms、同 YAML 串行化、**不引入 SSE/WebSocket**，因此 S4 不开新事件通道、不需要新增事件路由。仅当 `watcherEnabled=true`（默认关）时启用。当前 watcher 无 origin token 回声抑制，不声称自写回不产生回声。
- **改动/新增文件**：主要改前端 `apps/web/src/workspace/store.ts`、新增 `apps/web/src/workspace/useParamWatcher.ts` 与 `apps/web/src/workspace/useParamWatcher.test.ts`；不新增 watcher 专属 e2e spec；**不动 `server.py`、不新增 `api/events_routes.py`**。
- **接口形状**：复用既有 `POST /api/workspace/scan`，轮询响应仍为既有 envelope（M1 路由零改动，不声明新协议字段）；外部改动先提示 diff/重载、不静默覆盖；同文件写回串行队列 + 去抖 200–300ms。当前 watcher 为只读轮询，不读取写入来源，无 origin token 回声抑制。
- **依赖**：S2（写回 API）、S3（UI 侧 diff/提示复用）。**门禁**：vitest（含 useParamWatcher 去抖/串行/visibility 暂停/abort 测试）+ 默认 e2e、`git diff --check`；不触真实文件、不开新协议通道。
- **风险与回滚**：轮询延迟与多请求。回滚：设 `watcherEnabled=false`（默认）即关闭，M1 只读链路不受影响。

### S5 — 真执行链（默认 dry-run）✅ 已完成

- **目标**：`colcon build`/`ros2 launch`/单节点/RViz-Gazebo 选择；默认 dry-run 只返回 argv/cwd/env 差异；真执行需当前对话用户授权（`executionDryRun` 设置默认 true，用户可在设置面板关闭）。
- **改动/新增文件**：`services/rosui-agent/build.py`、`process.py`、`visualizer.py`、`api/process_routes.py`、`tests/agent/test_process*.py`，前端 Toolbar Run 与 e2e/mock fixture；复用 `e2e/demo-stack.ts` 已验证的 detached process group + `/proc/<pid>/stat` starttime 回收模式（`captureDetachedGroup`/`killDetachedGroup` 的 starttime 校验思路，Python 侧等价实现）。
- **接口形状**：`POST /api/execution/plan`、`POST /api/execution/start`、`POST /api/execution/stop`、`GET /api/execution/processes`，请求含 `dryRun`（默认 true）、`allowExecute=true`（配合 UI 显式确认，不采用单次确认令牌）、固定 `templateId` + 枚举 args；响应 `data` 带 `protocol: 2`（见附录）；固定模板、拒绝 shell 元字符、无 sudo、默认 dry-run；实现不 source 用户脚本，执行环境由 agent 提供的模板 env 白名单注入；RViz 默认沿用 launch 内置、Gazebo 无 world 明确报错。**不新增 ErrorCode**，复用既有码；如判断必须新增 `CONFIRM_REQUIRED`/`DRY_RUN_REQUIRED`/`CMD_MISSING` 等码，明确列出并标为待 lead 终审。
- **协议版本**：M2 新执行路由归属 protocol 2（附录声明）；旧 M1 DTO/ErrorCode 不变。
- **门禁与风险**：真执行不进默认 e2e；默认门禁只用 mock agent/fixture；进程回收用 PGID + starttime 防 PID 复用误杀。回滚：不注册执行路由，或保持 `dryRun=true` 全局默认。

### S6 — ROSWORK 只读 smoke（自由跑，禁写原仓库）✅ 已完成

- **目标**：用户已授权“随便测，别动我原仓库就好”——允许在本机自由跑只读扫描/核对（不需要每次单独授权），但**禁止写 `/home/ddyyxx/ROSWORK` 任何源文件、build/install/log 产物**；build/install/log 基址与 ROS 日志放临时目录。
- **改动/新增文件**：新增只读 smoke 脚本与报告（如 `scripts/roswork-smoke.*`、`docs/reviews/M6-phase2-m2-roswork-smoke.md`）；日志/报告放临时目录或仓库内 `docs/reviews/`；不进默认门禁。
- **协议版本**：不新增（复用 S1–S3 的 protocol 2 路由，M1 路由零改动）。**门禁**：归档命令、退出码、残留进程与端口检查；不进默认 e2e。
- **范围约束**：远端只走 PR，不直推 main、不 force-push。
- **风险与回滚**：误写 ROSWORK 或残留进程。回滚：脚本硬编码只读模式，任何写回/编译/launch 都需另一次显式授权。

## 3. 任务拆解与写域（小补丁、写域互不重叠，便于 VSCode 审）

| 任务 | 写域文件/目录 | 依赖 | 验收标准 | 并行/串行 |
|---|---|---|---|---|
| T1（S1 核心库） | `services/rosui-agent/param_write/**`、`services/rosui-agent/tests/agent/test_yaml_rewrite.py` | 无 | 仅临时目录写；S1 测试全绿；原文件失败不变 | 可与 T2 并行 |
| T2（S2 路由 + 附录） | `services/rosui-agent/api/param_write_routes.py`、`services/rosui-agent/tests/agent/test_param_write_routes.py`、`docs/M6-phase2-protocol2.md`；小改 `server.py`/`security.py` 仅注册与复用 | T1（接口定型） | dispatch 级 token/双写守卫/WRITE_DISABLED/protocol:2 测试全绿；既有路由零回归 | 与 T1 契约对齐后并行实现 |
| T3（S3 前端） | `apps/web/src/paramWrite/**`、`apps/web/src/settings/**`、`apps/web/src/services/agentClient.ts`、`apps/web/src/paramNodes/**`、`apps/web/src/workspace/store.ts`、`e2e/m6-param-write.spec.ts`、`e2e/fixtures/param-write/**` | T2（接口 freeze） | build/check/vitest/e2e 全绿；旧 testid 不变；初始 5 节点不变；设置面板默认值安全 | 与 T2 并行（按 freeze 的 DTO） |
| T4（S4 轮询 watcher） | `apps/web/src/workspace/useParamWatcher.ts`、`apps/web/src/workspace/useParamWatcher.test.ts`（仅前端） | T2、T3 | 去抖/串行/visibility 暂停/abort 测试；`watcherEnabled=false` 默认关闭 | 与 T3 后段并行 |
| T5（S5 执行链） | `services/rosui-agent/{build.py,process.py,visualizer.py,api/process_routes.py,tests/agent/test_process*.py}`、前端 Toolbar/Run、`e2e/m6-run.spec.ts` | T3（确认 UI） | dry-run 默认、真执行需当前对话授权、PGID+starttime 回收测试 | 与 T4 并行，写域不重叠 |
| T6（S6 只读 smoke） | `scripts/roswork-smoke.*`、`docs/reviews/M6-phase2-m2-roswork-smoke.md` | T5 | 只读核对；命令/退出码/残留检查归档；零写入 ROSWORK | 可并行，写域独立 |

- 分支：M2 从 **`main@edc1c32`（`edc1c32eb21e9876623f4173b839ea7c5c36f45b`）** 切出 `feat/m6-phase2-m2-full`。全部任务已完成，合成**单个 M2 PR #9** 已创建并推送 review 修复（初始 head `d9bbe7b`；最终 head 以 PR `headRefOid` 为准），交用户审，不 merge。
- 写域冲突规避：`server.py`/`security.py` 仅 T2 触碰；`agentClient.ts`/`store.ts` 仅 T3 触碰；`useParamWatcher.ts` 及其测试仅 T4；`packages/ir/**`、`playwright.config.ts`、`package.json`、`AGENTS.md` 无人可写，需变更先报 lead。
- 协作方式：本轮大批量实现尽量切成小补丁、写域互不重叠，便于用户在 VSCode 里审（编辑器边界见 §1.2）。

## 4. 门禁结果（`m2-gate8`，S1–S6 全量完成 + review 修复收尾，12 项串行 exit 0，2026-12-03 14:01 CST，HEAD 全程钉住 `4b13df3`）

> 历史基线：`m2-gate6`（2026-12-03 12:59 CST，12 项串行 exit 0）数字（build 1.11s、vitest 27 files / 154 tests、Python agent 65 / project 23 / root 88、py_compile 13 个 py、e2e 2.1m、perf full 687.6ms / placeholder 277.1ms）、`m2-gate4`（2026-12-03 12:25 CST，12 项串行 exit 0）数字（build 1.09s、vitest 27 files / 150 tests、Python agent 65 / project 23 / root 88、py_compile 6 个本次改动 py、e2e 2.2m、perf full 667.9ms / placeholder 270.7ms）与 `m2-gate3`（2026-12-03 10:21 CST，12 项串行 exit 0）数字（build 1.13s、vitest 27 files / 147 tests、Python agent 59 / project 23 / root 82、e2e 2.1m、perf full 671.9ms / placeholder 280.3ms）均仅作历史留存，不作当前权威。

1. `corepack pnpm build` exit 0（Vite 229 modules，1.11s）。
2. `corepack pnpm check`（tsc 双包 + IR vitest）exit 0（IR 5/5）。
3. 全量 vitest：`corepack pnpm -w exec vitest --run apps/web/src packages/ir` exit 0，**27 files / 156 tests passed**。
4. Python unittest：agent **67 passed（OK skipped=1，ROS smoke opt-in）** / project **23 passed** / root discover **90 passed（OK skipped=1）**，exit 0（root 为 `tests` 目录总数，包含 agent 与 project 子树，三者不相加）。
5. `python3 -m py_compile` 本次改动 **4 个 py 通过**（pyc 输出 /tmp）；`timeout 5 python3 services/rosui-agent/server.py --help` exit 0，描述仍为只读 agent 起步，不绑定端口。
6. 默认全量 e2e：`node node_modules/@playwright/test/cli.js test --workers=1` exit 0，**73 tests → 71 passed + 2 skipped + 0 failed（132s / 2.2m）**；新增用例只追加、既有断言不降低，`workers: 1` 与 5180/9090 不变。M2 三个 spec：`m6-param-open` 2/2、`m6-param-write` 3/3、`m6-run` 3/3。
7. 隔离 perf e2e：`ROSUI_PERF=1 node node_modules/@playwright/test/cli.js test e2e/perf.spec.ts --workers=1` exit 0，**2 passed**；full firstFrame **685ms** / placeholder **278.4ms**，dragAvg **0.015/0.0125**，200 节点 / 149 连线；`placeholder < 0.85 × full` 与拖动成本 `≤ full × 1.2` 不回归。
8. `git diff --check` exit 0。
9. 端口/进程终态：5180/9090/8787 无监听，无真实 rosbridge/rosui_demo/vite/rosui-agent 残留；真执行与 ROSWORK smoke 不进默认门禁，单独报告授权/命令/退出码/残留。ROSWORK 只读 smoke `timeout 300 python3 scripts/roswork-smoke.py --root /home/ddyyxx/ROSWORK` exit 0：packages 68、launchFiles 26、parameterFiles 269、paramSources 9159、diagnostics 0、indexedFiles 363、scanSeconds 0.495，前后 19 个样本 mtime/size 不变、未写任何源文件。完整门禁表见 [`docs/reviews/M6-phase2-m2-acceptance.md`](reviews/M6-phase2-m2-acceptance.md)。

## 5. 已拍板口径（原 6 个开放问题的最终结论）

| # | 原开放问题 | 最终拍板结论 | 影响面 |
|---|---|---|---|
| 1 | 生产 ROS 工作区写回何时开放？ | **一直开放（产品能力上，非 S-later opt-in）**；前端设置层 `allowProductionWrite`（默认 false）决定是否发送 `allowWrite=true`，服务端只强制 `allowWrite`/`dryRun` 双守卫，写回按 `ParamSourceRef` + realpath 白名单 + 备份/原子写；安全护栏不丢；测试仍只用 `tempfile.TemporaryDirectory()` 或临时副本，ROSWORK smoke 只读 | S1/S2 白名单与测试隔离；用户原仓库零写入 |
| 2 | 是否开 protocol 2？ | **开**；新建 `docs/M6-phase2-protocol2.md` 声明 M2 新路由/事件/设置版本归属，新响应 `data` 带 `protocol: 2`；**不新增 ErrorCode**（复用 `WRITE_DISABLED`/`BAD_REQUEST` 等；如必须新增则列出并标待 lead 终审）；旧 `M1 / protocol 1` 完全不变 | health 仍 `protocol:1/mode:'m1'`；M1 envelope/ErrorCode/DTO 冻结 |
| 3 | watcher 通道选型？ | **轮询**（用户接受推荐）：前端按设置间隔只读轮询 `POST /api/workspace/scan`，去抖 200–300ms、同 YAML 串行、外部改动提示 diff；**不引入 SSE/WebSocket**，S4 不开新事件通道；当前无 origin token 回声抑制 | S4 仅前端改动，零协议通道增量 |
| 4 | 真执行授权方式？ | 全部危险操作进应用设置 UI sidecar（localStorage `rosui.m2.settings.v1`，不落盘到服务端文件，不进 GraphIR、不改 protocol 1 DTO）：`allowProductionWrite`、`vscodeDryRun`、`watcherEnabled`+`watcherIntervalMs`（默认 1000ms，建议 300–5000ms）、`executionDryRun`；默认安全侧（生产写回关、watcher 关、VSCode/执行 dry-run）；前端开关打开后才生效（生产写回据此发送 `allowWrite=true`），真执行/生产写回仍需当前对话明确授权（**推荐**非硬阻塞） | S3 设置面板、S5 接口、安全边界 |
| 5 | ROSWORK smoke 时点与归档？ | **随便测，别动我原仓库**：S6 只读 smoke，允许自由跑只读扫描/核对（不需每次单独授权）；禁止写 ROSWORK 任何源文件/build/install/log 产物；日志/报告放临时目录或 `docs/reviews/`；远端只走 PR，不直推 main、不 force-push | S6 时点与证据口径，默认门禁不受影响 |
| 6 | M2 分支/PR 策略？ | PR #8 已合并；M2 从合并后 `main` 切 `feat/m6-phase2-m2-full`；**全量 S1–S6 合成单个 M2 PR** 交用户审，lead 不自行 merge；未经当前对话授权不 push | 单一 PR、review 范围、写域落地 |

> 本文为定稿实施口径；6 个开放问题已全部拍板，S1–S6 已完成并通过 `m2-gate8`。M2 PR #9 已创建并推送 review 修复（初始 head `d9bbe7b`；最终 head 以 PR `headRefOid` 为准），交用户审，不 merge。不得把真执行或 ROSWORK 写入混入默认门禁。
