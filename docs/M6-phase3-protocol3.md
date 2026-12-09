# M6 Phase 3 — M3 / protocol 3 正式附录（冻结）

> 状态：**正式附录（冻结）**。本文件是 `docs/M6-phase2-protocol2.md`（`M2 / protocol 2`）的增补附录，只声明 M3 新增能力的版本归属；除本附录明确列出的内容外，`M1 / protocol 1` 与 `M2 / protocol 2` 的一切字段与语义完全不变。
> 实现状态：**已落地，p3-gate3 验证**（2026-12-08 22:53 CST，12 项串行 exit 0，HEAD 全程钉住 `8b12147`）。三条路由与前端契约均已实现并通过门禁；附录只记录版本归属与约束，字段定义不变。
> 契约基线：PR #9 已合并，`main@8b12147`（mergeCommit `8b121479f066c0242b145b4766eb5c3052e9f162`，base `main`）+ 分支 `feat/m6-phase3-nodes`（从该基线切出）。
> 版本约定：字段增删或语义变更必须开新版本并由 lead 批准；本附录不得被解读为对 protocol 1 / protocol 2 的修订。

## 1. 版本归属与冻结边界

### 1.1 protocol 3 的归属范围

- **仅以下对象归属 `M3 / protocol 3`**：§3 的 3 条新路由、§4 的冻结 mock fixture、§5 的前端文件/testid 约定、§6 的安全与验收映射。
- 每个新路由的成功响应 `data` 必含 `protocol: 3`（字面量数字 3，不是字符串）；失败响应仍为 `{ ok: false, error }`，不携带 `data.protocol`。
- 所有响应（含 M3 新路由）沿用 M1 冻结的 `{ ok, data?, error? }` envelope：`ok:true` 带 `data` 无 `error`，`ok:false` 带 `error` 无 `data`。
- M3 新能力统一归属 **M6 Phase 3 / protocol 3**；不得挂到 protocol 1 或 protocol 2 名下发布。

### 1.2 完全不变的 M1 / protocol 1 与 M2 / protocol 2

- `GET /api/health` 仍返回 `{ protocol: 1, mode: 'm1', version, allowedRoots, dryRunOnly: true }`；M2 路由仍返回 `data.protocol: 2`；不新增 health 路由、不新增 mode。
- `ErrorCode` 集合冻结为：`UNAUTHORIZED | ROOT_NOT_ALLOWED | PATH_ESCAPE | NOT_FOUND | SCAN_FAILED | VSCODE_NOT_FOUND | PROJECT_INVALID | WRITE_DISABLED | BAD_REQUEST`。**M3 不新增 ErrorCode**；`WRITE_DISABLED` 继续表示“写回/执行未启用”的显式拒绝。
- `GraphIR v1`（`packages/ir/src/index.ts` 的 `GraphIR` 与 `parseGraph().strict()`）不变；参数树、驱动、话题、只读代码 Tab、UI session 与 M3 数据均不进 GraphIR。
- 初始画布仍为 **5 节点 / 1 连线**；`current-ir` 快照断言不放宽。节点 type `WorkspaceParam` / `WorkspaceDriver` / `WorkspaceTopic` 只在工作区/话题视图动态注册，**不进入初始 5 节点**。
- agent 仍只绑 `127.0.0.1:8787`；所有 `/api/*` 仍带 `X-Rosui-Token`，由 dispatch 统一校验；root 与全部 path 仍须 realpath 后在白名单 root 内；M1 备份命名、原子写与 M2 `rosui.m2.settings.v1` sidecar 均不变。
- 既有 M1/M2 路由与 DTO 零改动；transport 本地失败仍映射 `BAD_REQUEST`，不新增 `TIMEOUT`/`UNAVAILABLE`；旧 `data-testid` 不复用、不覆盖。

### 1.3 服务端注册与 handler 契约

- 路由表常量：`V3_ROUTES`（§3.1–3.3）；handler：`handle_v3_request(method, path, body, *, options)`。
- `V3_ROUTES` / `handle_v3_request` 落在 `services/rosui-agent/api/v3_routes.py`；handler 返回 envelope dict（`{ ok, data?, error? }`），不返回裸 JSON、不另造错误形状。
- `server.py` 在 **M2 路由之后** 注册 v3 dispatch：`PARAM_WRITE_ROUTES` → `EXECUTION_ROUTES` → `V3_ROUTES` → 既有 fallback；token 校验仍只在 dispatch 入口做一次，v3 handler 不自行发明鉴权。
- `options` 承载 server 侧上下文（白名单 root、token 校验后的 session 等），不改变 envelope 与 ErrorCode。

