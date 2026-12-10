# ROSUI 任务卡（T-001 ~ T-020）

> 用法：把每张卡用 `team_task_create` 建到 DSH 任务板上（subject = 卡标题，description = 卡正文，write_scopes = scope）。
> 卡正文格式固定：`owner / scope / depends / 背景 / 验收 / 证据`。
> 状态机：`pending → in_progress → review → done`，`review` 只有 reviewer 能签。
> 单卡上限：≤ 40 步、≤ 100k tokens；超了交半成品 + handoff。

角色代号见主方案 §5.3：**L** lead、**A** canvas-dev、**B** control-dev、**C** bridge-dev、**D** ros-dev、**E** ir-dev、**R** reviewer、**Q** e2e-runner。

---

## M0 环境与骨架（半天，目标是"能跑起来"）

### T-001 仓库初始化与工程基线 ✅ 已完成
- owner: L ｜ scope: `/`（根配置）、`.npmrc`、`.gitignore`、`package.json`、`tsconfig.base.json`
- depends: —
- 背景：空目录起步，pnpm workspace 三段（apps/web、packages/ir、ros2 不进 workspace）。
- 验收：
  - [ ] `git init` + `.gitignore`（node_modules、.npm-cache、dist、test-results）
  - [ ] `.npmrc`：npmmirror + 仓库内 cache（解决 `~/.npm/_cacache` EACCES）
  - [ ] `pnpm -v`、`pnpm install` 退出码 0
  - [ ] `pnpm check` 脚本存在（tsc --noEmit + eslint + vitest --run）
- 证据：命令 + 退出码

### T-002 前端骨架跑通 ✅ 已完成（Vite 7 + React 19，build 退出码 0）
- owner: A ｜ scope: `apps/web/**`
- depends: T-001
- 验收：Vite + React 19 + TS strict；空白页面 200；`pnpm dev` 一条命令起；无 any。
- 证据：dev server 日志 + 访问截图

### T-003 Rete 画布最小可用 ✅ 已完成（apps/web/src/rete/editor.ts）
- owner: A ｜ scope: `apps/web/src/editor/**`
- depends: T-002
- 验收：拖拽建节点、拖端口连线、框选、删除；`ReactPlugin({ createRoot })`；关闭页面无 socket 泄漏警告。
- 证据：截图 + console 无 error

### T-004 IR v1 类型与 zod ✅ 已完成（version=1，ROS 参数类型，5 例测试）
- owner: E ｜ scope: `packages/ir/**`
- depends: T-001
- 验收：`GraphIR`/`NodeIR`/`ParamBinding` 与主方案 §2.4 一致；`parseGraph` 对 3 个坏样例报错；vitest ≥ 8 例。
- 证据：`pnpm -F @rosui/ir test` 输出

### T-005 rosbridge 安装与连通 ✅ 已完成（无 root 解包，scripts/fetch-rosbridge.sh + ros-up.sh，9090 实测可连）
- owner: C ｜ scope: `scripts/ros-up.sh`
- depends: T-001
- 背景：`ros-jazzy-rosbridge-suite` 2.7.1 未装，需一次 sudo 批准。
- 验收：`ros2 launch rosbridge_server rosbridge_websocket_launch.xml` 起 9090；`wss`/`ws` 握手成功；`scripts/ros-up.sh` 幂等（已起则跳过）。
- 证据：launch 日志 + ws 连接截图

### T-006 RosClient 连接层（无 UI）✅ 已完成（apps/web/src/ros/，7 例单测 + dev-probe 真机联调 PASS）
- owner: C ｜ scope: `apps/web/src/ros/**`
- depends: T-005
- 验收：连接/断开/重连（指数退避）；`getParam/setParam/subscribeParamEvents` 三个方法；断线时调用方收到 `disconnected` 状态；单测用 mock ws。
- 证据：单测 + 手动断网恢复录屏

### T-007 demo 参数节点 ✅ 已完成（ros2/rosui_demo，证据 docs/artifacts/T-007-param-validation.txt）
- owner: D ｜ scope: `ros2/rosui_demo/**`
- depends: T-005
- 验收：节点声明 `gain`(double,0..10)、`enabled`(bool)、`mode`(string enum)、`pose`(Pose)；`add_on_set_parameters_callback` 做范围校验；非法值被拒并回 reason。
- 证据：`ros2 param set` 成功/失败两例输出

### T-008 e2e 骨架 ✅ 已完成（Playwright 4 例：C1/C2/C2b + 冒烟） ⏳ 未开始（无 Playwright 浏览器）
- owner: Q ｜ scope: `e2e/**`、`scripts/demo.sh`
- depends: T-002
- 验收：Playwright 起前端 + 断言标题；失败自动截图到 `e2e/artifacts/`；`pnpm e2e` 一条命令。
- 证据：一次通过 + 一次故意失败的产物目录

---

## M1 内联控件与显隐联动（核心体验，1~2 天）

### T-009 节点/端口注册表
- owner: A ｜ scope: `apps/web/src/editor/registry.ts`
- depends: T-003, T-004
- 验收：节点类型 → 端口定义 + 默认 widget 的映射；新增一种节点只改注册表；未知类型降级为红色占位节点。
- 证据：单测 3 例

### T-010 数字内联控件（C1）✅ 已完成（input.addControl + change 回调）
- owner: B ｜ scope: `apps/web/src/controls/number.tsx`
- depends: T-009
- 验收：`input.addControl(new InputControl('number',{initial, change}))`；未连线时行内可编辑并写回 IR；`pnpm check` 0。
- 证据：截图 + 单测

### T-011 控件-类型映射表 ✅ 已完成（number/text/select/boolean 四类，5 种节点）
- owner: B ｜ scope: `apps/web/src/controls/map.ts`
- depends: T-010
- 验收：§2.6 表逐行有实现或明确 `todo`；double/integer/bool/string/select 全覆盖；未知类型走 JSON 兜底。
- 证据：单测逐类型断言

### T-012 连线隐藏 / 断线恢复（C2）✅ 已完成（AreaExtensions.showInputControl）
- owner: B ｜ scope: `apps/web/src/controls/linkage.ts`
- depends: T-010
- 背景：优先用 `AreaExtensions.showInputControl(area)`；需要副作用时再自己挂 `connectioncreated/removed`。
- 验收：连线后控件 100ms 内隐藏、label 出现；断线 300ms 内恢复；多连接端口不误判；`area.update('node', id)`。
- 证据：before/after 截图 + e2e 用例

### T-013 控件交互防冲突 ✅ 已完成（Drag.useNoDrag + capture 拦截）
- owner: B ｜ scope: `apps/web/src/controls/**`
- depends: T-012
- 验收：控件内点击不拖节点（`Drag.useNoDrag`）；输入框内空格/方向键不驱动画布；文本可选中（`user-select: all`）。
- 证据：录屏 3 例

