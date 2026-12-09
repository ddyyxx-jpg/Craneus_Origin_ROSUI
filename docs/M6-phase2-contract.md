# M6 Phase 2-M1 契约冻结（workspace-agent）

> 状态：冻结 M1 契约。本文只定义跨子代理边界、HTTP/DTO/`.rosui` scaffold/前端客户端接口与门禁。**M1 协议不变**。
> 契约基线：`feat/m6-phase2-workspace-agent` 初版 @ `865b1cf`；**PR #8 已合并**（普通 merge，state=`MERGED`，mergedAt=`2026-12-03T01:25:09Z`，mergeCommit=`edc1c32eb21e9876623f4173b839ea7c5c36f45b`；远端 main=head=`edc1c32`）；两轮 review 全部 P2 已复核/修复，`p2-gate-final5` 组合 `GATE_PASS` 保留为历史。**PR #9 已合并 8b12147**（mergeCommit `8b121479f066c0242b145b4766eb5c3052e9f162`，base `main`）。契约版本 `M1 / protocol 1`，字段增删或语义变更须开新版本并由 lead 批准。M2 / protocol 2 附录见 [`docs/M6-phase2-protocol2.md`](M6-phase2-protocol2.md)，M2 验收见 [`docs/reviews/M6-phase2-m2-acceptance.md`](reviews/M6-phase2-m2-acceptance.md)；Phase 3 / protocol 3 附录见 [`docs/M6-phase3-protocol3.md`](M6-phase3-protocol3.md)，实施计划见 [`docs/M6-phase3-plan.md`](M6-phase3-plan.md)，验收见 [`docs/reviews/M6-phase3-acceptance.md`](reviews/M6-phase3-acceptance.md)；本冻结条款不因 M2 或 Phase 3 改变。

## 1. 范围与非范围

**M1 范围**
1. 通用 workspace root 选择：任意存在目录，不依赖 `nav2027_ws` 名称或固定层级。
2. 只读扫描：`package.xml`、launch、参数 YAML → `WorkspaceSnapshot` / `Diagnostic`；不修改被扫描工作区。
3. `.rosui` 工程 / sidecar scaffold：只建目录骨架与最小元数据，不复制源码、不导入 2027 仓库。
4. 参数源索引：`ParamSourceRef` 定位 YAML key 的绝对路径、1-based 行/列、keyPath；前端展示参数源列表。
5. VSCode 打开：`code -g <abs>:<line>:<column>`；默认 `dryRun=true`，只返回 argv。
6. agent 仅绑定 `127.0.0.1:8787`；所有 `/api/*` 带 `X-Rosui-Token`；root 与所有 path 必须 realpath 后在白名单 root 内。

**非范围**：不做 Tauri/Electron；不做真 `colcon build` / `ros2 launch` / 单节点启动 / RViz / Gazebo / 进程管理；不写 ROSWORK；不做节点内 YAML 写回（`WRITE_DISABLED`，M2）；不做 runtime `set_param`；不做文件 watcher / SSE / WebSocket；不做 Monaco/CodeMirror。

**“只读”精确含义**：对已存在文件 M1 全部只读（不得 `open(w)`/`unlink`/`rename` 用户文件）。唯一允许写入：`~/.config/rosui/workspaces.json`、默认 `~/ROSProjects/<name>.rosui/` scaffold、测试临时目录。`code -g` 默认 dry-run；`dryRun=false` 仅显式 opt-in 启动编辑器，不改源文件。

## 2. 全局约定与 DTO

