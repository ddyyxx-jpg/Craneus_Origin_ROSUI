# Origin_ROSUI 项目综述：目标 / 计划 / 现状

> 本文是面向读者的一页式综述，事实以 `main` 分支、已合并 PR 与 `docs/reviews/` 下各验收报告为准。
> 详细的逐阶段证据见 [README](../README.md)、[backlog](backlog.md)、[M6 总验收](reviews/M6-acceptance.md)、[最终审查](reviews/M6-final-review.md)、[Phase 6 验收](reviews/M6-phase6-acceptance.md)。
> 状态快照：2026-12-16，`main` 合并提交 `fe72f55`（PR #21 合并后）。

---

## 1. 目标

**做一个 ROS 2 的可视化节点编辑器：像 ComfyUI 一样在画布节点上直接编辑参数**（真实 DOM 控件、连线即隐藏、可绑定运行时参数），而不是再做一套 YAML/Launch 文本编辑器。

三条能力主线：

1. **画布与内联控件**：Rete.js v2 + React 19 节点编辑器；节点里直接放真实 DOM 控件，连线后隐藏输入；GraphIR v1 负责可序列化图（`.rosui.json`）。
2. **运行时绑定**：经 rosbridge / rosapi / `/parameter_events` 与 ROS 2 运行时双向桥接；断线不锁控件（停止下发但保留编辑，重连以节点值为准）。
3. **工作区与本机 agent**：浏览工作区、索引参数源、把「参数 → YAML 来源 → 预览 diff → 写回」和「构建/启动/可视化/日志」串成一条可审计、默认只读/dry-run 的链路；ROSWORK 只做只读扫描，不写用户原仓库。

目标环境：Ubuntu 24.04 + ROS 2 Jazzy + Node 22；本机 agent 只绑 `127.0.0.1:8787`，所有 `/api/*` 走本地 token 校验。

### 冻结边界（从 M6 Phase 2 起不回退）

- `GraphIR v1` 与其 `parseGraph().strict()` 语义不变，初始画布仍为 5 节点 / 1 连线；
- M1 `/api/*` 的 `{ ok, data?, error? }` envelope 与既有 9 个 `ErrorCode` 集合不变，`health` 仍报 `protocol:1 / mode:'m1'`；
- 路径 realpath 后必须在白名单 root 内、token/loopback 校验不变；不新增 ErrorCode；
- 备份 + 原子写语义沿用契约 §4.7；真执行默认 dry-run、无 sudo、无任意 shell；
- 每次 PR 只走普通 merge，不直推 main、不 force-push。

---

## 2. 计划（里程碑与交付脉络）

计划以任务卡 `T-001..T-041` 组织（详见 [backlog](backlog.md)），按阶段推进，共 15 个 merge commit（其中 13 个为 PR 合并）/ 13 个已合并 PR（#1–#10、#15、#19、#21）：

| 阶段 | 任务卡 | 交付内容 | 合并 PR |
|---|---|---|---|
| M0–M2 | T-001..T-020 | 落地方案、rosbridge 无 root 启动、rosui_demo 4 类参数与运行时校验 | 早期提交 |
| M3 | T-021..023 | Pose 复杂控件 + `double_array` 双向绑定 | #1 |
| M4 | T-024..029 | 运行时参数绑定、参数浏览器、Inspector、Script 代码编辑 | #2 |
| M5 | T-030..033 | GraphIR 保存/加载、缩放 LOD 混合渲染（200 节点压测）、统一失败 toast + AC-1..5、撤销/重做与复制粘贴 | #3 #4 #5 #6 |
| M6 Phase 1 | T-034 | Unity/VSCode 风格 UI Shell | #7 |
| M6 Phase 2-M1 | T-035/036 | 通用工作区、`.rosui` sidecar、本机只读 agent 闭环（protocol 1 冻结） | #8 |
| M6 Phase 2-M2 | T-037 | YAML 单键写回核心/API、diff 预览、应用设置、轮询 watcher、真执行链、protocol 2 | #9 |
| M6 Phase 3 | T-038 | WorkspaceParam/Driver/Topic 三类小节点、Inspector、只读 Code Tab、Topic Graph、protocol 3 | #10 |
| M6 Phase 4 | T-039 | 一键 Build/Run、Visualizer 三态、DriverNode dry-run 启动、日志 ring buffer、`/api/execution/logs` (protocol 4)；同时修 #11–#14 | #15 |
| M6 Phase 5 | T-040 | 最终审查/验收定稿（M6-AC-1..10、D1–D9），修 #16–#18 | #19 |
| M6 Phase 6 | T-041 | 归档收尾，修 #20 文档口径与 mock 保真；无新功能 | #21 |