### T-014 守卫与校验 ✅ 已完成（越界/NaN/空串/非法枚举不写 IR）
- owner: B ｜ scope: `apps/web/src/controls/validate.ts`
- depends: T-011
- 验收：NaN/越界/空串被拦并给 inline 错误；不合法值不发 `setParam`；zod schema 与 IR 同源。
- 证据：单测 + 截图

### T-015 评审卡：M1 全量
- owner: R ｜ scope: 只读
- depends: T-012, T-013, T-014
- 验收：按 §6.3 八问逐条给结论；verdict ∈ {approve, request-changes, block}；问题按 P0/P1/P2 分级。
- 证据：`docs/reviews/M1-review.md`

---

## M2 运行时参数绑定（对标 rqt_reconfigure）✅ 已完成

> 落地形态与初稿不同：没有做「static/runtime 切换开关」，而是**按绑定表默认绑定**（Gain/Switch/Mode 三个节点），Threshold 故意不绑定作对照。ADR-006 的「断连只读」也在实现后改成「断连不锁控件、只停止下发」。

### T-016 参数绑定 UI + 绑定表 ✅ 已完成（apps/web/src/binding/{bindings,controlAdapter,controlState}.ts）
- owner: B ｜ scope: `apps/web/src/binding/**`、`apps/web/src/App.tsx`
- depends: T-006, T-011
- 验收：工具栏（URL/连接/断开/状态胶囊/toast）；绑定表 `Gain.gain→/rosui_demo:gain`、`Switch.enabled→enabled`、`Mode.mode→mode`，`Threshold.value` 不绑定；单测覆盖类型匹配与未绑定路径。
- 证据：`e2e/binding.spec.ts` 第 1 条（连上后控件显示节点当前值）。

### T-017 双向同步与回声抑制 ✅ 已完成（apps/web/src/binding/useParamBinding.ts）
- owner: C ｜ scope: `apps/web/src/binding/useParamBinding.ts`
- depends: T-016, T-007
- 验收：UI 改 → 节点变；外部 `ros2 param set` → UI 变；自身写入 2s 同值回声被吞；订阅后 300ms 首帧丢弃；失败回滚 + toast。
- 证据：`e2e/binding.spec.ts` 第 2/4 条，`useParamBinding.test.ts` 6 例。

### T-018 断线重连与状态机 ✅ 已完成
- owner: C ｜ scope: `apps/web/src/ros/client.ts`、`apps/web/src/binding/useParamBinding.ts`
- depends: T-017
- 验收：指数退避重连（500ms→10s）+ 代际号；重连后重订阅并重拉全量；**断线不锁控件**，只停下发（离线可编辑，见 ADR-006 补记）。
- 证据：`e2e/binding.spec.ts` 第 5 条；`RosClient` 单测 7 例。

### T-019 一键演示环境 ✅ 已完成（scripts/demo-stack.sh [--check]）
- owner: Q ｜ scope: `scripts/`、`docs/handoff/`
- depends: T-007, T-018
- 验收：一条命令起 rosbridge + demo 节点，`--check` 自检参数读写与校验拒绝；e2e 复用同一脚本（`e2e/demo-stack.ts`）。
- 证据：`/tmp/roslog/` 日志 + `--check` 退出码 0。

### T-020 评审卡：M2 全量 + 反馈归档
- owner: R ｜ scope: `docs/reviews/`、`docs/feedback/`
- depends: T-017, T-018, T-019
- 验收：八问结论；反馈表 ≥ 5 条；每条转成新卡或明确关闭理由。
- 状态：独立评审已跑（m2-reviewer），结论见 `docs/reviews/M2-review.md`。

---

## M3 复杂控件（Pose + double_array 双向绑定）

### T-021 Pose 控件 ✅ 已完成
- owner: D ｜ scope: `apps/web/src/controls/model.ts`、`apps/web/src/controls/react.tsx`、`apps/web/src/styles.css`
- 验收：7 字段 DOM 表单（x/y/z/qx/qy/qz/qw），逐字段 blur/Enter 校验（有限数字），`data-testid="pose-field"` + `aria-label`，错误边框/文案复用现有样式；不冒泡画布拖拽/键盘事件。

### T-022 数组参数双向绑定 ✅ 已完成
- owner: D ｜ scope: `apps/web/src/rete/nodes.ts`、`apps/web/src/binding/bindings.ts`、`apps/web/src/binding/controlAdapter.ts`、`apps/web/src/ros/protocol.ts`、`apps/web/src/App.tsx`、`packages/ir/src/index.ts`
- 验收：`Pose:pose → /rosui_demo:pose (double_array)`；UI 写值与 `ros2 param set` 外部事件双向同步；数组值不再被 `guardedChange` 过滤；`encodeParamValue` 数值数组整数项补 `.0` 保持 double_array 语义（rclpy YAML 推断）。

### T-023 M3 e2e ✅ 已完成
- owner: D ｜ scope: `e2e/m3-pose.spec.ts`
- 验收：真 ROS 栈下 `+ Pose` 出现 7 字段且等于当前 pose；改 x=4.5 → `ros2 param get` 精确匹配；外部 set → UI 2s 内同步。3 条 serial，90s 超时。

---

## M4 运行时绑定 / Inspector / Script（PR #2）

### T-024 参数浏览器（运行期发现 + 绑定）✅ 已完成
- owner: D ｜ scope: `apps/web/src/ParamBrowser.tsx`、`apps/web/src/binding/bindings.ts`
- 验收：连上后列出 `<node>:<param>`，可按名字过滤；运行中新 declare 的参数出现在列表里（`/parameter_events` 的 `new_parameters` 驱动）；点「绑定」把选中端口改成 runtime 绑定，类型不兼容时拒绝并 toast。

### T-025 Inspector 节点 ✅ 已完成
- owner: D ｜ scope: `apps/web/src/rete/nodeRenderers.tsx`、`apps/web/src/styles.css`
- 验收：列出所有已绑定端口的实时值；面板内滚轮只滚面板（不缩放画布）。

### T-026 Script 节点（Worker 执行）✅ 已完成
- owner: D ｜ scope: `apps/web/src/rete/scriptRunner.ts`、`apps/web/src/rete/script.worker.ts`、`apps/web/src/rete/nodes.ts`、`apps/web/src/rete/nodeRenderers.tsx`
- 验收：节点内 textarea 编辑 JS，blur/Ctrl+Enter 执行；`while(true){}` 在 50ms 被 terminate、页面仍可交互；Worker 复用（同一 factory 只创建一个），超时后重建；结果只接受有限数字/字符串。

### T-027 M4 e2e 与门禁 ✅ 已完成
- owner: Q ｜ scope: `e2e/`
- 验收：真 ROS 栈下覆盖运行时绑定、动态新增节点、解绑、参数发现、Inspector、Script；全量 `playwright test` 31 passed，连跑两轮稳定；`build`/`check`/`vitest` 全绿。