- 所有 DTO 为 JSON 可序列化对象；未声明字段禁止出现。
- 绝对路径字段（`root`/`path`/`filePath`/`workspaceRoot`/`sidecarPath`/`configPath`）必须 `realpath(8)` 后的绝对路径，`/` 分隔，无 `..` 与未解析 symlink；不存在文件对已存在父目录 realpath 后拼接文件名。
- `relativePath` 相对 root，POSIX 风格，不以 `/` 开头，不含 `.`/`..` 段。
- 行号、列号全部从 `1` 开始，禁止 `0` 或负数。时间 ISO 8601 UTC（`2026-11-29T05:30:16Z`）。
- `workspaceId = sha256(rootRealPath).hexdigest()[:16]`；`sourceId = sha256(relativePath + "\0" + keyPath).hexdigest()[:16]`；跨重启稳定。
- `keyPath` 点分路径，数组索引用 `[n]`；键名中的 `.`/`[`/`]`/`\` 反斜杠转义，如 `controller_server.ros__parameters.follow_path`。
- `group` 为 ROS 命名空间 / YAML 顶层组，无分组用 `null` 不用空串。`editableInVscode=true` 仅表示可用文本编辑器打开，不承诺写回。
- `WorkspaceSnapshot.launchFiles`/`parameterFiles` 为全工作区去重规范列表；`PackageInfo` 内数组按 `id` 判等。
- `Diagnostic.file` 非 null 时必须是 realpath 绝对路径；`line`/`column` 非 null 时必须 `>= 1`。

```ts
export type ErrorCode = 'UNAUTHORIZED' | 'ROOT_NOT_ALLOWED' | 'PATH_ESCAPE'
  | 'NOT_FOUND' | 'SCAN_FAILED' | 'VSCODE_NOT_FOUND' | 'PROJECT_INVALID'
  | 'WRITE_DISABLED' | 'BAD_REQUEST';
export interface ApiError { code: ErrorCode; message: string; detail?: unknown; }
export type ApiEnvelope<T> = { ok: true; data: T; error?: undefined }
  | { ok: false; data?: undefined; error: ApiError };
export type ParamSourceValueType = 'double' | 'integer' | 'boolean' | 'string'
  | 'string_array' | 'double_array' | 'nested' | 'unknown';
export type ParamJsonValue = null | boolean | number | string
  | ParamJsonValue[] | { [key: string]: ParamJsonValue };
export interface RecentWorkspace {
  workspaceId: string; root: string; label: string; lastOpenedAt: string;
}
export interface WorkspaceSnapshot {
  workspaceId: string; root: string;
  packages: PackageInfo[]; launchFiles: LaunchInfo[]; parameterFiles: ParamFileInfo[];
  paramSources: ParamSourceRef[]; diagnostics: Diagnostic[]; scannedAt: string;
}
export interface PackageInfo {
  name: string; path: string; relativePath: string;
  buildType: string | null; version: string | null; ignored: boolean; // COLCON_IGNORE
  launchFiles: LaunchInfo[]; parameterFiles: ParamFileInfo[]; diagnostics: Diagnostic[];
}
export interface LaunchInfo {
  id: string; path: string; relativePath: string; packageName: string | null;
  kind: 'python' | 'xml' | 'yaml' | 'unknown'; size: number; modifiedAt: string;
  enabled: boolean; // 文件级：全注释/禁用文件为 false
}
export interface ParamFileInfo {
  id: string; path: string; relativePath: string; packageName: string | null;
  size: number; modifiedAt: string; parseStatus: 'ok' | 'partial' | 'failed';
  paramCount: number; sourceIds: string[];
}
export interface ParamSourceRef {
  sourceId: string; filePath: string; relativePath: string;
  line: number;      // 1-based，指向参数 key token
  column: number;    // 1-based，指向参数 key token
  keyPath: string; group: string | null; name: string;
  valueType: ParamSourceValueType; value: ParamJsonValue;
  editableInVscode: boolean;
}
export interface Diagnostic {
  id: string; rule: string; severity: 'error' | 'warning' | 'info';
  message: string; file: string | null; line: number | null;
  column: number | null; hint: string | null;
}
export interface WorkspaceOpenResult {
  workspaceId: string; root: string; snapshot: WorkspaceSnapshot;
  recent: RecentWorkspace[]; sidecarPath: string;
}
export interface ScanResult {
  workspaceId: string; root: string; snapshot: WorkspaceSnapshot;
  durationMs: number; indexedFiles: number;
}
```

## 3. HTTP API

- Base `http://127.0.0.1:8787`，仅 loopback，禁止 `0.0.0.0`；所有 `/api/*` 必须带 `X-Rosui-Token`（缺失/错误 → `UNAUTHORIZED`），health 也要求 token。
- 只允许 `Content-Type: application/json`；响应 `application/json; charset=utf-8`。统一 envelope `{ ok, data?, error? }`：成功带 `data` 无 `error`，失败带 `error` 无 `data`。非 JSON / 未知字段 / 类型错误 / 缺必填 → `BAD_REQUEST`。
- HTTP 状态：`BAD_REQUEST/PROJECT_INVALID=400`、`UNAUTHORIZED=401`、`ROOT_NOT_ALLOWED/PATH_ESCAPE/WRITE_DISABLED=403`、`NOT_FOUND=404`、`VSCODE_NOT_FOUND=409`、`SCAN_FAILED=500`。
- **transport 本地错误映射（M1 协议不变）**：`HttpAgentTransport` 的 timeout / network / JSON parse 等本地失败继续返回本契约已有的 `BAD_REQUEST` envelope；不新增 `TIMEOUT`/`UNAVAILABLE` ErrorCode，不改 M1/protocol 1 的 ErrorCode 集合，服务端响应仍按本节 envelope/ErrorCode。**理由**：避免为 transport 本地故障破坏冻结协议。

