# M6 Phase 2 — M2 / protocol 2 正式附录

> 状态：**正式附录（冻结）**。本文件是 `docs/M6-phase2-contract.md`（`M1 / protocol 1`）的增补附录，只声明 M2 新增能力的版本归属；除本附录明确列出的内容外，`M1 / protocol 1` 的一切字段与语义完全不变。
> 契约基线：`main@edc1c32`（`edc1c32eb21e9876623f4173b839ea7c5c36f45b`）+ 分支 `feat/m6-phase2-m2-full`。
> 版本约定：字段增删或语义变更必须开新版本并由 lead 批准；本附录不得被解读为对 protocol 1 的修订。

## 1. 版本归属与冻结边界

### 1.1 protocol 2 的归属范围

- **仅以下对象归属 `M2 / protocol 2`**：§3 的 6 条新路由、§4 的 UI 设置 sidecar、§5 的 watcher 轮询口径、§6 的前端导出约定。
- **每个新路由的成功响应 `data` 必含 `protocol: 2`**（字面量数字 2，不是字符串）；失败响应仍为既有 `{ ok: false, error }`，不携带 `data.protocol`。
- 所有响应（含 M2 新路由）沿用 M1 冻结的 `{ ok, data?, error? }` envelope：`ok:true` 带 `data` 无 `error`，`ok:false` 带 `error` 无 `data`。

### 1.2 完全不变的 M1 / protocol 1

- `GET /api/health` 仍返回 `{ protocol: 1, mode: 'm1', version, allowedRoots, dryRunOnly: true }`；不得改成 `2` 或新增 mode。
- `ErrorCode` 集合冻结为：`UNAUTHORIZED | ROOT_NOT_ALLOWED | PATH_ESCAPE | NOT_FOUND | SCAN_FAILED | VSCODE_NOT_FOUND | PROJECT_INVALID | WRITE_DISABLED | BAD_REQUEST`。**M2 不新增 ErrorCode**；`WRITE_DISABLED` 继续表示“写回/执行未启用”的显式拒绝。
- `GraphIR v1`（`packages/ir/src/index.ts` 的 `GraphIR` 与 `parseGraph().strict()`）不变；workspace/package/launch/param source/diagnostics/UI session 与 M2 设置均不进 GraphIR。
- agent 仍只绑 `127.0.0.1:8787`；所有 `/api/*`（含新路由）仍带 `X-Rosui-Token`；root 与全部 path 仍须 realpath 后在白名单 root 内；备份命名与原子写仍沿用 `docs/M6-phase2-contract.md` §4.7。
- 既有 M1 路由与 DTO 零改动；transport 本地失败仍映射 `BAD_REQUEST`，不新增 `TIMEOUT`/`UNAVAILABLE`。

### 1.3 服务端注册与 handler 契约

- 路由表常量：`PARAM_WRITE_ROUTES`（§3.1–3.2）、`EXECUTION_ROUTES`（§3.3–3.6）。
- handler：`handle_param_write_request(...)` 与 `handle_execution_request(method, path, body, *, options)`；两者均返回 envelope dict（`{ ok, data?, error? }`），不返回裸 JSON，不另造错误形状。
- `options` 承载 server 侧上下文（白名单 root、token 校验后的 session 等），不改变 envelope 与 ErrorCode。

## 2. 通用请求约定

- `Content-Type: application/json`；未知字段、类型错误、缺必填一律 `BAD_REQUEST`。
- 绝对路径字段（`filePath`、`workspaceRoot` 等）必须 realpath 后落在白名单 root 内，禁止 `..` 与未解析 symlink；`sourceId` 必须与 `ParamSourceRef` 一致性校验通过。
- 行号/列号 1-based；`sourceId = sha256(relativePath + "\0" + keyPath).hexdigest()[:16]`；`keyPath` 点分路径、数组索引用 `[n]`（沿用 M1 §2）。
- HTTP 状态沿用 M1 §3：`WRITE_DISABLED / ROOT_NOT_ALLOWED / PATH_ESCAPE = 403`、`BAD_REQUEST = 400`、`NOT_FOUND = 404`、`UNAUTHORIZED = 401`。

## 3. M2 新路由（6 条）

### 3.1 POST /api/param/write/preview — 单键写回预览（只读）