### T-028 M4 评审闭环 ✅ 已完成
- owner: R ｜ scope: `docs/reviews/M4-review.md`
- 验收：首轮 6 项 + 二轮 2 项全部处置，结论与证据写回评审文件；门禁数字更新为 31 e2e。

### T-029 第二轮稳定性与遗留项 ✅ 已完成
- owner: L/D ｜ scope: `apps/web/src/{binding,controls,rete}/**`、`e2e/**`、`packages/ir/src/index.ts`
- 验收：参数浏览器改默认收起 + 展开懒加载（4 并发 + 退避重试）；绑定层补 warmup 权威补拉、订阅后 300ms 对账、5s 周期对账；动态节点注册绑定层 + `bind()` 返回 boolean 回滚；Pose 字段改 `text/inputMode` + `key={label}` + 7 元兜底；IR 数组项 `.finite()`；`playwright` 31 passed 连续 3 轮。

## M5 打磨与验收

### T-030 图保存 / 加载 `.rosui.json` ✅ 已完成
- owner: D ｜ scope: `apps/web/src/rete/serialize.ts`、`apps/web/src/rete/editor.ts`、`apps/web/src/App.tsx`、`e2e/save-load.spec.ts`
- 验收：工具栏「保存」下载 GraphIR v1（节点/位置/控件值/绑定模式/连线）；「加载」经 `parseGraph` 校验后还原画布并可继续编辑；非法文件 toast 报错且不破坏当前画布；e2e 覆盖「建图→保存→刷新→加载→值/连线一致」。已知限制：Script 的 `x` 只恢复 `code`（M5 验收按此口径）。
- 落地：`apps/web/src/rete/serialize.ts`（`kindForType`/`serializeGraph`/`loadGraph`）、`nodes.ts` 的 `applyParamBinding`、`App.tsx` 保存/加载按钮与动态注册清理、`e2e/save-load.spec.ts`、ADR-007。
- 二轮评审处置（PR #3 R2）：P1-A `restoreGraphBindings(result)` 让成功/回滚路径都 `clearDynamicRegistrations()` → `registerDynamic()` → 逐条 `bind()`；P2-A `loadToast(failedBindings, scriptCodeCount)` 合并「N 个运行期绑定未恢复」与「已加载脚本节点，运行前请确认来源」；P2-B 新增 `e2e/save-load-rollback.spec.ts`（DEV 钩子注入 `addConnection` 一次抛错 → 快照回滚，真 ROS 断言回滚后改 3.3 写回）；P2-E `playwright.config.ts` webServer 改 `cd apps/web && exec node ...vite.js`，避免 pnpm/sh PGID 分裂导致全量 e2e 后 CLI 不退出。逐条证据见 `docs/reviews/M5-review-round2.md`。

### T-031 LOD 混合渲染与 200 节点压测 ✅ 已完成
- owner: C ｜ scope: `apps/web/src/rete/**`、`e2e/perf.spec.ts`、`e2e/lod.spec.ts`、`docs/artifacts/**`
- 验收：缩放 < 0.32 时节点内容降级为占位（控件不渲染）、> 0.38 恢复，中间区间保持原状态；占位节点**外框尺寸与 full 一致、input/output socket 中心偏移差 ≤2px**（`e2e/lod.spec.ts` 固化）；200 节点混合图（gain/pose/inspector/script + 149 连线）首帧对比为 placeholder < 0.85×full、拖动成本 ≤ full×1.2，数字记录到 `docs/reviews/M5-perf.md`。
- 落地：`rete/lod.ts`（`useSyncExternalStore` 广播 + 双阈值 hysteresis + 尺寸缓存）、`rete/LodNode.tsx`（占位节点复用 classic 布局类与几何常量、保留 socket、不卸载 NodeView、选中态同步）、`editor.ts` 的 rAF 节流 zoomed → LOD + render/noderesized 尺寸采样、生产 `addNode()` 路径与 DEV `addNodeKind`、`e2e/perf.spec.ts`（默认跳过，`ROSUI_PERF=1` 开启）、`e2e/lod.spec.ts`。实测 full 首帧 743.8ms / placeholder 370.9ms，拖动均 ~16.2ms/帧。
- 二轮评审处置（PR #4 R2）：P1-B placeholder 不再回写尺寸缓存 + `TYPE_SIZES` 按类型兜底（Pose 180×144 等）；P2-C 真实点击 `nodepicked` → DOM `selected`/`data-selected`，不依赖 `node.selected`；P2-D perf 拖动改 `performance.now()` 包裹 `area.translate` 的同步工作量；P2-E `playwright.config.ts` webServer 改 `cd apps/web && exec node ...vite.js`，避免 pnpm/sh PGID 分裂导致全量 e2e 后 CLI 不退出。

### T-032 撤销 / 重做 + 复制粘贴 ✅ 已完成
- owner: A ｜ scope: `apps/web/src/rete/editor.ts`、`apps/web/src/rete/history.ts`、`apps/web/src/App.tsx`、`apps/web/src/binding/useParamBinding.ts`、`e2e/undo-copy-paste.spec.ts`
- 验收：节点增删、连线、控件值修改可撤销/重做（Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y），栈深 100；Ctrl/Cmd 多选后复制粘贴生成新 id、位置 `+40/+40`、保留值与内部连线，不复制 ROS 运行期绑定。
- 落地：`apps/web/src/rete/history.ts` 纯 GraphIR 快照栈（100）+ `createClipboard/pasteGraph`；`editor.ts` 选中集合 `Set<string>`、placeholder DOM 同步与 render 热路径 O(1) 选中标记；`App.tsx` 80ms 自动提交合并、静默恢复、串行队列、6 个 DEV 验收 API 与快捷键；自动 commit 不刷新 CurrentIR 以避免 200 节点批量建图时 LOD 首帧回归；`useParamBinding.dismissToast()` 清静默恢复前残留 ROS toast。`e2e/undo-copy-paste.spec.ts` 4 条真键盘用例 + `apps/web/src/rete/history.test.ts` 9 例纯函数单测。
- 反馈闭环：独立复核「无 P0/P1」；3 条 P2 已修/记录——pending 80ms commit 在 undo/redo/paste 前定稿，恢复失败不推进历史栈，静默恢复清 `binding.toast`；仅剩「中途 loadGraph 失败画布可能部分重建」「Ctrl+C 未入串行队列」「快速 undo/redo 用例未锁 position」为低风险 P2。
- 门禁：build/check 0、vitest 61、全量 e2e 50 passed + 2 skipped `EXIT=0`、focused T-032 e2e 4 passed、`ROSUI_PERF=1` 2 passed、AC-5 脚本与 `e2e:shots` 通过（最终数字见 `docs/reviews/M5-t032-acceptance.md`）。

