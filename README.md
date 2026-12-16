# Origin_ROSUI

ROS 2 可视化节点编辑器 —— 目标：像 ComfyUI 一样在画布节点上直接编辑参数（真实 DOM 控件、连线即隐藏、可绑定运行时参数）。

当前状态：**Phase 6（归档收尾）进行中**：仅修 issue #20 文档口径、统一 mock 保真风险表述并补 Phase 6 计划/验收，不新增功能；Phase 5 PR #19 已合并，最终交付 head `1894626`、合并提交 `e37b96f`（`main@e37b96f`），Phase 6 PR #21 已创建（head `f51e96a`，OPEN，不 merge；**未经当前对话明确授权不 commit / push**）。计划与验收见 [`docs/M6-phase6-plan.md`](docs/M6-phase6-plan.md)、[`docs/reviews/M6-phase6-acceptance.md`](docs/reviews/M6-phase6-acceptance.md)。Phase 5（最终审查/验收）已完成：四视角终审 PASS（无 P0/P1，残余 P2 六条不阻塞，含 e2e 全 mock/dry-run 假绿风险），M6-AC-1..10 结论为 7 PASS + 3 PARTIAL（AC-4/8/9 真机部分 NOT_RUN，未获当前对话明确真编译/真启动授权）；issues #11–#14 已关闭，#16–#18 已随 Phase 5 PR #19 修复并合并（最终交付 head `1894626`，合并提交 `e37b96f`）。权威门禁 `p5-gate2`（2026-12-09 18:59 CST 起，12 项验收全绿；预检/收尾脚本聚合 exit 1 系自检误判，事实均复核通过；当时执行 HEAD 为 Phase 5 交付链，最终交付 head `1894626`、合并提交 `e37b96f`）：build 0（Vite 241 modules，1.17s）；check 0（IR 5/5）；vitest 34 files / 207 tests；Python agent 104（103 passed + 1 skipped）/ project 23 / root 127（126 passed + 1 skipped）；py_compile 45 个 services/rosui-agent py 全通过（全仓 tracked 52）；默认全量 e2e 90 → 88 passed + 2 skipped + 0 failed（2.4m / 142s）；m6-run 12/12、binding 5/5、m6-nodes 7/7、lod 5/5、workspace-shell 4/4、m4-inspector 1/1；隔离 perf 2 passed（full 672.9ms / placeholder 267.5ms，dragAvg 0.0125）；`git diff --check` 0；tracked pyc = 0；端口/进程干净；初始 5 节点/1 连线。`p5-gate`（2026-12-09 18:37–18:42 CST，HEAD `9f99fec`）作为历史基线保留。详见 [`docs/reviews/M6-final-review.md`](docs/reviews/M6-final-review.md) 与 [`docs/reviews/M6-acceptance.md`](docs/reviews/M6-acceptance.md)。

