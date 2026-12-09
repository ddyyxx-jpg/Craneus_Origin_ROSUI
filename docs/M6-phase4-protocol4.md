# M6 Phase 4 — protocol 4 正式附录

> 状态：**正式附录（已实现，`p4-gate3` 验证）**（2026-12-09 14:31 CST，12 项串行 exit 0，HEAD `fdc09f0`）。本文件是 `docs/M6-phase2-protocol2.md`（M2 / protocol 2）与 `docs/M6-phase3-protocol3.md`（M3 / protocol 3）的增补附录，只声明 Phase 4 新能力的版本归属。
> 版本约定：字段增删或语义变更必须开新版本并由 lead 批准；本附录不得被解读为对 protocol 1 / 2 / 3 的修订。

## 1. 冻结边界（M1 / protocol 1、M2 / protocol 2、M3 / protocol 3）

- `GET /api/health` 仍 `{ protocol: 1, mode: 'm1', ... }`；M2 的 `POST /api/execution/plan`、`POST /api/execution/start`、`POST /api/execution/stop`、`GET /api/execution/processes` 成功响应仍 `data.protocol = 2`；M3 的 drivers/topics/file 三条路由仍 `data.protocol = 3`。
- 所有响应沿用 M1 冻结 envelope `{ ok, data?, error? }`；错误码集合仍为既有 9 个，protocol 4 **不新增 ErrorCode**。
- token 仍由 dispatch 统一校验；agent 仍绑 `127.0.0.1:8787`；GraphIR v1、初始 5 节点 / 1 连线、`current-ir` 快照断言、旧 testid 均不变；不写 ROSWORK。
- protocol 4 **仅归属** `POST /api/execution/logs` 的成功响应；不得把 M2 的 plan/start/stop/processes 或 M3 路由挂到 protocol 4 名下。

## 2. 日志路由与 DTO

### 2.1 POST /api/execution/logs

- 请求 body：`{ processId: string, after?: number }`。仅允许 `processId` 与可选 `after`；缺 `processId`、未知字段、`after` 为 bool / 非整数 / 负数 → `BAD_REQUEST`；`processId` 未找到 → `NOT_FOUND`。
- `after` 为“已消费的最后一条日志序号”，缺省 `0`，即从头返回。返回 `lines` 中每条 `seq > after`。
- 成功响应：`{ ok: true, data: { protocol: 4, processId, lines, nextSeq, running, exitCode, truncated } }`。失败响应 `{ ok: false, error }`，不带 `data.protocol`。

### 2.2 data 字段

| 字段 | 类型 | 语义 |
|---|---|---|
| `protocol` | `4` | 字面量数字 4，仅本路由成功响应携带 |
| `processId` | `string` | 进程句柄（M2 `start` 返回） |
| `lines` | `{ seq: number, stream: string, text: string, at: string }[]` | `seq` 1-based 递增；`stream` 当前为 `"stdout"`（stderr 合并入同一管道）；`text` 已去行尾换行；`at` UTC ISO 秒 |
| `nextSeq` | `number` | **下一条待分配序号**，不是最后一条已分配 seq；本批最后已消费的 `seq = nextSeq - 1`，下一轮请求 `after = nextSeq - 1` |
| `running` | `boolean` | `popen.poll()` 为 `None` 时 true |
| `exitCode` | `number \| null` | 已退出时为退出码，运行中 `null` |
| `truncated` | `boolean` | ring buffer 曾发生丢弃即为 true（持续语义，非仅本批） |

`nextSeq` 单调不减；即使 ring buffer 已丢弃旧行，序号仍继续递增，因此 `nextSeq` 是安全游标。前端 `nextLogCursor(currentCursor, nextSeq) = max(currentCursor, nextSeq - 1)` 避免游标回退。

## 3. ring buffer 语义

- 每个进程一个 `deque(maxlen=2000)`，抓取线程逐行读取子进程合并后的 stdout/stderr，写入 `{seq, stream, text, at}` 并递增 `nextSeq`。
- 达到 2000 行后再写入即丢弃最旧行并置 `truncated=true`；此后 `truncated` 保持 true。
- 缓冲仅在 agent 进程内存中；重启/进程列表清理后不持久化。日志 polling 与进程注册表同生命周期。

## 4. Visualizer / RunPanel / 每节点入口

- Visualizer 三选：`rviz` / `gazebo` / `none`。选择 `none` 时模板产出**空 argv**，plan 的 `warnings` 含 `none` 提示，不启动任何进程（e2e `m6-run` 固定断言）。
- `toolbar-run` 聚焦并展开 `run-panel`；默认 dry-run 只展示 argv（`run-dry-run-state[data-dry-run=true]`）；真执行需解除 dry-run 设置 + `run-confirm-accept` 显式确认；WRITE_DISABLED 拒绝走 `run-error[data-code]`。
- 每节点入口：DriverNode 卡片 `driver-start` 仅走 dry-run plan（toast `dry-run argv: ros2 run`），不调用 `/api/execution/start`；禁用驱动不参与启动；per-node Stop 仍在 RunPanel 完成。

## 5. 安全与隔离

- 真执行默认关闭；`allowExecute !== true` → `WRITE_DISABLED`；空 argv 不启动；重复 argv+cwd、并发上限（8）守卫；子进程独立 PGID + `/proc` starttime 校验回收。
- 子进程 env 白名单 + plan env；不写 ROSWORK；token 不进前端 bundle；不新增事件通道（轮询 `execution/logs` 而非 SSE/WebSocket）。
- `p4-gate3` 验证：默认全量 e2e 84 → 82 passed + 2 skipped + 0 failed；m6-run 6/6、m6-nodes 7/7、binding 5/5；端口/进程干净。
