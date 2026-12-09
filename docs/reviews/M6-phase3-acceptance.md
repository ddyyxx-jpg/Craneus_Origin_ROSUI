# M6 Phase 3 验收报告（AC-5/6/7 + protocol 3）

> 结论：**可发布**，无 P0/P1。Phase 3 已实施并通过最终门禁 `p3-gate5`；静态终审 `p3-review2` 判定无 P0/P1。**Phase 3 PR #10 已合并**（mergeCommit `fdc09f0ae584e4ee53032bf0a430c268899bb452`，短 `fdc09f0`；Phase 3 最终 head 钉于此提交）。

## 1. 基线与冻结边界

- 基线：PR #9 已合并，mergeCommit `8b121479f066c0242b145b4766eb5c3052e9f162`，base `main`（`main@8b12147`）；分支 `feat/m6-phase3-nodes`；**PR #10 已合并，Phase 3 最终 head = mergeCommit `fdc09f0ae584e4ee53032bf0a430c268899bb452`（短 `fdc09f0`）**；`p3-gate5` 历史执行全程 HEAD `b40e748`；`p3-gate3`（历史基线）全程 HEAD `8b12147`。
- M1/protocol 1 与 M2/protocol 2 冻结不变；不新增 ErrorCode；GraphIR v1 与 `parseGraph().strict()` 不变；初始画布仍 5 节点 / 1 连线，`current-ir` 快照断言不放宽；不写 ROSWORK；不新增事件通道。

## 2. 范围与非范围

**范围**：三类小节点（参数/驱动/话题）、Inspector（command/cwd/env/log + 参数树）、只读 Code Tab（带行号）、Topic Graph（QoS/流向边/不兼容警告）、protocol 3 三条路由。

**非范围**：真执行/写回路由、通用代码编辑器、DDS 抓包、SSE/WebSocket、GameView、ROSWORK 写入、GraphIR 结构变更、新 ErrorCode。

## 3. 交付清单

**后端**：`services/rosui-agent/api/v3_routes.py`（`V3_ROUTES` / `handle_v3_request`）、`services/rosui-agent/server.py`（仅注册）、`services/rosui-agent/scanner/types.py`、`scanner/driver_scanner.py`、`scanner/topic_scanner.py`；测试 `tests/agent/test_v3_routes.py`、`test_driver_scanner.py`、`test_topic_scanner.py`。

**前端**：`apps/web/src/services/m3Client.ts`、`apps/web/src/workspace/dataStore.ts`、`apps/web/src/inspector/InspectorPane.tsx`、`apps/web/src/code/CodeView.tsx`、`apps/web/src/topic/TopicGraphView.tsx`、`apps/web/src/workspaceNodes/**`、`apps/web/src/rete/{nodes.ts,nodeRenderers.tsx,LodNode.tsx}`、`apps/web/src/ui/EditorTabs.tsx`、`apps/web/src/App.tsx`、`apps/web/src/styles.css`；测试 `EditorTabs.test.tsx`、`mockTransport.test.ts`、`serialize.test.ts`。

**测试**：`e2e/m6-nodes.spec.ts`、`e2e/lod.spec.ts`、`e2e/ac-acceptance.spec.ts`、`e2e/demo-stack.ts`。

## 4. 协议边界（protocol 3）

- 三条路由：`POST /api/v3/drivers/scan`、`POST /api/v3/topics/scan`、`POST /api/v3/file/read`；成功 `data.protocol=3`，失败 `{ ok:false, error }` 无 `data.protocol`；envelope `{ ok, data?, error? }` 不变。
- token 由 dispatch 校验，v3 handler 不二次鉴权；error code 复用既有 9 个。
- `file/read`：白名单 realpath；先 `lstat` 拒绝 root 内软链（`PATH_ESCAPE`），以 `O_NOFOLLOW|O_NONBLOCK` 打开，`fstat` 必须为 `S_ISREG`，FIFO/设备拒绝且不阻塞；按 1MB+1 字节读取并复核 1MB 上限，拒绝 NUL/非 UTF-8；`maxLines` 缺省 400，必须在 `1..2000`，超出返回 `BAD_REQUEST`（不钳制）；严格只读。
- `topics/scan` 的 `source`：`ros2-cli`（CLI 解析成功）/ `unavailable`（静态信息不全且 CLI 失败，warnings 含截断 raw output）/ `fixture`（仅前端 mock，非后端产出）；QoS 值小写（reliable/best_effort、volatile/transient_local、keep_last/keep_all）；no DDS 抓包。
- 附录见 [`docs/M6-phase3-protocol3.md`](../M6-phase3-protocol3.md)，字段定义未改。

## 5. 门禁表（`p3-gate5`，2026-12-09 12:40 CST）