- 请求 body：`{ sourceId, filePath, keyPath, expectedValue, newValue }`
- 成功 `data`：`{ protocol: 2, sourceId, keyPath, line, column, before, after, unifiedDiff, wouldWrite: true }`
- 语义：只读预览，不落盘、不建备份；展示 `before`/`after` 与 `unifiedDiff`；`wouldWrite` 恒为 `true`（表示“若落盘会写”）。
- 守卫：`filePath` realpath 必须在白名单 root 内；`expectedValue` 必须与当前值**类型 + 值严格相等**；`sourceId` 作为一致性校验。
- 错误：`BAD_REQUEST | NOT_FOUND | PATH_ESCAPE | WRITE_DISABLED`（均为既有码）。

### 3.2 POST /api/param/write — 单键写回（双守卫）

- 请求 body：`{ sourceId, filePath, keyPath, expectedValue, newValue, dryRun?, allowWrite? }`；`allowWrite` **可省略**，缺省 `false`（更安全：不传即不写），并非必填字段。
- 成功 `data`：`{ protocol: 2, sourceId, rewrittenPath, backupPath, bytesWritten, wouldWrite }`
- 语义与守卫：
  - `dryRun` 缺省 `true`；`dryRun === true` 只预览、不落盘（`bytesWritten: 0`、`backupPath: null`、`wouldWrite: true`）。
  - `dryRun === false && allowWrite !== true` → `error.code = WRITE_DISABLED`（复用既有码，不新增）；省略 `allowWrite` 时按 `false` 处理，同样返回 `WRITE_DISABLED`。
  - `allowWrite === true` 且 `dryRun === false` 才落盘；落盘沿用 §4.7 备份命名与原子写，失败时原文件字节不变。
  - `filePath` realpath 必须在白名单 root 内；`expectedValue` 类型 + 值严格相等；`sourceId` 一致性校验。
 - **owner 限制**：atomic 写只保留目标文件原有 mode，不执行 `fchown`、不改写 owner/group；M2 仅支持同 owner 文件写回，跨 owner 写入不在承诺范围，避免越权。
- 错误：`BAD_REQUEST | NOT_FOUND | ROOT_NOT_ALLOWED | PATH_ESCAPE | WRITE_DISABLED`。

### 3.3 POST /api/execution/plan — 执行计划（只读）

- 请求 body：`{ workspaceRoot, templateId, packageName?, launchFile?, nodeName?, visualizer? }`
- 成功 `data`：`{ protocol: 2, templateId, argv, cwd, env, dryRun: true, warnings }`
- 语义：只计算 `argv`/`cwd`/`env` 与 `warnings`，不启动进程；`templateId` 为固定模板枚举，不接任意 shell 字符串、不用 sudo。

### 3.4 POST /api/execution/start — 执行启动（默认 dry-run）

- 请求 body：同 §3.3 的 plan body 再加 `{ dryRun, allowExecute }`。
- `dryRun === true`：只返回计划（与 §3.3 同形，`protocol: 2`、`dryRun: true`），不启动进程。
- `dryRun === false && allowExecute !== true` → `error.code = WRITE_DISABLED`（复用既有码，不新增）。
- 真执行成功 `data`：`{ protocol: 2, processId, templateId, argv, cwd, dryRun: false, startedAt, pid }`；`startedAt` 为 ISO 8601 UTC。
- 错误：既有 `ErrorCode` 集合内取值，不新增码。

### 3.5 POST /api/execution/stop — 停止进程

- 请求 body：`{ processId }`
- 成功 `data`：`{ protocol: 2, processId, stopped, exitCode }`
- 语义：按 `processId` 停止由 §3.4 启动的进程；回收按 PGID + starttime 校验，防 PID 复用误杀。

### 3.6 GET /api/execution/processes — 进程列表

- 请求：无 body。
- 成功 `data`：`{ protocol: 2, processes: [ { processId, templateId, argv, cwd, pid, startedAt, running, exitCode } ] }`

## 4. 设置：UI localStorage sidecar