### T-033 错误 toast 统一 + AC-1..5 逐条验收 ✅ 已完成
- owner: R/Q ｜ scope: `apps/web/src/**`、`e2e/*`、`docs/reviews/M5-acceptance.md`
- 落地：`apps/web/src/toast.ts` 的 `formatFailure({kind,param,reason})`（connect/load/bind/write/type/validate）+ App 10 处 `setLocalToast` 统一走 `pushToast`；`ParamBrowser.onTypeReject(reason, param?)` 与 `useParamBinding` 三处 `onError` 补 `${nodeType}.${portKey}`；保留 `binding.toast || localToast`、`data-testid="ros-toast"`、8s timer 与内联 `control-error`/`script-error`/`param-error`。
- AC-1..5：新增 `e2e/ac-acceptance.spec.ts`（AC-1 真 ROS + IR 同用例闭环、AC-4 杀 rosbridge 状态轨迹 + `connected:reconnected` 可观测）、`e2e/capture-ac.mjs`（AC-5 100 节点 longtask 0.0ms）；AC-2 复用 `m1-connected.png` / `m1-disconnected.png` 与既有 C2/C2b 用例；AC-3 两处阈值收紧到 1s。逐条映射、门禁数字与缺口修复见 `docs/reviews/M5-acceptance.md`。
- 反馈闭环：AC-4 预警的 stale connected 缺口已补 `apps/web/src/ros/RosClient.ts` `transport.on('close', () => this.handleTransportClose(generation))` + `App.tsx` `data-detail` + `RosClient.test.ts` 新单测，未弱化验收口径。
- 门禁：build/check 0、vitest 52、全量 e2e 46 passed + 2 skipped `EXIT=0`、`ROSUI_PERF=1` 2 passed、AC-5 脚本 `EXIT=0`（perf 浮点边界加 1e-6 容差后复跑通过）。

### T-034 M6 Phase 1 UI Shell ✅ 已完成
- owner: A ｜ scope: `apps/web/src/ui/**`、`apps/web/src/App.tsx`、`apps/web/src/styles.css`、`apps/web/src/binding/useParamBinding.ts`、`e2e/workspace-shell.spec.ts`
- 落地：AppShell/Explorer/EditorTabs/BottomPanel/StatusBar + Inspector；保留 toolbar、history、save/load、快捷键、binding 与初始 5 节点 + 1 连线；`.editor-pane-graph { display:flex }` 修复画布高度 0 的点击命中；IR 从 overlay 移到 Inspector；`useParamBinding` 增加 `lastKnownGoodAtRequest` 初值覆盖竞态守卫。
- 验收：58 条 e2e / 56 passed + 2 skipped（perf 默认跳过，2.3m，E2E=0）；`workspace-shell` 4/4、controls 9/9；`ROSUI_PERF=1` 2 passed（full 724.9ms / placeholder 280.2ms）；build/check/vitest 65/diff 全 0。
- 审查：独立只读 review 无 P0/P1；P2-1/P2-2/P2-3 已处置（IR tab note/ARIA/视口高度），P2-4 已补单测，P2-5 留 Phase 2；`e2e/demo-stack.ts` 补 `ensureRosapi()` 修 AC-4 后 rosapi 复用 flake；详见 `docs/reviews/M6-phase1-acceptance.md`。
- 后续：D2/D8 默认解释待用户确认；Phase 2 接 workspace agent、真实文件树与参数/驱动/话题 introspection。

### T-035 M6 Phase 2-M1 工作区 / 只读 agent / 参数源 ✅ 已完成（PR #8 已合并 edc1c32）
- owner: WS-A/WS-B/WS-C/WS-D ｜ scope: `services/rosui-agent/**`、`apps/web/src/services/agentClient.ts`、`apps/web/src/workspace/**`、`apps/web/src/paramNodes/**`、`apps/web/src/rete/{nodes,nodeRenderers,LodNode,serialize}.ts`、`apps/web/src/ui/{Explorer,BottomPanel,StatusBar}.tsx`、`apps/web/src/App.tsx` workspace 集成、`e2e/m6-{workspace,param-nodes,param-open}.spec.ts`、`e2e/fixtures/**`
- 分支/状态：**PR #8 已合并 edc1c32（2026-12-03）**：普通 merge，state=`MERGED`，mergedAt=`2026-12-03T01:25:09Z`，mergeCommit=`edc1c32eb21e9876623f4173b839ea7c5c36f45b`；远端 main=head=`edc1c32`。`96ba170` 当时独立复审与组合门禁为历史（数字见下），后续两轮 review 全部 P2 见 T-036；契约 `docs/M6-phase2-contract.md`（`M1 / protocol 1` 不变）。
- 背景：Phase 1 Explorer 是静态三根占位；Phase 2-M1 落地通用工作区 + `.rosui` 工程/sidecar + 本机只读 agent（loopback 8787 + local token）+ 参数节点 VSCode 打开（默认 dry-run）。非范围：Tauri/Electron、真 colcon/launch/RViz/Gazebo/进程管理、ROSWORK 写入、节点内 YAML 写回（M2 `WRITE_DISABLED`）、runtime `set_param`、watcher/SSE/WebSocket、Monaco/CodeMirror。
- 验收（历史：组合门禁 `pr8-gate-final2` + `pr8-gate-final3` 隔离 perf，当时 `GATE_PASS`，仅代表 `96ba170`）：`corepack pnpm build` exit 0（Vite `✓ built in 2.67s`）；`corepack pnpm check` exit 0（tsc 双包 + IR vitest 5/5）；vitest 17 files / 99 tests passed；`python3 -m py_compile` 7 文件 exit 0；`server.py --help` exit 0（未超时、未绑定端口）；Python agent 24 / project 23 / root discover 47 passed；默认全量 e2e 67 tests / 65 passed + 2 skipped / 0 failed（3.3m，`E2E_DEFAULT_EXIT=0`）；隔离 perf `2 passed`（full 1485.8ms / placeholder 296.8ms，dragAvg 0.025/0.015）；`git diff --check` 0；`PORTS_CLOSED`、无真实 rosbridge/rosui_demo/vite/rosui-agent 残留。final2 紧随全量 e2e 的 perf dragAvg 时序离群已由 triage + 隔离复跑闭合，未改断言/阈值/产品。
- 证据：逐项交付/门禁/e2e 修复摘要/风险与审查状态见 `docs/reviews/M6-phase2-m1-acceptance.md`；`96ba170` 当时独立复审 `pr8-reviewer-final` 增量终审结论为**可发布，无新 P0/P1**，当时 P1-1..4/首轮 P2-1..8 闭合；`App.tsx` cleanup abort 默认 `recentController`、HTTP transport 本地 timeout/network/JSON parse → `BAD_REQUEST` envelope（M1 协议不变）、真实独立 `loadRecent` 刷新等低风险/内部复核项已列入本轮 P2 复核；`__pycache__/` 不提交；**PR #8 已合并 edc1c32（2026-12-03）**，合并后 M2 基线锁定为 `main@edc1c32`。