历史（**非当前权威，Phase 4**）：**Phase 4（AC-8/9）已实现并通过最终门禁 `p4-gate7`**（2026-12-09 18:06–18:14 CST，12 项串行 exit 0）：一键 Build/Run（RunPanel + 工具栏 `toolbar-run`）、Visualizer 三选（RViz/Gazebo/None，`none` 空 argv + warning、start 拒绝）、每节点 dry-run 启动入口（DriverNode 卡片 `driver-start` 只走 plan）、进程 stdout/stderr ring buffer 日志（后端 2000 行、前端仅展示最近 500 行 `LOG_DISPLAY_LIMIT` + UI `run-log-limit`/`run-log-truncated` 提示；`POST /api/execution/logs` 成功 `data.protocol=4`，`lines`/`nextSeq`（下一条待分配序号）/`running`/`exitCode`/`truncated`；8192-byte 逐块读取单行截断、128 条历史进程淘汰（仅退出进程，淘汰后旧 `processId` 查日志 `NOT_FOUND`）、距底 ≤40px 自动跟随、`launchFile` 禁 `-` 开头均已在 review 修复中落地）、显式确认 + 默认 dry-run、进程组 + starttime 回收；同时修复 issues #11/#12/#13/#14（v3 `file/read` 拒绝 root 内软链 + FIFO `O_NONBLOCK` 快速失败 + `O_NOFOLLOW`/`fstat`/1MB；topic scan 总预算 10s/剩余超时；Phase 3 文档 HEAD/加固语义；+Topic 循环与畸形 `.rosui.json` **降级渲染**（非硬拒绝）e2e 覆盖）。权威数字：build 0（Vite 241 modules）；check 0（IR 5/5）；全量 vitest 34 files / 204 tests；Python 104（103 passed + 1 skipped，agent）/ 23 / 127（126 passed + 1 skipped，root）；py_compile 45 个 tracked py 全通过（本次改动 2 个）；server --help 0；默认全量 e2e 86 tests → 84 passed + 2 skipped + 0 failed（138s / 2.3m，Phase 5 新增用例另计）；binding 5 / m6-run 8 / m6-nodes 7 / lod 5 / workspace-shell 4 / m4-inspector 1 全绿；隔离 perf 2 passed（约 650–700ms / 270–300ms，测量时点 2026-12-09T18:20 CST，dragAvg 0.0125，200 节点 / 149 连线，保留 `<0.85×full` 阈值结论）；`git diff --check` 0；端口/进程干净；初始 5 节点/1 连线。**Phase 4 PR #15 已合并**（merge commit `9f99fecfec3a1ed9af862e5b887175b739465e67`，短 `9f99fec`；review 修复代码 head `384a211`），交用户审、**不 merge 阶段已结束**；历史基线（非当前权威）`p4-gate6`（2026-12-09 17:51–17:55 CST，Phase 4 review 前 head（省略哈希），build 1.13s、vitest 34 files / 203 tests、Python 102 passed + 1 skipped (agent) / 23 / 125 passed + 1 skipped (root)、py_compile 45 个 tracked py 全通过（本次改动 2 个）、e2e 86 → 84 passed + 2 skipped、perf full 668.2ms / placeholder 262.8ms）、`p4-gate5`（2026-12-09 16:46–16:49 CST，HEAD `f235161`，build 1.14s、vitest 34 files / 200 tests、Python 101 passed + 1 skipped (agent) / 23 / 124 passed + 1 skipped (root)、py_compile 5、e2e 84 tests（历史，82 通过 + 2 skipped）、perf full 660.2ms/placeholder 273.2ms）与 `p4-gate3`（2026-12-09 14:31 CST，HEAD `fdc09f0` 即 Phase 3 合并基线，build 1.13s、vitest 34 files / 198 tests、Python 98 passed + 1 skipped (agent) / 23 / 121 passed + 1 skipped (root)、py_compile 8、perf full 698.7ms/placeholder 290.4ms）非当前权威。M1/protocol 1、M2/protocol 2、M3/protocol 3 冻结不变。详见 [`docs/M6-phase4-plan.md`](docs/M6-phase4-plan.md)、[`docs/M6-phase4-protocol4.md`](docs/M6-phase4-protocol4.md)、[`docs/reviews/M6-phase4-acceptance.md`](docs/reviews/M6-phase4-acceptance.md)。