**`GET /api/health`** — 无 body。data：`{ protocol: 1; mode: 'm1'; version: string; allowedRoots: string[]; dryRunOnly: true }`；`allowedRoots` 每项为 realpath 绝对路径。

**`POST /api/workspace/open`** — 请求 `{ root: string }`；root 存在、是目录、realpath 后在白名单内，拒绝 symlink 逃逸。data：`WorkspaceOpenResult`。副作用仅更新 `~/.config/rosui/workspaces.json` 的最近列表。错误：`BAD_REQUEST/ROOT_NOT_ALLOWED/PATH_ESCAPE/NOT_FOUND/SCAN_FAILED`。

**`POST /api/workspace/scan`** — 请求 `{ workspaceId?: string; root?: string }`，至少一个。都给时 `workspaceId` 必须等于 `sha256(realpath(root)).hexdigest()[:16]`，否则 `BAD_REQUEST`；只给 id 时必须来自最近列表/已打开 session，否则 `NOT_FOUND`。data：`ScanResult`。错误：`BAD_REQUEST/NOT_FOUND/ROOT_NOT_ALLOWED/PATH_ESCAPE/SCAN_FAILED`。

**`GET /api/workspace/recent`** — 无 body。data：`{ workspaces: RecentWorkspace[]; configPath: string }`；按 `lastOpenedAt` 倒序，最多 20 条；`configPath` 为 `~/.config/rosui/workspaces.json` 的 realpath 形式。文件不存在返回空数组，不报错。

**`POST /api/vscode/open`** — 请求 `{ path: string; line: number; column?: number; dryRun?: boolean }`，`column` 默认 `1`，`dryRun` 默认 `true`。path realpath 后须为已允许 root 下的文件；`line/column >= 1`。可执行文件顺序 `code` → `code-insiders` → `codium`，用 `shutil.which` 或等价查找，argv 形态禁止 shell 字符串拼接。data：`{ path: string; line: number; column: number; dryRun: boolean; command: string[]; displayCommand: string; opened: boolean }`；`dryRun=true` 时 `opened=false` 且不启动进程。错误：`BAD_REQUEST/ROOT_NOT_ALLOWED/PATH_ESCAPE/NOT_FOUND/VSCODE_NOT_FOUND`。

**project / sidecar 边界**：M1 不冻结 `/api/project/*` 路由，由 WS-C 定义；但 `.rosui` 落盘字段由本文冻结，WS-C 不得另造兼容字段；其错误响应必须用本文 envelope 与 `ErrorCode`，不得返回裸 JSON。

## 4. `.rosui` 目录 / 文件契约

默认 sidecar `~/.config/rosui/workspaces.json`；工程 scaffold `~/ROSProjects/<name>.rosui/`；测试只用临时目录（如 `tempfile.TemporaryDirectory()`），禁止写 `/home/ddyyxx/ROSWORK`。`<name>` 必须匹配 `^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$`，否则 `PROJECT_INVALID`。

```text
<name>.rosui/
  project.json  graph.json  sources/  backups/  export-manifest.json
```

`sources/`、`backups/` 在 M1 必须为空（仅允许 `.gitkeep`）；工程目录内禁止 symlink 逃逸，所有写路径 realpath 后须仍在工程目录内。

`project.json` 顶层字段封闭（知字段 → `PROJECT_INVALID`）：