### T-036 PR #8 两轮 review P2 全量复核 ✅ 已完成（PR #8 已合并 edc1c32）
- 状态：✅ 已完成本轮 P2 全量复核，**PR #8 已合并 edc1c32（2026-12-03）**。两轮 review 全部 P2 已复核/修复，`p2-gate-final5` 组合 `GATE_PASS`；普通 merge 的 state=`MERGED`、mergedAt=`2026-12-03T01:25:09Z`、mergeCommit=`edc1c32eb21e9876623f4173b839ea7c5c36f45b`，远端 main=head=`edc1c32`。
- 复核来源：pull request review `6101196537` 首轮 P2-1..8（review 正文 `## P2` 8 个无编号 bullet 按出现顺序命名）+ `6126658884` 二轮 P2-1..7（`### 剩余 P2（不阻塞）` 7 个序号条目），两轮均无 inline comment；另含 lead 内部终审/审计低风险项（不计入 GitHub review ID）。逐条见 `docs/reviews/M6-phase2-m1-acceptance.md` §7。
- 修复分工与终审：frontend（`pr8-p2-frontend`）、Python（`pr8-p2-python`）、docs（`pr8-p2-docs`，仅文档写域），lead 负责门禁计划与终审；`p2-final-review` 静态终审「无 P0/P1，需门禁收尾」，`p2-gate` 与 `p2-gate-final4/final5` 已把门禁跑绿。
- `p2-gate-final5` 权威门禁（2026-12-02 22:23–22:26 CST，12 项串行 exit 0）：预检 branch `feat/m6-phase2-workspace-agent`、HEAD `96ba170…`、19 个 tracked 修改、`git diff --stat` = 19 files changed, 712 insertions(+), 48 deletions(-)；5180/9090/8787 无监听且无 vite/playwright/rosbridge/rosapi_node/rosui_demo/rosui_late 残留。`corepack pnpm build` exit 0（Vite v7.3.8，217 modules transformed，built in 1.07s）；`corepack pnpm check` exit 0（tsc apps/web + packages/ir、IR vitest 1 file / 5 tests）；全量 vitest exit 0（17 files / 107 tests passed，421ms）；Python agent 32 passed（6.591s）/ project 23 passed（0.117s）/ 全量 discover 55 passed（6.689s）；`python3 -m py_compile` 7 文件 exit 0；`server.py --help` exit 0（列出 `--allowed-root/--host/--port/--token/--workspaces-path/--project-base/--vscode-executable`）；默认全量 e2e `node node_modules/@playwright/test/cli.js test --workers=1` exit 0（67 tests → 65 passed + 2 skipped + 0 failed，2.1m；2 skipped 为 `e2e/perf.spec.ts:99`、`:129`，需 `ROSUI_PERF=1`）；隔离 perf `ROSUI_PERF=1 … e2e/perf.spec.ts` exit 0（2 passed (3.5s)，full `firstFrameMs=680.4 / dragAvg=0.015 / dragMax=0.0175`、placeholder `firstFrameMs=272.8 / dragAvg=0.0125 / dragMax=0.175`，`nodeCount=200 / connectionCount=149`）；收尾 `git diff --check` exit 0，status/diff --stat 与预检一致，端口/进程干净。同日 `p2-gate-final4`（加固前）亦全绿，e2e 67→65+2/0、2.1m，perf 2 passed，full 676.7 / placeholder 278.6，仅作耗时稳定性佐证，本轮权威以 final5 为准。
- e2e 栈加固：本轮 `e2e/demo-stack.ts` 的 `hasRosapi()` 从 `ros2 service list` 发现服务名改为真实 `ros2 service call /rosapi/get_param_names` 并校验 `GetParamNames_Response(names=[…])`（空数组也算就绪），所有 `ros2` CLI 与 `startRosapi()` 统一使用 vendor/prefix 的 `AMENT_PREFIX_PATH/PYTHONPATH/LD_LIBRARY_PATH`，单次探测 `timeout 5`、首轮预算 20s；闭合此前 `p2-gate-final2` 在 `e2e/m4-runtime-binding.spec.ts:101`、`e2e/save-load-rollback.spec.ts:157` 的 `param-row` 30s 不可见 flake（ROS 服务就绪时序，非产品回归）。
- 发布边界：__pycache__ 不提交；**PR #8 已合并 edc1c32（2026-12-03）**（普通 merge，非 force-push）；合并后 M2 基线锁定为 `main@edc1c32`。
- 协议边界：`HttpAgentTransport` 的本地 timeout/network/JSON parse 失败继续返回 `BAD_REQUEST` envelope，不新增 `TIMEOUT`/`UNAVAILABLE` ErrorCode；不改 GraphIR/WorkspaceSnapshot 与 M2 路由字段（M1 协议不变）。