## 2. 通用请求约定

- `Content-Type: application/json`；未知字段、类型错误、缺必填一律 `BAD_REQUEST`。
- 绝对路径字段（`root`、`path` 等）必须 realpath 后落在白名单 root 内，禁止 `..` 与未解析 symlink 逃逸；`root` 不存在或不在白名单 → `ROOT_NOT_ALLOWED` / `NOT_FOUND`。
- 行号 1-based；HTTP 状态继续沿用 M1 既有映射（`UNAUTHORIZED=401`、`ROOT_NOT_ALLOWED/PATH_ESCAPE/WRITE_DISABLED=403`、`BAD_REQUEST=400`、`NOT_FOUND=404`），扫描失败复用 `SCAN_FAILED`，不新增状态码。
- `warnings` 均为字符串数组；扫描降级用 warning 表达，不新增 ErrorCode、不伪造成功数据。

## 3. M3 新路由（3 条）

> 实现状态：以下 3 条路由已落地于 `services/rosui-agent/api/v3_routes.py`，`server.py` 在 M2 路由之后注册；token 由 dispatch 统一校验，handler 不做二次鉴权。成功 `data.protocol=3` 已由 p3-gate3 单测与 e2e 验证。

### 3.1 POST /api/v3/drivers/scan

- 请求 body：`{ root }`。
- 成功 `data`：`{ protocol: 3, root, drivers: [ { id, name, packageName, executable, launchFile, enabled, sourcePath, sourceLine, reason? } ], warnings: [] }`。
- 语义：从 `root` 下 launch/package 静态扫描驱动节点；`id` 与 `name` 取同一驱动名；`sourcePath` 为 root 相对路径，`sourceLine` 为 1-based 行号；`enabled=false` 时 `reason` 必填且说明“在 launch 中注释/禁用”，禁用项不参与连接态。
- 只读：不启动进程、不写文件；错误复用 `BAD_REQUEST | NOT_FOUND | ROOT_NOT_ALLOWED | PATH_ESCAPE | SCAN_FAILED`。

### 3.2 POST /api/v3/topics/scan

- 请求 body：`{ root, topics?: string[] }`；`topics` 为精确名称过滤，省略则扫描全部；请求了但扫描不到的名称写入顶层 `warnings`，不报错。
- 成功 `data`：`{ protocol: 3, root, source: 'ros2-cli'|'fixture'|'unavailable', topics: [ { name, messageType, publishers: [ { node, namespace, gid } ], subscribers: [ ... ], qos: { reliability, durability, history, depth }, compatible: boolean, warnings: [] } ], warnings: [] }`。
- 语义：`publishers` / `subscribers` 的 `namespace` 为 ROS 命名空间，`gid` 为端点标识；`qos` 四元组取展示/协商用值，不新增 pub QoS 与 sub QoS 两套字段；pub/sub 不兼容时 `compatible=false` 且该 topic 的 `warnings` 必含具体 QoS 差异，页面只展示警告、不改写数据。
- `source='ros2-cli'` 表示 CLI 输出解析成功；`source='unavailable'` 表示静态信息不全且 CLI 失败，此时 `topics` 可为空、`warnings` 包含被截断的 raw output（不新增事件通道）；`source='fixture'` 仅表示**前端 mock fixture**，不是后端 scanner 的产出；静态补全用 `ros2 topic info --verbose` / `ros2 node info`，不做 DDS 抓包。
- 预算：CLI 扫描受总时间预算与每个 topic 的剩余预算约束；预算耗尽时返回已采集结果并在 `warnings` 写入 `scan budget exhausted after N topics`，不因大量 topic 串行等待放大耗时；正常扫描结果形态不变。
- `qos` 四元组取值为**小写**：`reliability ∈ {reliable, best_effort}`、`durability ∈ {volatile, transient_local}`、`history ∈ {keep_last, keep_all}`，`depth` 为自然数；pub/sub 不兼容时以小写值做差异比较，页面只展示警告。
- 只读：不订阅、不发布、不改 QoS；错误复用既有码。

### 3.3 POST /api/v3/file/read