**当前计划状态**：M6 全部阶段（Phase 1–6）已合并，13 个 PR 全部 `MERGED`；后续没有在途的开发阶段，剩余工作属于「遗留项/风险」与「真机验证」（见 §4）。

---

## 3. 现状

### 3.1 已交付能力

- **画布**：GraphIR `.rosui.json` 保存/加载、缩放 LOD（<0.32 切占位 / >0.38 恢复）、撤销/重做/复制粘贴、统一失败 toast、参数节点内联真实 DOM 控件。
- **工作区与 agent**：工作区浏览、参数源索引（YAML 单键定位到 `文件:行`）、VSCode 打开入口（默认 dry-run）、只读 agent（`ThreadingHTTPServer` + argparse）。
- **参数写回（protocol 2）**：`preview` 只读 diff → 逐项确认 → `write`；双守卫 `dryRun` 默认 true + `allowWrite` 显式；支持标量/单行数组，拒绝 alias/merge/multiline/嵌套 map、软链、越界路径、混合/裸 CR 行尾；备份 + 原子写，失败原文不变；前端设置 sidecar `rosui.m2.settings.v1`。
- **watcher 与执行链（protocol 2）**：轮询 watcher（带 AbortController、隐藏页跳扫、去抖）、`build/launch/node/visualizer` 固定模板、进程组 + `/proc` starttime 回收；`allowExecute` 二次确认；env 按 `ROS_/AMENT_/COLCON_/RMW_/GAZEBO_` 前缀透传并剔除 `LD_PRELOAD/PYTHONPATH/PYTHONHOME`。
- **Phase 3（protocol 3）**：三类小节点 + LOD 几何、Inspector 只读详情、只读 Code Tab（1MB / 2000 行 / `maxLines≤2000`）、Topic Graph（QoS 与不兼容警告）；`/api/v3/drivers/scan`、`/api/v3/topics/scan`、`/api/v3/file/read`，后者有白名单 realpath、`lstat` 拒软链、`O_NOFOLLOW|O_NONBLOCK` + `fstat` 复核。
- **Phase 4（protocol 4）**：日志 ring buffer（每进程 2000 行、单行 8192B 截断、仅内存）、`read1()` 有界实时读取、128 条历史进程淘汰；`/api/execution/logs` 支持 `after` 增量游标；前端展示最近 500 行 + 截断/上限提示 + 距底 ≤40px 自动跟随；Visualizer `rviz/gazebo/none` 三态。

### 3.2 协议版本与路由

| 版本 | 路由 | 关键约定 |
|---|---|---|
| protocol 1（冻结） | M1 `/api/*` | `{ok,data?,error?}`、9 个 ErrorCode、`health.protocol=1` |
| protocol 2 | `/api/param/write/preview`、`/api/param/write`、`/api/execution/plan`、`/api/execution/start`、`/api/execution/stop`、`/api/execution/processes` | 成功 `data.protocol=2`；双守卫；进程注册表仅内存 |
| protocol 3 | `/api/v3/drivers/scan`、`/api/v3/topics/scan`、`/api/v3/file/read` | 成功 `data.protocol=3`；三条只读/扫描路由；topic 扫描总预算 10s |
| protocol 4 | `/api/execution/logs` | 成功 `data.protocol=4`；`lines{seq,stream,text,at}`、`nextSeq`、`running`、`exitCode`、`truncated` |

### 3.3 技术栈与门禁