历史（**非当前权威**）：**Phase 3（AC-5/6/7 + protocol 3）已实施并通过最终门禁 `p3-gate5`**（2026-12-09 12:40 CST，12 项串行 exit 0，历史执行 HEAD 全程 b40e748）；**PR #9 已合并**（mergeCommit `8b121479f066c0242b145b4766eb5c3052e9f162`，base `main`；M1/protocol 1 与 M2/protocol 2 冻结不变）。**Phase 3 PR #10 已合并**（mergeCommit `fdc09f0ae584e4ee53032bf0a430c268899bb452`，短 `fdc09f0`；Phase 3 最终 head 钉于此提交）。权威数字：build 0（Vite 241 modules，1.16s）；check 0（IR 5/5）；vitest 34 files / 194 tests；Python agent 90 tests（89 passed + 1 skipped）/ project 23 / root 113（112 passed + 1 skipped）；py_compile 45 个 tracked py 全通过（本次改动 8 个）；server --help 0；默认全量 e2e 79 tests → 77 passed + 2 skipped + 0 failed（2.2m）；重点：m6-nodes 5/5、lod.spec.ts 5/5（LOD 修复后）、m4-runtime-binding 5/5；隔离 perf 2 passed（full 666.8ms / placeholder 274.0ms，dragAvg 0.0125/0.015）；`git diff --check` 0；端口/进程干净。历史基线（非当前权威）：`p3-gate3`（2026-12-08 22:53 CST，12 项串行 exit 0，HEAD 全程 `8b12147`）为 build 0、check 0、vitest 34 files / 189 tests、Python agent 82 通过 + 1 skipped (83 total) / project 23 / root 105 passed + 1 skipped (106 total)、py_compile 7 个本次改动 py、e2e 77 passed + 2 skipped + 0 failed、perf full 669.4ms / placeholder 299.4ms。详见 [`docs/reviews/M6-phase3-acceptance.md`](docs/reviews/M6-phase3-acceptance.md)、[`docs/M6-phase3-plan.md`](docs/M6-phase3-plan.md)、[`docs/M6-phase3-protocol3.md`](docs/M6-phase3-protocol3.md)。

历史（**非当前权威**）：**PR #8 已用普通 merge 合并（state=`MERGED`，mergedAt=`2026-12-03T01:25:09Z`，mergeCommit=`edc1c32eb21e9876623f4173b839ea7c5c36f45b`；远端 main=head=`edc1c32`）；M2 S1–S6 已完成并通过 `m2-gate8` 组合门禁（HEAD 全程钉住 `4b13df3`）；当时 M2 PR #9 曾计划创建（初始 head `d9bbe7b`），现已合并为上面的 `8b12147`，交用户审阶段已结束。** M2 从 `main@edc1c32` 切出 `feat/m6-phase2-m2-full`，交付 YAML 单键写回核心（标量/单行数组，拒绝 alias/merge/multiline/嵌套 map，备份+原子写，失败原文不变）、参数写回 API（preview/write，`data.protocol=2`，`dryRun` 默认 true，服务端 `allowWrite` 守卫；前端 `allowProductionWrite` 设置决定是否发送 `allowWrite=true`）、protocol 2 附录、前端 diff 预览/逐项确认/可编辑新值/VSCode 打开（不内置大编辑器）、应用设置（localStorage key `rosui.m2.settings.v1`：`allowProductionWrite=false`、`vscodeDryRun=true`、`watcherEnabled=false`、`watcherIntervalMs=1000`（clamp 300–5000）、`executionDryRun=true` 默认）、轮询 watcher（复用 `POST /api/workspace/scan`，去抖 250ms，无 SSE）、真执行链（build/launch/node/visualizer 固定模板，默认 dry-run，`allowExecute` 守卫，进程组 + `/proc` starttime 回收）与 ROSWORK 只读 smoke。M1/protocol 1 冻结不变（health 仍 `protocol:1/mode:'m1'`），M2 不新增 ErrorCode。

