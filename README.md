# Origin_ROSUI

ROS 2 可视化节点编辑器 —— 目标：像 ComfyUI 一样在画布节点上直接编辑参数（真实 DOM 控件、连线即隐藏、可绑定运行时参数）。

当前状态：**M6 Phase 2-M1 的 PR #8 已推送（分支 `feat/m6-phase2-workspace-agent`，基线 head `fe04efe72cd2aee8981ce34ae2502617b3401f7a`），review `6101196537` 的 P1/P2 修复本轮普通 push 更新，未 merge；最终远端 head 以 PR #8 `headRefOid` 为准。** GraphIR 文件存盘/加载（`.rosui.json`，含节点位置、控件值、运行期绑定元数据与连线）与缩放 LOD 混合渲染（<0.32 切占位、>0.38 恢复、200 节点混合图 + 149 连线）均跑通；最终组合 `GATE_PASS`：`pr8-gate-final2` 默认全量 e2e `67 tests / 65 passed + 2 skipped / 0 failed (3.3m)`，加 `pr8-gate-final3` 隔离 perf `2 passed`，perf 权威结果 full `1485.8ms` / placeholder `296.8ms`（dragAvg `0.025/0.015`）；`build/check` 0、全量 `vitest` 17 files / 99 tests passed、Python agent 24 / project 23 / root discover 47 passed、`git diff --check` 0、端口/进程干净。final2 紧随全量 e2e 的 perf dragAvg 时序离群已由 triage + 隔离复跑闭合，未改断言/阈值/产品。M3 的 Pose 复杂 DOM 控件、M4 的运行时绑定/参数浏览器/Inspector/Script 均已并入。二轮评审修复：#3（P1-A 回滚恢复 runtime 绑定、P2-A 提示合并、P2-B 回滚 e2e）与 #4（P1-B 低缩放占位尺寸按类型取值、P2-C 真实点击选中态、P2-D perf 主线程工作量指标）均闭环，P2-E webServer 直接 exec vite 使全量 e2e 自然退出。T-033 把 AC-4 暴露的 transport `close` 未接重连缺口补上（断线时待回包调用立即失败、不误报 5s 超时），并把 `connected:reconnected` 暴露为 `ros-status` 的 `data-detail`；e2e 用 detached 进程组身份 + `/proc` starttime 整组回收 rosbridge/rosapi，消除重复 `/rosapi` 抢答造成的 flake。T-032 落地 GraphIR 快照栈（深 100）、Ctrl+Z/Y/C/V、多选、粘贴时 ROS 绑定转静态并重映射 `binding.node`、异步静默恢复与 P2 复核修补。M6 Phase 1 已加 AppShell/Explorer/EditorTabs/BottomPanel/StatusBar/Inspector，保留全部 M5 行为；Phase 2-M1 增加通用工作区、`.rosui` 工程/sidecar、本机只读 agent（127.0.0.1:8787 + local token）与参数节点 VSCode 打开（默认 dry-run）；D5 走外部 VSCode/AI 接口，D3 保留单节点启动位，D4 Gazebo 仅 world 导入接口。独立复审 `pr8-reviewer-final` 增量终审结论：可发布，无新 P0/P1，P1-1..4/P2-1..8 已闭合；`phase2-reviewer3` 为历史基线。仍按低风险 P2 跟踪但不阻塞发布的事项：`App.tsx` cleanup 会 abort 默认 `recentController`（真实独立 `loadRecent` 刷新可能静默失败）、HTTP timeout 返回 `BAD_REQUEST` envelope 而非单独错误码。逐条证据见 [`docs/reviews/M5-acceptance.md`](docs/reviews/M5-acceptance.md)、[`docs/reviews/M5-t032-acceptance.md`](docs/reviews/M5-t032-acceptance.md)、[`docs/reviews/M6-phase1-acceptance.md`](docs/reviews/M6-phase1-acceptance.md) 与 [`docs/reviews/M6-phase2-m1-acceptance.md`](docs/reviews/M6-phase2-m1-acceptance.md)。

- UI 改值 → `rosapi/set_param` → 节点参数真的变；外部 `ros2 param set` → `/parameter_events` → 控件 1s 内跟着变。
- 已绑定：`Gain.gain`、`Switch.enabled`、`Mode.mode`、`Pose.pose`（`/rosui_demo`）；`Threshold.value` 故意不绑定作对照。
- 工具栏 `+ Pose` 可添加 Pose 节点（默认 5 节点不变，避免既有 e2e 断言失效）。
- 断线**不锁控件**：停止下发但保留编辑，重连以节点值为准（见 `docs/adr/ADR-006-parameter-events.md` 补记）。

## 文档入口

| 文件 | 内容 |
|---|---|
| [`docs/ROSUI-落地方案.md`](docs/ROSUI-落地方案.md) | 主方案：能力定义、架构、ADR、GraphIR、关键技术点、里程碑、会话拓扑、角色分工、流水线、门禁、风险 |
| [`docs/backlog.md`](docs/backlog.md) | 23 张任务卡（T-001..T-023，M0–M3） |
| [`docs/reviews/M5-acceptance.md`](docs/reviews/M5-acceptance.md) | AC-1..5 逐条验收报告：用例/截图/门禁数字/AC-4 缺口修复 |
| [`docs/M6-落地方案.md`](docs/M6-落地方案.md) | M6 UI/Workspace/ROSWORK 方案、sidecar/agent 边界、D1–D9 决策 |
| [`docs/M6-phase2-contract.md`](docs/M6-phase2-contract.md) | M6 Phase 2-M1 冻结契约：HTTP/DTO、`.rosui` scaffold、AgentClient 与门禁 |
| [`docs/reviews/M6-phase1-acceptance.md`](docs/reviews/M6-phase1-acceptance.md) | M6 Phase 1 UI Shell 交付、决策映射、门禁与已知限制 |
| [`docs/reviews/M6-phase2-m1-acceptance.md`](docs/reviews/M6-phase2-m1-acceptance.md) | M6 Phase 2-M1 工作区/agent/参数源交付、门禁、e2e 修复与非范围 |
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
corepack pnpm build       # tsc + vite build
corepack pnpm check       # tsc --noEmit ×2 + vitest（IR 5 例）
corepack pnpm -w exec vitest --run apps/web/src packages/ir  # 全量单测（17 files / 99 例）
python3 -m unittest discover -s services/rosui-agent/tests/agent -p 'test_*.py' -v   # agent 24 passed
python3 -m unittest discover -s services/rosui-agent/tests/project -p 'test_*.py' -v # project 23 passed

scripts/ros-up.sh             # 起 rosbridge :9090（无 root，见下）
scripts/demo-stack.sh         # rosbridge + demo 参数节点一起起（--check 自检读写/校验）
node node_modules/@playwright/test/cli.js test   # 默认全量 e2e：67 tests / 65 passed + 2 skipped / 0 failed（3.3m，pr8-gate-final2）
ROSUI_PERF=1 node node_modules/@playwright/test/cli.js test e2e/perf.spec.ts  # 200 节点混合图压测（需显式开启；最终隔离复跑 2 passed，full 1485.8ms / placeholder 296.8ms，dragAvg 0.025/0.015）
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