### T-037 M6 Phase 2-M2 参数写回 / 设置 / 轮询 watcher / 执行链 / protocol 2 ✅ 已完成并通过 m2-gate3（PR #9 已合并 8b12147（2026-12-03））
- owner: M2-S1..S6 ｜ scope: `services/rosui-agent/{param_write/**,execution/**,api/param_write_routes.py,api/execution_routes.py,server.py,tests/agent/test_yaml_rewrite.py,tests/agent/test_param_write_routes.py,tests/agent/test_execution_routes.py}`、`apps/web/src/{paramWrite/**,settings/**,execution/**,services/m2Client.ts,workspace/useParamWatcher.ts,agentClient.ts,paramNodes/**,workspace/store.ts}`、`e2e/{m6-param-write.spec.ts,m6-run.spec.ts}`、`scripts/roswork-smoke.py`、`docs/M6-phase2-protocol2.md`、`docs/reviews/M6-phase2-m2-acceptance.md`
- 分支/基线：`feat/m6-phase2-m2-full` 从 PR #8 合并后的 `main@edc1c32`（`edc1c32eb21e9876623f4173b839ea7c5c36f45b`）切出；M1/protocol 1 冻结不变，health 仍 `protocol:1/mode:'m1'`，不新增 ErrorCode；M2 新路由/设置/watcher 归 protocol 2 附录。
- 交付：S1 YAML 单键写回核心（标量/单行数组，拒绝 alias/merge/multiline/嵌套 map，备份+原子写，失败原文字节不变）；S2 `POST /api/param/write/preview`、`POST /api/param/write`（`data.protocol=2`，`dryRun` 默认 true、`allowWrite` 显式守卫）；S3 前端 diff 预览/逐项确认/可编辑新值/VSCode 打开（不内置大编辑器）与设置面板（localStorage `rosui.m2.settings.v1`：`allowProductionWrite=false`、`vscodeDryRun=true`、`watcherEnabled=false`、`watcherIntervalMs=1000` clamp 300–5000、`executionDryRun=true`）；S4 轮询 watcher 复用 `POST /api/workspace/scan`、去抖 250ms、无 SSE；S5 真执行链（build/launch/node/visualizer 固定模板，默认 dry-run，`allowExecute` 守卫，进程组 + `/proc` starttime 回收）；S6 ROSWORK 只读 smoke。
- 验收（`m2-gate3`，2026-12-03 10:21 CST，12 项串行 exit 0）：`corepack pnpm build` 0（Vite 229 modules，1.13s）；`corepack pnpm check` 0（IR 5/5）；全量 vitest 27 files / 147 tests passed；Python unittest agent 59 / project 23 / root 82 通过；`python3 -m py_compile` 12 个新增/改动 py exit 0；`server.py --help` 0；默认全量 e2e 73 tests → 71 passed + 2 skipped + 0 failed（2.1m）；隔离 perf 2 passed（full firstFrame 671.9ms / placeholder 280.3ms，dragAvg 0.015/0.0125，200 节点 / 149 连线）；`git diff --check` 0；5180/9090/8787 无监听、无残留进程。M2 三个 spec：`m6-param-open` 2/2、`m6-param-write` 3/3、`m6-run` 3/3。
- 证据：逐项交付/协议边界/门禁表/测试计数/安全与隔离边界/只读 smoke/风险与未做项见 `docs/reviews/M6-phase2-m2-acceptance.md`；只读 smoke 另见 `docs/reviews/M6-phase2-m2-roswork-smoke.md`：`timeout 300 python3 scripts/roswork-smoke.py --root /home/ddyyxx/ROSWORK` exit 0，packages 68、launchFiles 26、parameterFiles 269、paramSources 9159、diagnostics 0、indexedFiles 363、scanSeconds 0.495，前后 19 个样本 mtime/size 不变，未写任何源文件。
- 风险/边界：真执行默认 dry-run，未在 e2e 真跑 colcon/launch；进程注册表仅内存态；生产写回默认关闭，打开后仍需 UI 逐项确认；所有写回测试只用 tempfile，ROSWORK 只读；M1/protocol 1 冻结不变，不新增 ErrorCode。
- 发布方式：**PR #9 已合并 8b12147（2026-12-03）**（mergeCommit `8b121479f066c0242b145b4766eb5c3052e9f162`，base `main`）；M1/protocol 1 与 M2/protocol 2 冻结不变。

### T-039 M6 Phase 4 一键 Build/Run / Visualizer / 每节点启动 / protocol 4 ✅ 已完成并通过 p4-gate7（PR #15 已合并 9f99fec、review 修复代码 head 384a211，不 merge 阶段已结束）
- owner: Phase 4 S1..S6 ｜ scope: `apps/web/src/execution/**`（RunPanel/model/测试）、`apps/web/src/services/m2Client.ts`、`apps/web/src/App.tsx`（`toolbar-run`）、`services/rosui-agent/api/execution_routes.py`、`services/rosui-agent/execution/{process,templates}.py`、`e2e/{m6-run,m6-nodes,binding}.spec.ts`、issues #11–#14 相关 `services/rosui-agent/api/v3_routes.py`、`scanner/topic_scanner.py`、`docs/M6-phase3-protocol3.md`、`docs/reviews/M6-phase3-acceptance.md`；文档 `docs/M6-phase4-plan.md`、`docs/M6-phase4-protocol4.md`、`docs/reviews/M6-phase4-acceptance.md`、`README.md`
- 基线：**PR #10 已合并**（mergeCommit `fdc09f0ae584e4ee53032bf0a430c268899bb452`，短 `fdc09f0`，`main@fdc09f0`）；分支 `feat/m6-phase4-run`；M1/protocol 1、M2/protocol 2、M3/protocol 3 冻结不变。
- 交付：一键 Build/Run（RunPanel + 工具栏 `toolbar-run`）、Visualizer RViz/Gazebo/None（`none` 空 argv + warning、start 拒绝）、每节点 dry-run 启动入口（DriverNode 卡片 `driver-start` 只走 plan）、进程 stdout/stderr ring buffer 日志（后端上限 2000 行、前端仅展示最近 500 行 `LOG_DISPLAY_LIMIT` + UI `run-log-limit`/`run-log-truncated` 提示；`POST /api/execution/logs` 成功 `data.protocol=4`，body `{processId, after?}`，`lines`/`nextSeq`（下一条待分配序号）/`running`/`exitCode`/`truncated`；8192-byte 逐块读取单行截断、128 条历史进程淘汰（仅退出进程，淘汰后旧 `processId` 查日志 `NOT_FOUND`）、距底 ≤40px 自动跟随、`launchFile` 禁 `-` 开头为 PR #15 review 修复语义，**实现随 review 修复**）、显式确认 + 默认 dry-run、进程组 + starttime 回收；同步修复 #11/#12/#13/#14（v3 `file/read` 拒绝 root 内软链、FIFO `O_NONBLOCK` 快速失败、`O_NOFOLLOW`/`fstat`/1MB；topic scan 总预算 10s/剩余超时；Phase 3 文档 HEAD/加固语义；+Topic 循环与畸形 `.rosui.json` **降级渲染**（非硬拒绝）e2e 覆盖）。
- 验收（`p4-gate5`，2026-12-09 16:46–16:49 CST，12 项串行 exit 0，门禁执行 HEAD `f235161`；当前 PR #15 已合并 9f99fec，review 修复代码 head 384a211）：build 0（Vite 241 modules，1.14s）；check 0（IR 5/5）；vitest 34 files / 200 tests；Python 101 passed + 1 skipped (agent) / 23 / 124 passed + 1 skipped (root)；`python3 -m py_compile` 5；`server.py --help` 0；默认全量 e2e 84 tests（历史，82 通过 + 2 skipped + 0 failed，136s / 2.3m）；binding/m6-run/m6-nodes/lod/workspace-shell/m4-inspector 全绿；隔离 perf 2 passed（full 660.2ms / placeholder 273.2ms，dragAvg 0.0125/0.010）；`git diff --check` 0；端口/进程干净；初始 5 节点/1 连线。历史 `p4-gate3`（HEAD `fdc09f0`）仅作基线。
- 验收（`p4-gate6` 历史基线（非当前权威），2026-12-09 17:51–17:55 CST，12 项串行 exit 0，Phase 4 review 前 head（省略哈希））：build 0（Vite 241 modules，1.13s）；check 0（IR 5/5）；vitest 34 files / 203 tests；Python 102 passed + 1 skipped (agent) / 23 / 125 passed + 1 skipped (root)；`python3 -m py_compile` 45 个 tracked py 全通过（本次改动 2 个）；`server.py --help` 0；默认全量 e2e 总数 86（84 passed + 2 skipped + 0 failed，143s / 2.4m；Phase 5 新增用例另计）；binding/m6-run/m6-nodes/lod/workspace-shell/m4-inspector 全绿；隔离 perf 2 passed（full 668.2ms / placeholder 262.8ms）；`git diff --check` 0；端口/进程干净；初始 5 节点 / 1 连线。
- 验收（`p4-gate7` 当前权威，2026-12-09 18:06–18:14 CST，12 项串行 exit 0）：默认全量 e2e 86 tests → 84 passed + 2 skipped + 0 failed（Phase 5 新增用例另计）；隔离 perf 约 650–700ms / 270–300ms（测量时点 2026-12-09T18:20 CST，保留 `<0.85×full` 阈值结论）；其余门禁数字见 `docs/reviews/M6-phase4-acceptance.md`。
- 协议边界：M2 的 plan/start/stop/processes 仍 `data.protocol=2`；仅 `/api/execution/logs` 成功响应升级为 `protocol: 4`；M1/protocol 1、M2/protocol 2、M3/protocol 3 冻结不变；不新增 ErrorCode；不写 ROSWORK。
- 风险/边界：日志 ring buffer 仅内存、后端上限 2000 行、前端展示 500 行（`LOG_DISPLAY_LIMIT` + `run-log-limit`/`run-log-truncated` 提示）；8192-byte 逐块读取单行截断、128 条历史进程淘汰（仅退出进程，淘汰后旧 `processId` 查日志 `NOT_FOUND`）、距底 ≤40px 自动跟随为 review 修复语义，**实现随 review 修复**；真执行默认 dry-run，未真跑 colcon/launch；per-node Stop 仍走 RunPanel（卡片 start 为 dry-run plan 入口）；product “用户已编辑时忽略迟到 init” 为另行评估项。
- 本轮遗留 P2（第二轮 review）：rviz/gazebo e2e 已覆盖（task-68 完成，`m6-run.spec.ts` 断言 rviz/gazebo plan argv；为 mock-only，非真启动 RViz/Gazebo）；跨进程日志隔离 e2e 未做（仅有单测）；true colcon smoke 未做（仍仅 dry-run plan）；日志单行瞬时读取已改为 8192-byte 逐块 `read1` 读取（task-67 单测已补齐并通过 p4-gate6 验证）。
- 发布方式：**Phase 4 PR #15 已合并**（merge commit `9f99fecfec3a1ed9af862e5b887175b739465e67`，短 `9f99fec`；review 修复代码 head `384a211`），交用户审、**不 merge 阶段已结束**。