```ts
interface RosuiProjectJson {
  version: 1; name: string; workspaceRoot: string;
  createdAt: string; updatedAt: string;
  ui?: { openTabs?: string[]; activeTab?: string | null; dockSizes?: Record<string, number> } | null;
}
```

`workspaceRoot` 必须为 realpath 绝对路径；`createdAt/updatedAt` 为 ISO 8601 UTC，scaffold 时相同；`ui` 可省略或 `null`；`openTabs` 元素为 tab 引用非绝对路径。

`graph.json` 必须严格等于 GraphIR v1 `{ version: 1, nodes: NodeIR[], edges: EdgeIR[] }`，`parseGraph(JSON.parse(text)).strict()` 必须通过；禁止塞入 workspace/package/launch/param source/diagnostics/UI session 字段；M1 scaffold 写空图 `nodes: []`、`edges: []`，不得改变初始 5 节点 / 1 连线的应用默认图。参数节点的 sourceRef 留在 sidecar / `ParamSourceRef`，不进 GraphIR。

`export-manifest.json` M1 只写骨架，不导出：

```ts
interface ExportManifestM1 {
  schemaVersion: 1; status: 'not_exported'; sourceRoot: string | null;
  createdAt: string; updatedAt: string; files: []; warnings: [];
}
```

`workspaces.json`：`{ version: 1; roots: string[]; activeRoot: string | null; recent: RecentWorkspace[] }`；路径为 realpath 或 null；`recent` 最多 20 条按 `lastOpenedAt` 倒序；读取格式错误返回空配置 + warning，不崩溃。

**原子写 / 备份**：只允许写 §1.3 允许的三种路径，写回 ROS 源文件 → `WRITE_DISABLED`。覆盖已存在文件前先备份到 `backups/<basename>.bak-<UTCCompact>-<counter>`，counter 递增不覆盖。写入流程：同目录临时文件 → `flush`/`fsync` → `os.replace` → 目录 `fsync`（可行时），失败时原文件不变。禁止跟随 symlink 写入，realpath 结果不在目标目录内 → `PATH_ESCAPE`。目标目录已存在且含未知文件时只读校验，冲突 → `PROJECT_INVALID`，不得删除或覆盖。

## 5. 前端 `AgentClient`

```ts
export interface AgentTransport {
  request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<ApiEnvelope<T>>;
}
export interface AgentClient {
  health(): Promise<ApiEnvelope<HealthData>>;
  openWorkspace(req: { root: string }): Promise<ApiEnvelope<WorkspaceOpenResult>>;
  scanWorkspace(req: { workspaceId?: string; root?: string }): Promise<ApiEnvelope<ScanResult>>;
  recentWorkspaces(): Promise<ApiEnvelope<{ workspaces: RecentWorkspace[]; configPath: string }>>;
  openInVscode(req: { path: string; line: number; column?: number; dryRun?: boolean }): Promise<ApiEnvelope<VscodeOpenData>>;
}
export function createAgentClient(transport: AgentTransport): AgentClient;
```

`HealthData` / `VscodeOpenData` 与 §3 的 data 完全一致。transport 可注入；真实实现从运行时安全配置读 token 并加 `X-Rosui-Token`；mock 返回同形 envelope（字段、可空性、错误码、默认 `dryRun=true` 都不简化）。禁止把 agent token 写进 `apps/web/**`、e2e fixture、Vite 公开 env 或仓库任何文件，只允许本机运行配置 / 环境变量注入。`AgentClient` 不得在模块加载时自动请求 agent，由 workspace 集成显式触发。

## 6. 文件所有权 / 写域矩阵

| Owner | 允许写入域 |
|---|---|
| WS-A | `services/rosui-agent/{server.py,security.py,scanner/**,param_index/**,api/workspace_routes.py,api/vscode_routes.py,tests/agent/**}` |
| WS-C | `services/rosui-agent/{project/**,sidecar/**,api/project_routes.py,tests/project/**}` |
| WS-B | `apps/web/src/services/agentClient*.ts`、`apps/web/src/workspace/**`、`apps/web/src/ui/{Explorer,BottomPanel,StatusBar}.tsx`、`apps/web/src/App.tsx` workspace 集成、`e2e/m6-workspace.spec.ts`、`e2e/fixtures/agent-mock/**` |
| WS-D | `apps/web/src/paramNodes/**`、`apps/web/src/rete/{nodes.ts,nodeRenderers.tsx,LodNode.tsx,serialize.ts}`、`e2e/m6-param-nodes.spec.ts` |