`m2-gate8`（2026-12-03 14:01 CST，12 项串行 exit 0，HEAD 全程钉住 `4b13df3`）权威数字：`corepack pnpm build` exit 0（Vite 229 modules，1.11s）；`corepack pnpm check` exit 0（IR 5/5）；全量 vitest 27 files / 156 tests passed；Python unittest agent 66 passed / 1 skipped（67 total，ROS smoke opt-in）/ project 23 passed / root 89 passed / 1 skipped（90 total）；`python3 -m py_compile` 本次改动 4 个 py 通过（pyc 输出 /tmp）；`server.py --help` exit 0；默认全量 e2e 73 tests → 71 passed + 2 skipped + 0 failed（132s / 2.2m）；隔离 perf 2 passed（full firstFrame 685ms / placeholder 278.4ms，dragAvg 0.015/0.0125，200 节点 / 149 连线）；`git diff --check` exit 0；5180/9090/8787 无监听、无残留进程。历史基线 `m2-gate6`（2026-12-03 12:59 CST，12 项串行 exit 0）：build 1.11s、vitest 27 files / 154 tests、Python agent 65 / project 23 / root 88、py_compile 13 个 py、e2e 2.1m、perf full 687.6ms / placeholder 277.1ms（dragAvg 0.0125/0.0125）；`m2-gate4`（2026-12-03 12:25 CST，12 项串行 exit 0）：build 1.09s、vitest 27 files / 150 tests、Python agent 65 / project 23 / root 88、py_compile 6 个本次改动 py、e2e 2.2m、perf full 667.9ms / placeholder 270.7ms（dragAvg 0.0125/0.0125）；`m2-gate3`（2026-12-03 10:21 CST，12 项串行 exit 0）：build 1.13s、vitest 27 files / 147 tests、Python agent 59 / project 23 / root 82、e2e 2.1m、perf full 671.9ms / placeholder 280.3ms（dragAvg 0.015/0.0125）；均仅作历史留存，不作当前权威。M2 三个 spec：`m6-param-open` 2/2、`m6-param-write` 3/3、`m6-run` 3/3。ROSWORK 只读 smoke：`timeout 300 python3 scripts/roswork-smoke.py --root /home/ddyyxx/ROSWORK` exit 0，packages 68 / launchFiles 26 / parameterFiles 269 / paramSources 9159 / diagnostics 0 / indexedFiles 363 / scanSeconds 0.495，前后 19 个样本 mtime/size 不变、未写任何源文件。详见 [`docs/reviews/M6-phase2-m2-acceptance.md`](docs/reviews/M6-phase2-m2-acceptance.md)。

历史（不代表当前门禁）：M2 之前 `p2-gate-final5` 于 2026-12-02 22:23–22:26 CST 以 12 项串行 exit 0 判定组合 `GATE_PASS`，权威数字为默认全量 e2e `67 tests → 65 passed + 2 skipped + 0 failed (2.1m)`、隔离 perf `2 passed`（full 680.4ms / placeholder 272.8ms，dragAvg 0.015/0.0125）、`corepack pnpm build` 0（Vite 217 modules，1.07s）、`corepack pnpm check` 0、全量 vitest 17 files / 107 tests passed、Python agent 32 / project 23 / discover 55、`git diff --check` 0、端口/进程干净。更早基线 `96ba170` 当时 `pr8-gate-final2` / `final3` 组合 `GATE_PASS`：e2e `67 / 65 passed + 2 skipped / 0 failed (3.3m)`、perf full 1485.8ms / placeholder 296.8ms、vitest 17 files / 99 tests、Python agent 24 / project 23 / discover 47；这些数字均保留为历史，不作本轮门禁结果。GraphIR 文件存盘/加载（`.rosui.json`）与缩放 LOD 混合渲染（<0.32 切占位、>0.38 恢复、200 节点 + 149 连线）均跑通；M3 Pose 复杂 DOM 控件、M4 运行时绑定/参数浏览器/Inspector/Script、M5 撤销/重做与 AC-1..5、M6 Phase 1 AppShell 与 Phase 2-M1 通用工作区/`.rosui` sidecar/本机只读 agent（127.0.0.1:8787 + local token）均已并入。[`docs/reviews/M6-phase2-m1-acceptance.md`](docs/reviews/M6-phase2-m1-acceptance.md) 记录 M1 交付与历史门禁；[`docs/M6-phase2-contract.md`](docs/M6-phase2-contract.md) 冻结 M1/protocol 1，M2 新能力见 [`docs/M6-phase2-protocol2.md`](docs/M6-phase2-protocol2.md)。

- UI 改值 → `rosapi/set_param` → 节点参数真的变；外部 `ros2 param set` → `/parameter_events` → 控件 1s 内跟着变。
- 已绑定：`Gain.gain`、`Switch.enabled`、`Mode.mode`、`Pose.pose`（`/rosui_demo`）；`Threshold.value` 故意不绑定作对照。
- 工具栏 `+ Pose` 可添加 Pose 节点（默认 5 节点不变，避免既有 e2e 断言失效）。
- 断线**不锁控件**：停止下发但保留编辑，重连以节点值为准（见 `docs/adr/ADR-006-parameter-events.md` 补记）。