- 前端：pnpm 12.2.1、Vite 7.3.8、React 19.3.1、Rete 2.0.6、TypeScript 5.9.3。
- 测试：Vitest 3.2.7、Playwright 1.56（默认 `--workers=1`、5180 Vite、perf 用 `ROSUI_PERF=1` opt-in）。
- agent：Python 3.12 `http.server`，`--allowed-root/--host/--port/--token/--workspaces-path/--project-base/--vscode-executable`。
- 常用命令：`corepack pnpm dev|build|check`、全量 vitest、Python agent/project/root unittest、`py_compile`、`server.py --help`、`npx playwright test`、`ROSUI_PERF=1 npx playwright test --grep perf`、`git diff --check`。
- 最近一次完整门禁（p6-gate / p5-gate2 口径，12 项 exit 0）：build 0（Vite 241 modules）；check 0（IR 5/5）；vitest **34 files / 207 tests**；Python agent **103 passed + 1 skipped** / project 23 / root **126 passed + 1 skipped**；`py_compile` 45 个 services py（全仓 tracked 52）；默认 e2e **90 tests → 88 passed + 2 skipped**；`m6-run` 12/12；隔离 perf 2 passed；tracked pyc = 0；端口/进程干净。

### 3.4 验收结论

- M6-AC-1..10：**7 PASS + 3 PARTIAL**（AC-4 / AC-8 / AC-9 的真机部分 `NOT_RUN`）；
- 四视角终审：**无 P0/P1**，残余 P2 六条不阻塞；
- D1/D3/D4/D5/D6/D7/D9 已接受，**D2（多根默认激活）、D8（YAML/launch 只读）保持默认、待用户最终确认**；
- issue 状态：#11–#14 / #16–#18 / #20 已关闭；**#22 开放**（"停止在验收文档里钉死 PR head hash"，纯文档流程项）。

---

## 4. 未做项 / 风险 / 下一步

真机 `NOT_RUN` 的原因始终是**未获当前对话明确的真编译/真启动/真扫 ROSWORK 授权**，按 D9 结项，不把未跑写成通过。残余 P2 六条：

1. 真编译 / 真启动未跑（e2e 默认 mock 或 `ROS_DOMAIN_ID=42` 隔离域）；
2. per-node Stop 仍走 RunPanel（卡片 `driver-start` 只是 dry-run plan 入口）；
3. 跨进程日志 e2e 仅单测覆盖；
4. 真实 ROSWORK smoke 未跑（只跑过只读扫描的历史样本）；
5. 日志仅内存 ring buffer，agent 重启后不持久；
6. **e2e 全部走 mock / dry-run，真链路无证据（假绿风险）**。

其余已知边界：参数写回仅支持同 owner 文件（不 `fchown`）、`ParamSourceRef` 未产出可选 `defaultValue/launchArg`、`ROS_` 前缀透传较宽、历史进程超过 128 条后旧日志不可再查。

**建议的下一步（按优先级）**

1. 在受控环境获得授权后，补 AC-4/8/9 的真机验证（真 `colcon build` / `ros2 launch` / ROSWORK 只读 smoke），把 3 个 PARTIAL 推到 PASS；
2. 用一条 opt-in 真进程冒烟（真实 `ros2` 命令 + 日志窗口）替代纯 mock 断言，降低假绿风险；
3. 完成 D2/D8 的用户最终确认，并关闭 #22（文档不再钉死短期 head hash）；
4. 若要继续产品化：per-node Stop、日志持久化/导出、跨进程日志 e2e、前端大图性能与可访问性。

---

## 5. 如何读更多

- [README](../README.md)：当前状态、完整命令清单、文档索引与历史门禁数字
- [backlog](backlog.md)：T-001..T-041 任务卡与每阶段验收
- [M6 落地方案](M6-落地方案.md) / [ROSUI 落地方案](ROSUI-落地方案.md)：架构、ADR、决策 D1–D9
- [M6 总验收](reviews/M6-acceptance.md) / [最终审查](reviews/M6-final-review.md)：AC-1..10 逐项结论、残余 P2、真机 NOT_RUN 说明
- 各阶段协议附录：[protocol 2](M6-phase2-protocol2.md) · [protocol 3](M6-phase3-protocol3.md) · [protocol 4](M6-phase4-protocol4.md)