- 请求 body：`{ path, startLine?: number, maxLines?: number }`；`startLine` 缺省 `1`，`maxLines` 缺省 `400`；`startLine` 必须 `>= 1`，`maxLines` 必须在 `1..2000` 内，**超出该范围返回 `BAD_REQUEST`，不做钳制**；`startLine > totalLines` 返回空 `lines` 且 `truncated=false`。
- 实现限制：`file/read` 仅读白名单内 UTF-8 文本文件，单文件上限 **1MB**；非 UTF-8 或超过 1MB 按既有错误码拒绝，不返回部分内容。
- 加固读取顺序：先对调用方给出的 `path` 执行 `lstat`，只要它是软链（即使指向 root 内普通文件、即使 realpath 仍在白名单内）立即返回 `PATH_ESCAPE`；随后以 `O_RDONLY|O_NOFOLLOW|O_NONBLOCK` 打开，`O_NONBLOCK` 避免 FIFO/设备节点阻塞；打开后以 `fstat` 判定必须为 `S_ISREG`，FIFO、目录、设备文件等一律拒绝且不阻塞。
- 读后复核：按 **1MB + 1 字节**读取，长度超过 1MB 即按 `BAD_REQUEST` 拒绝；拒绝 NUL 字节（二进制），再以严格 UTF-8 解码，失败按 `BAD_REQUEST` 拒绝；按 `splitlines()` 统计行窗口（`startLine-1` 起取 `maxLines` 行），`truncated=true` 当且仅当窗口之后仍有剩余行。
- 成功 `data`：`{ protocol: 3, path, relativePath, totalLines, lines: [ { number, text } ], truncated }`。
- 语义：`relativePath` 为 root 相对 POSIX 路径；`number` 为 1-based 行号，`text` 不含行尾换行。
- 严格只读：`path` realpath 必须在 file/read 白名单内（白名单为已授权 workspace root 的子集），拒绝 symlink 逃逸；不写 ROSWORK、不落盘；错误复用 `BAD_REQUEST | NOT_FOUND | ROOT_NOT_ALLOWED | PATH_ESCAPE`。

## 4. 冻结 mock fixture

### 4.1 drivers（4 个）

`warnings: []`；`sourcePath` 均为 root 相对路径。

| id / name | packageName | executable | launchFile | enabled | sourcePath : sourceLine | reason |
|---|---|---|---|---|---|---|
| `livox_ros_driver2` | `livox_ros_driver2` | `livox_ros_driver2_node` | `launch/livox_Lidar.launch.py` | `true` | `nav2027_ws/src/livox_ros_driver2/launch/livox_Lidar.launch.py:12` | — |
| `rm_serial` | `rm_serial` | `rm_serial_node` | `launch/rm_serial.launch.py` | `true` | `nav2027_ws/src/rm_serial/launch/rm_serial.launch.py:8` | — |
| `fake_baselink` | `fake_baselink` | `fake_baselink_node` | `launch/fake_baselink.launch.py` | `true` | `nav2027_ws/src/fake_baselink/launch/fake_baselink.launch.py:6` | — |
| `pointcloud_to_laserscan` | `pointcloud_to_laserscan` | `pointcloud_to_laserscan_node` | `launch/pointcloud_to_laserscan.launch.py` | `false` | `nav2027_ws/src/pointcloud_to_laserscan/launch/pointcloud_to_laserscan.launch.py:21` | `launch 中该 node 整段被注释；不参与连接态` |

### 4.2 topics（3 个）

`source='fixture'`，顶层 `warnings: []`；端点 `namespace='/'`、`gid='gid://fixture/<node>'`（确定性占位，仅用于 e2e）。

| name | messageType | publishers | subscribers | qos (reliability/durability/history/depth) | compatible | warnings |
|---|---|---|---|---|---|---|
| `/serial/gimbal_status` | `serial_msgs/msg/GimbalStatus` | `gimbal_driver` | `nav_executor` | `reliable/transient_local/keep_last/1` | `true` | `[]` |
| `/cmd_vel_chassis` | `geometry_msgs/msg/Twist` | `nav_executor` | `chassis_driver` | `reliable/volatile/keep_last/10` | `true` | `[]` |
| `TopoPlanner/connector_debug_markers` | `visualization_msgs/msg/MarkerArray` | `topo_planner` | `rviz2` | `best_effort/volatile/keep_last/5` | `false` | `["pub/sub QoS 不兼容：reliability=best_effort 与 reliable 不匹配；仅展示警告，不改写数据"]` |

## 5. 前端契约（冻结）