禁止越界：WS-D 不改 `App.tsx`；WS-C 不改 workspace/vscode 路由；WS-A 不改 project/sidecar；WS-B 不改 `packages/ir/**`。`packages/ir/src/index.ts`、`playwright.config.ts`、`package.json`、`AGENTS.md` 不在任何子代理写域，需变更先报 lead。lead 只读终审，不直接改实现。

## 7. 验收与门禁

```bash
python3 -m unittest discover -s services/rosui-agent/tests/agent -p 'test_*.py' -v
python3 -m unittest discover -s services/rosui-agent/tests/project -p 'test_*.py' -v
corepack pnpm test
corepack pnpm exec playwright test e2e/workspace-shell.spec.ts e2e/m6-workspace.spec.ts e2e/m6-param-nodes.spec.ts --workers=1
corepack pnpm exec playwright test --workers=1
ROSUI_PERF=1 node node_modules/@playwright/test/cli.js test e2e/perf.spec.ts --workers=1
git diff --check
```

Python unittest 覆盖：root 白名单、realpath/PATH_ESCAPE、token、DTO 序列化、YAML key 行/列映射、JSON envelope、原子写/备份拒绝路径。vitest 不得低于 T-034 基线 65；`pnpm check`/`pnpm build` 必须 0。focused e2e 覆盖 workspace root 选择、扫描展示、VSCode dry-run 调用、参数源列表、`WRITE_DISABLED` 不触发。全量 e2e 保持 `playwright.config.ts` 的 `workers: 1`；5180（Vite）与 9090（rosbridge）串行，不改并发策略与端口。perf 保持 `placeholder < 0.85 × full` 与拖动成本 `≤ full × 1.2`，T-034 实测 full 724.9ms / placeholder 280.2ms 不得回归。

旧 `data-testid` 全部保持：`canvas-status`、`gain-readout`、`ros-url`、`ros-connect`、`ros-disconnect`、`ros-status`、`add-gain`、`add-pose`、`add-inspector`、`add-script`、`save-graph`、`load-graph`、`load-graph-input`、`ros-toast`、`current-ir`、`param-browser`、`control-error`、`pose-field`、`inspector-panel`、`script-editor`、`node-lod`；新增 e2e 只用新 testid，不复用/覆盖旧选择器。初始画布仍为 **5 节点 / 1 连线**，`e2e/workspace-shell.spec.ts` 断言不得放宽。`packages/ir/src/index.ts` 的 GraphIR v1 与 `parseGraph().strict()` 不变。不降低 T-034 最新基线：58 条 e2e（56 passed + 2 skipped）、vitest 65、perf 724.9/280.2ms；M6 落地方案的 52/61 为历史基线。`git diff --check` 必须 0；本次只新增本文档，不含源码/测试/AGENTS.md 变更。

## 8. 关键决策与未决项

**已冻结**：① M1 只读扫描 + scaffold，不写 ROSWORK、不写回 YAML，`WRITE_DISABLED` 为显式错误码；② `WorkspaceSnapshot` 同时保留全量规范列表与 `PackageInfo` 内列表，按 `id` 判等；③ `ParamSourceRef.line/column` 强制 1-based 且必填，可直接喂 `code -g`；④ token 只经 transport 注入，前端仓库/bundle 零 token；⑤ project/sidecar 具体 API 由 WS-C 定义，但落盘字段与 envelope 先冻结；⑥ VSCode 默认 dry-run，真实 spawn 是可观测 opt-in 且不改源文件。

**未决（不阻塞冻结）**：WS-C 的 `/api/project/*` 路由名与组合接口形式待其定义，不得违背 §3/§4；`dryRun=false` 的 UI 确认入口由 WS-B 设计，M1 只冻结请求语义与返回形状；M2 YAML 写回的备份命名细化沿用 §4.7，如需更强幂等键须新版本契约；真机 smoke（真扫 `/home/ddyyxx/ROSWORK`）不进默认 e2e，执行需用户当前对话明确授权；M2 候选范围另见 `docs/M6-phase2-m2-plan.md`（候选，待 lead 终审），当前不改变 M1/protocol 1。