12 项串行 exit 0，历史执行 HEAD 全程 `b40e748`；Phase 3 最终 head 见 PR #10 合并提交 `fdc09f0`（§1）。

| 项 | 结果 |
|---|---|
| `corepack pnpm build` | 0（Vite 241 modules，1.16s） |
| `corepack pnpm check` | 0（IR 5/5） |
| vitest | 34 files / 194 tests |
| Python agent / project / root | 90 tests（89 passed + 1 skipped）/ 23 / 113（112 passed + 1 skipped） |
| `python3 -m py_compile` | 45 个 tracked py 全通过（本次改动 8 个） |
| `server.py --help` | 0 |
| 默认全量 e2e | 79 tests → 77 passed + 2 skipped + 0 failed（2.2m） |
| 重点 spec | m6-nodes 5/5、lod.spec.ts 5/5（LOD 修复后）、m4-runtime-binding 5/5 |
| 隔离 perf | 2 passed（full 666.8ms / placeholder 274.0ms，dragAvg 0.0125/0.015，200 节点 / 149 连线） |
| `git diff --check` | 0 |
| 端口/进程 | 5180/9090/8787 无监听、无残留进程 |

历史基线（非当前权威）：`p3-gate3`（2026-12-08 22:53 CST，12 项串行 exit 0，HEAD 全程 `8b12147`）：build 0（Vite 241 modules，1.16s）、check 0（IR 5/5）、vitest 34 files / 189 tests、Python agent 82 passed + 1 skipped (83 total) / project 23 / root 105 passed + 1 skipped (106 total)、py_compile 7 个本次改动 py、e2e 77 passed + 2 skipped + 0 failed、perf full 669.4ms / placeholder 299.4ms（dragAvg 0.0125/0.0125）。

## 6. AC 逐条证据

| AC | 证据 |
|---|---|
| AC-5 参数节点 | `WorkspaceParam` 动态注册，参数树 ≥3 层（workspace/package → node → parameter group → parameter），`param-tree-group`/`param-tree-row`/`param-tree-toggle` 可见；行内含名称/类型/值/默认/来源文件:行号/`launch_arg` 标记；复用 number/text/boolean/select/pose/json 控件；runtime 走 `rosapi/set_param`；初始 5 节点不变；m6-nodes e2e 5/5 |
| AC-6 驱动节点 | 驱动卡片启用/禁用态与 dry-run 启动；Inspector command/cwd/env/log 四 tab；`WorkspaceDriver` 动态注册；m6-nodes e2e 5/5 |
| AC-7 话题节点 | `WorkspaceTopic` 动态注册；Topic Graph QoS 四元组、流向边、`compatible=false` 的 topic 必显不兼容警告；不做 DDS 抓包；m6-nodes e2e 5/5 |
| 只读 Code Tab | `code-line`/`code-line-number` 行号展示与文件选择，无写按钮；e2e 覆盖 |
| LOD | `TYPE_SIZES`：`WorkspaceParam` 448×254、`WorkspaceDriver` 180×243、`WorkspaceTopic` 250×218；k=1→0.2→1 socket 中心偏移 ≤2px；lod.spec 5/5 |

## 7. 安全与隔离

- 三条 v3 路由只读，`file/read` 白名单 + realpath + 先 `lstat` 拒 root 内软链 + `O_NOFOLLOW|O_NONBLOCK` + `fstat` 限 `S_ISREG`（FIFO/设备不阻塞拒绝）+ 读后 1MB 复核 + UTF-8 + `maxLines` 超 `1..2000` 报 `BAD_REQUEST`；`topics/scan` 受总/每 topic 预算约束，耗尽回传已采集结果并 warning；不写 ROSWORK。
- 驱动启动默认 dry-run，复用 M2 execution plan，不新开执行通道；token 不进前端 bundle。
- e2e 默认 mock 或隔离 `ROS_DOMAIN_ID=42`；真 ROSWORK 扫描不进默认门禁；`5180/9090/8787` 无监听、无残留进程。

## 8. 风险与未做项

- `p3-review2` 低风险 P2：后端 scanner `ParamSourceRef` 尚未产出可选 `defaultValue`/`launchArg`（真实扫描回退显示当前值、无 launch_arg 标记）；`ROS_DOMAIN_ID=42` 为 e2e 隔离域。
- 未做：真执行/写回、通用代码编辑器、DDS 抓包、GameView、GraphIR 变更、新 ErrorCode；这些均在非范围内。

## 9. 发布方式

S1–S6 合成**单个 Phase 3 PR #10，已合并**；最终 head 为 mergeCommit `fdc09f0ae584e4ee53032bf0a430c268899bb452`（短 `fdc09f0`），初始 head `b40e748` 仅为历史记录；未经当前对话明确授权不 push。