### T-040 M6 Phase 5 最终审查 / 验收 ✅ 已完成（Phase 5 PR #19 已合并，最终交付 head `1894626`、合并提交 `e37b96f`；权威门禁 p5-gate2）
- owner: Phase 5 最终审查 ｜ scope: `docs/reviews/M6-final-review.md`、`docs/reviews/M6-acceptance.md`、`README.md`、`docs/backlog.md`（仅文档；代码/测试修复由 Phase 5 PR 其他任务承载）
- 基线：分支 `feat/m6-phase5-review`，`main@9f99fec`（PR #15 merge commit `9f99fecfec3a1ed9af862e5b887175b739465e67`）；Phase 5 PR #19 已合并，最终交付 head `1894626`、合并提交 `e37b96f`（`main@e37b96f`）；不 commit / 不 push。
- 交付：四视角（UI/产品、ROS/安全、协议/契约、测试/e2e）终审 PASS（无 P0/P1，残余 P2 不阻塞）；M6-AC-1..10 逐项 PASS/PARTIAL/NOT_RUN + 证据；D1/D3/D4/D5/D6/D7/D9 已接受，D2/D8 采用默认并标注待用户最终确认；AC-4/8/9 真机部分 NOT_RUN（未获当前对话明确真编译/真启动授权，按 D9 结项）。
- 验收（`p5-gate2`，2026-12-09 18:59 CST 起，12 项验收全绿；预检/收尾脚本聚合 exit 1 系自检误判，事实均复核通过；当时执行 HEAD 为 Phase 5 交付链，最终交付 head `1894626`、合并提交 `e37b96f`）：build 0（Vite 241 modules，1.17s）；check 0（IR 5/5）；vitest 34 files / 207 tests；Python agent 104（103 passed + 1 skipped）/ 23 / root 127（126 passed + 1 skipped）；py_compile 45 个 services/rosui-agent py 全通过（全仓 tracked 52）；默认全量 e2e 90 → 88 passed + 2 skipped + 0 failed（2.4m / 142s）；m6-run 12/12、binding 5/5、m6-nodes 7/7、lod 5/5、workspace-shell 4/4、m4-inspector 1/1；隔离 perf 2 passed（full 672.9ms / placeholder 267.5ms，dragAvg 0.0125）；`git diff --check` 0；tracked pyc = 0；端口/进程干净；初始 5 节点/1 连线。`p5-gate`（2026-12-09 18:37–18:42 CST，HEAD `9f99fec`）作为历史基线保留。
- Issue 状态：#11–#14 已关闭（PR #15 修复）；#16（日志跟随生命周期）、#17（文档门禁口径/grep P1，已由 p5-fix-docs-grep 修复）、#18（日志上限/跟随 e2e 与 truncated 语义）由 Phase 5 PR 修复。
- 证据：[`docs/reviews/M6-final-review.md`](reviews/M6-final-review.md)（四视角/无 P0/P1/残余 P2/issue 映射）、[`docs/reviews/M6-acceptance.md`](reviews/M6-acceptance.md)（AC-1..10 逐项结论/证据、D1–D9 定稿、issue 状态）。
- 风险/边界（六条，与 `M6-final-review.md` §4 一致）：真编译/真启动与真实 ROSWORK smoke 未跑；per-node Stop 仍走 RunPanel；跨进程日志 e2e 仅单测；日志内存 ring buffer（后端 2000 行、前端 500 行，不持久化）；e2e 全部 mock/dry-run，真链路无证据（假绿风险，呼应 AC-4/8/9 NOT_RUN）。
- 发布方式：Phase 5 PR #19 已合并（最终交付 head `1894626`，合并提交 `e37b96f`）；未经当前对话明确授权不 commit / 不 push。

### T-041 M6 Phase 6 归档收尾 / issue #20 文档口径与 Phase 6 计划验收 🟡 进行中（PR #21 已创建，head `f51e96a`，OPEN，不 merge；不 commit / 不 push）