## 文档入口

| 文件 | 内容 |
|---|---|
| [`docs/PROJECT-OVERVIEW.md`](docs/PROJECT-OVERVIEW.md) | **项目综述（一页式）：目标 / 计划 / 现状**，含里程碑、协议版本、门禁数字、未做项与下一步 |
| [`docs/ROSUI-落地方案.md`](docs/ROSUI-落地方案.md) | 主方案：能力定义、架构、ADR、GraphIR、关键技术点、里程碑、会话拓扑、角色分工、流水线、门禁、风险 |
| [`docs/backlog.md`](docs/backlog.md) | 任务卡（T-001..T-041，M0–M6 Phase 6） |
| [`docs/reviews/M5-acceptance.md`](docs/reviews/M5-acceptance.md) | AC-1..5 逐条验收报告：用例/截图/门禁数字/AC-4 缺口修复 |
| [`docs/M6-落地方案.md`](docs/M6-落地方案.md) | M6 UI/Workspace/ROSWORK 方案、sidecar/agent 边界、D1–D9 决策 |
| [`docs/M6-phase2-contract.md`](docs/M6-phase2-contract.md) | M6 Phase 2-M1 冻结契约：HTTP/DTO、`.rosui` scaffold、AgentClient 与门禁（M1/protocol 1 不变） |
| [`docs/M6-phase2-protocol2.md`](docs/M6-phase2-protocol2.md) | M2 / protocol 2 正式附录：写回/执行路由、设置、watcher、测试隔离边界 |
| [`docs/M6-phase2-m2-plan.md`](docs/M6-phase2-m2-plan.md) | M2 S1–S6 实施计划、基线、门禁与完成状态 |
| [`docs/reviews/M6-phase1-acceptance.md`](docs/reviews/M6-phase1-acceptance.md) | M6 Phase 1 UI Shell 交付、决策映射、门禁与已知限制 |
| [`docs/reviews/M6-phase2-m1-acceptance.md`](docs/reviews/M6-phase2-m1-acceptance.md) | M6 Phase 2-M1 工作区/agent/参数源交付、门禁、e2e 修复与非范围 |
| [`docs/reviews/M6-phase2-m2-acceptance.md`](docs/reviews/M6-phase2-m2-acceptance.md) | M6 Phase 2-M2 参数写回/设置/轮询 watcher/执行链交付、m2-gate8 门禁、风险与边界（历史） |
| [`docs/M6-phase3-plan.md`](docs/M6-phase3-plan.md) | M6 Phase 3 实施计划与完成状态：AC-5/6/7、protocol 3、p3-gate5 门禁（p3-gate3 历史基线） |
| [`docs/M6-phase3-protocol3.md`](docs/M6-phase3-protocol3.md) | M3 / protocol 3 正式附录：三条只读路由、fixture、前端契约与安全边界 |
| [`docs/reviews/M6-phase3-acceptance.md`](docs/reviews/M6-phase3-acceptance.md) | Phase 3 验收报告：交付清单、门禁表、AC 逐条证据、风险与发布方式 |
| [`docs/reviews/M6-final-review.md`](docs/reviews/M6-final-review.md) | Phase 5 最终审查：四视角结论、无 P0/P1、残余 P2、issue 映射 |
| [`docs/reviews/M6-acceptance.md`](docs/reviews/M6-acceptance.md) | Phase 5 总验收：M6-AC-1..10 逐项结论、D1–D9 定稿、真机 NOT_RUN 说明 |
| [`docs/M6-phase6-plan.md`](docs/M6-phase6-plan.md) | Phase 6 归档收尾计划：issue #20 文档口径、mock 保真、无新功能、门禁/发布方式 |
| [`docs/reviews/M6-phase6-acceptance.md`](docs/reviews/M6-phase6-acceptance.md) | Phase 6 验收：#20 四项修复、p6-gate 12 项 exit 0（工作树基于 `e37b96f`，提交后最终 head `f51e96a`；门禁在最终内容复跑）、真机 NOT_RUN 风险；PR #21 已创建（head `f51e96a`，OPEN，不 merge） |
| `docs/reviews/` | 评审报告（R 产出） |
| `docs/feedback/` | 试运行反馈（Q/R 产出） |
| `docs/handoff/` | 里程碑交接块 |