- 载体：前端 **UI localStorage sidecar**，key `rosui.m2.settings.v1`；只存在于浏览器本地，不落盘到服务端文件、不上送 server。
- 类型：`M2Settings { allowProductionWrite: boolean; vscodeDryRun: boolean; watcherEnabled: boolean; watcherIntervalMs: number; executionDryRun: boolean }`
- 默认值（`DEFAULT_M2_SETTINGS`）：`allowProductionWrite: false`、`vscodeDryRun: true`、`watcherEnabled: false`、`watcherIntervalMs: 1000`、`executionDryRun: true`（安全侧：生产写回关、watcher 关、VSCode/执行 dry-run）。
- 边界：**不进 GraphIR、不改 protocol 1 DTO**；不修改 M1 §4 的 `.rosui` 落盘契约；`allowProductionWrite` 仅为前端应用设置（默认 false），UI 据此决定是否向服务端发送 `allowWrite=true`；服务端不识别该设置，只强制 `allowWrite` 与 `dryRun` 双守卫。真执行/生产写回在协议侧由 `allowExecute` / `allowWrite` 显式守卫（推荐仍需当前对话授权）。

## 5. watcher：轮询，不新增事件通道

- 前端按 `watcherIntervalMs` 轮询**现有** `POST /api/workspace/scan`；仅 `watcherEnabled === true` 时启用（默认 false）。
- 去抖 200–300ms；按 `snapshot.paramSources` 签名比较判断是否变化；同 YAML 串行化；外部改动先提示 diff、不静默覆盖。
- 当前 watcher 为只读轮询：复用 `POST /api/workspace/scan` 拉取快照，只比较 `paramSources` 变化并刷新 UI，不读取写入来源，也没有 origin token 回声抑制机制；自写回后若快照变化会按普通外部变更处理，**不声称已实现自写回抑制回声**。若后续需要该能力，须另立方案并在协议中声明新字段。
- **不引入 SSE / WebSocket**，不新增事件路由；轮询响应仍是 M1 envelope，不声明新协议字段。

## 6. 前端文件与导出约定

| 文件 | 导出 |
|---|---|
| `apps/web/src/services/m2Client.ts` | `createM2Client(transport: AgentTransport): M2Client`；方法 `previewParamWrite` / `writeParam` / `planExecution` / `startExecution` / `stopExecution` / `listProcesses`；DTO 一律用 `ApiEnvelope<T>` |
| `apps/web/src/settings/index.ts` | `M2Settings`、`DEFAULT_M2_SETTINGS`、`loadM2Settings`、`saveM2Settings`、`SettingsPanel` |
| `apps/web/src/paramWrite/index.ts` | `ParamWriteDialog`，props `{ open, source, settings, client, onClose, onApplied }` |
| `apps/web/src/execution/index.ts` | `RunPanel`，props `{ root, settings, client }` |
| `apps/web/src/workspace/useParamWatcher.ts` | `useParamWatcher({ enabled, intervalMs, root, workspaceId, client, onSnapshot })` |

- `testid` 新增前缀只允许 `settings-`、`param-write-`、`run-`；**禁止复用/覆盖既有 testid**（沿用 M1 §7 清单与初始 5 节点 / 1 连线断言）。

## 7. 测试隔离边界

- 真实写回测试一律在 `tempfile.TemporaryDirectory()` 或临时副本中执行；**禁止写 `/home/ddyyxx/ROSWORK` 任何源文件 / build / install / log**；ROSWORK smoke 只读。
- 默认门禁只用 mock agent / fixture 验证新路由 envelope、守卫与 `protocol: 2`，不触真实文件；既有 M1 测试基线、旧 testid、初始画布断言不降低。
- 本轮 `m2-gate8`（2026-12-03 14:01 CST，12 项串行 exit 0，HEAD 全程钉住 `4b13df3`）已跑默认全量 e2e 73 tests → 71 passed + 2 skipped + 0 failed（132s / 2.2m）与隔离 perf 2 passed（full 685ms / placeholder 278.4ms，dragAvg 0.015/0.0125）；`git diff --check` exit 0。`m2-gate6`（2026-12-03 12:59 CST）、`m2-gate4`（2026-12-03 12:25 CST）与 `m2-gate3`（2026-12-03 10:21 CST）为历史基线。测试隔离边界不变：真实写回只用 tempfile/临时副本，ROSWORK 只读，默认门禁不触真实文件。

## 8. 非范围与变更控制

- 本附录**不授权**修改 M1/protocol 1 的任何字段、错误码或行为；不新增 ErrorCode；不引入 SSE/WebSocket；不把 agent token 写入前端仓库/bundle。
- 任何新字段、新路由或语义变更都必须先开新版本附录并由 lead 批准；不得在本附录上“就地修订”。