- owner: p6-docs ｜ scope: 7 个文档（`README.md`、`docs/backlog.md`、`docs/M6-落地方案.md`、`docs/M6-phase6-plan.md`、`docs/reviews/M6-acceptance.md`、`docs/reviews/M6-final-review.md`、`docs/reviews/M6-phase6-acceptance.md`，含 2 新建）+ `apps/web/src/workspace/mockTransport.ts`、`apps/web/src/workspace/mockTransport.test.ts` 2 个 mock 文件，共 10 文件。
- 基线：`main@e37b96f`（PR #19 merge commit，最终交付 head `1894626`）；分支 `feat/m6-phase6-archive`；Phase 6 PR #21 已创建（head `f51e96a`，OPEN，不 merge）。
- 范围：修 issue #20 文档项（Phase 5 权威口径（历史）改为 head `1894626` + 合并提交 `e37b96f`，残余 P2 改六条并与 final-review §4 对齐，删除无来源 perf 固定基准改阈值语义）；新建 Phase 6 计划与验收；README 补 Phase 6 状态与 PR #21 已创建（head `f51e96a`，OPEN，不 merge）。**无新功能**，不改产品协议 / 冻结契约，仅 mock 保真修复（issue #20），不 commit / 不 push。
- 门禁：issue #20 文档 grep（旧权威 HEAD 与无来源 perf 字面量）在 `README.md` / `docs` 零命中（exit 1）；`git diff --check` 0；Phase 6 组合门禁 `p6-gate`（2026-12-10 18:06 CST 起，工作树基于 `e37b96f`，提交后最终 head `f51e96a`；门禁在最终内容复跑，12 项 exit 0）：build 0（Vite 241 modules）；check 0（IR 5/5）；vitest 34 files / 207 tests；Python agent 104（103 passed + 1 skipped）/ project 23 / root 127（126 passed + 1 skipped）；py_compile 45 个 services/rosui-agent py 全通过（全仓 tracked 52）；默认 e2e 90 → 88 passed + 2 skipped + 0 failed（2.3m / 141s）；m6-run 12/12；隔离 perf 2 passed（full 679ms / placeholder 269.2ms）；`git diff --check` 0；tracked pyc=0；端口/进程干净；初始 5 节点/1 连线。Phase 6 PR #21 已创建（head `f51e96a`，OPEN，不 merge）。
- 风险与边界：AC-4/8/9 真机部分仍 NOT_RUN；mock/dry-run e2e 存在假绿风险；真编译 / 真启动 / 真实 ROSWORK smoke 未授权不执行。
- 证据：[`docs/M6-phase6-plan.md`](M6-phase6-plan.md)、[`docs/reviews/M6-phase6-acceptance.md`](reviews/M6-phase6-acceptance.md)。

### T-038 M6 Phase 3 三类小节点 / Inspector / Code Tab / protocol 3 ✅ 已完成并通过 p3-gate3（PR #10 已合并、不 merge 阶段已结束）
- owner: Phase 3 S1..S6 ｜ scope: `services/rosui-agent/api/v3_routes.py`、`scanner/{types,driver_scanner,topic_scanner}.py`、`tests/agent/{test_v3_routes,test_driver_scanner,test_topic_scanner}.py`、`server.py`（仅注册）；`apps/web/src/{services/m3Client.ts,workspace/dataStore.ts,inspector/InspectorPane.tsx,code/CodeView.tsx,topic/TopicGraphView.tsx,workspaceNodes/**,rete/nodes.ts,rete/nodeRenderers.tsx,rete/LodNode.tsx,ui/EditorTabs.tsx,App.tsx,styles.css}`；`e2e/{m6-nodes,lod,ac-acceptance}.spec.ts`、`e2e/demo-stack.ts`；`docs/M6-phase3-plan.md`、`docs/M6-phase3-protocol3.md`、`docs/reviews/M6-phase3-acceptance.md`
- 基线：PR #9 已合并，mergeCommit `8b121479f066c0242b145b4766eb5c3052e9f162`（base `main`，`main@8b12147`）；分支 `feat/m6-phase3-nodes`；`p3-gate3` 全程 HEAD 钉住 `8b12147`。
- 验收：AC-5/6/7 完成（参数树 ≥3 层、Inspector command/cwd/env/log、只读 Code Tab 带行号、Topic Graph QoS/流向边/不兼容警告）；protocol 3 三条路由 `/api/v3/drivers/scan`、`/api/v3/topics/scan`、`/api/v3/file/read` 成功 `data.protocol=3`，token 由 dispatch 校验；`file/read` 白名单/1MB/UTF-8/maxLines≤2000；初始画布仍 5 节点/1 连线；GraphIR v1 不变；不写 ROSWORK；e2e 默认 mock 或隔离 `ROS_DOMAIN_ID=42`。
- 证据（`p3-gate3`，2026-12-08 22:53 CST，12 项串行 exit 0）：build 0（Vite 241 modules，1.16s）；check 0（IR 5/5）；vitest 34 files / 189 tests；Python agent 83（skipped=1 opt-in ROS smoke）/ project 23 / root 106（skipped=1）；`python3 -m py_compile` 8 个新增/改动 py；`server.py --help` 0；默认全量 e2e 79 tests → 77 passed + 2 skipped + 0 failed（2.2m）；m6-nodes 5/5、lod 5/5、m4-runtime-binding 5/5、m4-param-browser 1/1；隔离 perf 2 passed（full 669.4ms / placeholder 299.4ms，dragAvg 0.0125/0.0125，200 节点/149 连线）；`git diff --check` 0；5180/9090/8787 无监听、无残留进程。LOD 实测 `TYPE_SIZES`：WorkspaceParam 448×254、WorkspaceDriver 180×243、WorkspaceTopic 250×218；k=1→0.2→1 socket 中心偏移 ≤2px。
- 边界/风险：`p3-review2` 可发布、无 P0/P1；低风险 P2：后端 scanner `ParamSourceRef` 尚未产出可选 `defaultValue`/`launchArg`（真实扫描回退显示当前值、无 launch_arg 标记），`ROS_DOMAIN_ID=42` 为 e2e 隔离域；协议字段定义未改，M1/M2 冻结不变。详见 `docs/reviews/M6-phase3-acceptance.md`。
- 发布方式：S1–S6 合成**单个 Phase 3 PR**，交用户审，**不 merge**；不写死尚未发生的 head hash，最终 head 以 PR `headRefOid` 为准。

## 依赖图（ASCII）

```
T-001 ─┬─ T-002 ── T-003 ── T-009 ── T-010 ─┬─ T-011 ── T-014
       │            │                       └─ T-012 ── T-013
       ├─ T-004 ────┘                                  │
       ├─ T-005 ─┬─ T-006 ── T-016 ── T-017 ─┬─ T-018 ── T-019
       │         └─ T-007 ───────────────────┘            │
       └─ T-002 ── T-008                                   └─ T-020
```