## 三条主线（谁干什么）

- **画布**（`apps/web/src/editor/`）：Rete.js v2 + React 19，节点/端口/连线。
- **控件**（`apps/web/src/controls/`）：端口内联控件、连线显隐、复杂 DOMWidget。
- **桥接**（`apps/web/src/ros/`）：rosbridge + rosapi + `/parameter_events` 双向同步。

## 常用命令（已实测）

```bash
corepack pnpm install     # 本机 PATH 无裸 pnpm，统一用 corepack
corepack pnpm dev         # 起前端（Vite，固定 5180）
corepack pnpm build       # tsc + vite build（p3-gate5：exit 0，Vite 241 modules，1.16s；m2-gate8 历史：229 modules，1.11s）
corepack pnpm check       # tsc --noEmit ×2 + vitest（p3-gate5：exit 0，IR 5/5）
corepack pnpm -w exec vitest --run apps/web/src packages/ir  # 全量单测（p3-gate5：34 files / 194 tests；p3-gate3 历史：189；m2-gate8 历史：156）
python3 -m unittest discover -s services/rosui-agent/tests/agent -p 'test_*.py' -v   # p3-gate5：agent 90 tests（89 passed + 1 skipped, ROS smoke opt-in）；p3-gate3 历史：83 total；m2-gate8 历史：66
python3 -m unittest discover -s services/rosui-agent/tests/project -p 'test_*.py' -v # p3-gate5：project 23 passed
python3 -m unittest discover -s services/rosui-agent/tests -p 'test_*.py' -v         # p3-gate5：root 113（112 passed + 1 skipped）；p3-gate3 历史：106 total；m2-gate8 历史：89

scripts/ros-up.sh             # 起 rosbridge :9090（无 root，见下）
scripts/demo-stack.sh         # rosbridge + demo 参数节点一起起（--check 自检读写/校验）
node node_modules/@playwright/test/cli.js test --workers=1   # 默认全量 e2e（p3-gate5：79 tests / 77 passed + 2 skipped / 0 failed，2.2m；p3-gate3 历史：同口径；m2-gate8 历史：73 / 71）
ROSUI_PERF=1 node node_modules/@playwright/test/cli.js test e2e/perf.spec.ts --workers=1  # 200 节点混合图压测（p3-gate5：2 passed，full 666.8ms / placeholder 274.0ms，dragAvg 0.0125/0.015；p3-gate3 历史：669.4/299.4，0.0125/0.0125）
timeout 300 python3 scripts/roswork-smoke.py --root /home/ddyyxx/ROSWORK  # ROSWORK 只读 smoke（exit 0，19 个样本 mtime/size 不变）
node e2e/capture-ac.mjs       # AC-5：100 节点拖动/缩放 longtask 采样 + 截图（需 5180 dev server）
scripts/test-demo-params.sh   # 验证 demo 节点 4 类参数与校验
```

## 两个环境坑（已解决，别重踩）

- **sudo 不可用**：本机 `NoNewPrivs=1`，`sudo`/`apt install` 直接被拒。rosbridge 改为 `scripts/fetch-rosbridge.sh` 下载 deb 解包到 `vendor/prefix`，`scripts/ros-up.sh` 设好 `AMENT_PREFIX_PATH/PYTHONPATH/LD_LIBRARY_PATH` 后启动（纯 Python，无需编译）。
- **npm 缓存 EACCES**：`.npmrc` 把 cache 指到仓库内 `.npm-cache/`，registry 用 npmmirror。

## 开工前必须确认的三件事

1. rosbridge 是否允许用 sudo 安装（`ros-jazzy-rosbridge-suite` 2.7.1，本机未装）。
2. 运行时参数绑定是否用现有业务节点，还是先做一个 demo 节点（`ros2/rosui_demo`）。
3. 先做「数/文本/布尔」三件套跑通闭环，还是一步到位做 Pose 表单。