| 文件 | 导出 / 职责 |
|---|---|
| `apps/web/src/services/m3Client.ts` | `createM3Client(transport: AgentTransport): M3Client`；方法 `scanDrivers({ root })` / `scanTopics({ root, topics? })` / `readFile({ path, startLine?, maxLines? })`；DTO 一律用 `ApiEnvelope<T>`，token 仍由既有 transport 承载，前端不读密钥 |
| `apps/web/src/workspace/dataStore.ts` | 保存 drivers/topics/code 扫描结果与 root 相对路径；只作 UI 数据源，不写 GraphIR、不写服务端文件 |
| `apps/web/src/rete/nodes.ts` | 新增 type `WorkspaceParam` / `WorkspaceDriver` / `WorkspaceTopic`，registry key 分别为 `workspaceParam` / `workspaceDriver` / `workspaceTopic`；`kindForType` 覆盖三类；三类节点不进入初始 5 节点 |
| `apps/web/src/ui/EditorTabs.tsx` | 在 graph / ir 之外增加 `topic` / `code` tab；保留 `editor-tab-graph`、`editor-tab-ir`、`editor-pane-graph`、`editor-pane-ir` 与 `current-ir` 旧 testid |
| `apps/web/src/topic/TopicGraphView.tsx` | 中心话题 + pub/sub 端点 + QoS 徽标 + 流向边 + 不兼容警告 |
| `apps/web/src/code/CodeView.tsx` | 只读代码 Tab：文件选择 + 行号 + 文本；不内置通用编辑器 |
| `apps/web/src/inspector/InspectorPane.tsx` | 参数树、驱动 command/cwd/env/日志 tab 的统一 Inspector 面板 |

**testid 规范（新增，禁止复用/覆盖旧选择器）**：`editor-tab-topic`、`editor-tab-code`、`topic-graph`、`topic-graph-topic`、`topic-graph-edge`、`topic-qos`、`topic-warning`、`code-file-select`、`code-line`、`code-line-number`、`inspector-pane`、`inspector-driver-command`、`inspector-driver-cwd`、`inspector-driver-env`、`inspector-driver-log`、`param-tree`、`param-tree-group`、`param-tree-row`、`param-tree-toggle`、`driver-card`、`driver-start`、`driver-disabled`。

## 6. 安全边界与 AC 映射

- **只读与白名单**：三条 v3 路由全只读；`file/read` 仅读白名单 root 子集，realpath 后校验，先 `lstat` 拒绝 root 内软链，再 `O_NOFOLLOW|O_NONBLOCK` 打开、`fstat` 校验 `S_ISREG`，拒绝 FIFO/设备且不阻塞；不新增写路由；不写 `/home/ddyyxx/ROSWORK` 任何源文件 / build / install / log。
- **默认 dry-run**：驱动启动按钮先走 M2 既有 execution plan（默认 dry-run），不因 M3 新开执行通道；生产写回/真执行仍需原有显式守卫，M3 不放宽。
- **AC-5 参数树**：Inspector 中 `param-tree` 展开至少 3 层（workspace/package → node → parameter group → parameter；如 `nav_executor.MPC`），`param-tree-group` / `param-tree-row` / `param-tree-toggle` 可见；行内含名称/类型/值/默认/来源文件:行号/`launch_arg` 标记；展开复用 number/text/boolean/select/pose/json 控件；runtime 绑定走既有 `rosapi/set_param`，`launch_arg` 首版只读 + 建议 diff；初始 5 节点不变。
- **AC-6 驱动**：4 个 fixture 驱动渲染为 `driver-card`；`pointcloud_to_laserscan` 为 `driver-disabled` 灰色态 + “在 launch 中启用”，不参与连接态；卡片 Inspector 显示 command/cwd/env/日志四个 tab；`driver-start` 默认 dry-run。
- **AC-7 话题**：Topic Tab 用 `topic-graph` / `topic-graph-topic` / `topic-graph-edge` 展示端点、message type、`topic-qos` 四元组与流向动画；`compatible=false` 的第三条 topic 必显 `topic-warning`；sensor-data 与 transient-local 样例有正确徽标；`ros2 topic hz` 采样仅作展示，不做 DDS 抓包。
- **代码 Tab**：`code-file-select` 选文件，`code-line` / `code-line-number` 展示只读行号；无 Game View、无通用编辑器、无 SSE/WebSocket。

## 7. 非范围与变更控制

- 本附录**不授权**修改 M1/protocol 1 或 M2/protocol 2 的任何字段、错误码或行为；不新增 ErrorCode；不改 GraphIR v1；不新增事件通道；不把 agent token 写入前端仓库/bundle。
- 任何新字段、新路由或语义变更必须先开新版本附录并由 lead 批准，不得在本附录上“就地修订”；本附录已按冻结定义实现并通过 `p3-gate3`，不因实现细节回改字段。
