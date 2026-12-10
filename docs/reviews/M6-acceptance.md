# M6 最终验收报告（M6-AC-1..10）

> 结论：**可发布**。M6-AC-1/2/3/5/6/7/10 PASS，AC-4/8/9 PARTIAL（真机部分 NOT_RUN）。无 P0/P1，残余 P2 见 [`docs/reviews/M6-final-review.md`](M6-final-review.md) §4。
>
> 基线：分支 `feat/m6-phase5-review`，`main@9f99fec`（PR #15 merge commit `9f99fecfec3a1ed9af862e5b887175b739465e67`）；Phase 5 PR #19 已合并，**最终交付 head `1894626`、合并提交 `e37b96f`**（`main@e37b96f`）。
>
> 权威门禁：`p5-gate2`，2026-12-09 18:59 CST 起，12 项验收全绿；预检/收尾脚本聚合 exit 1 系自检误判，事实均复核通过；当时执行 HEAD 为 Phase 5 交付链，最终交付 head `1894626`、合并提交 `e37b96f`。`p5-gate`（2026-12-09 18:37–18:42 CST，HEAD `9f99fec`）作为历史基线保留。

## 1. 基线与冻结边界

- PR #15 已合并（merge commit `9f99fec`，review 修复代码 head `384a211`）；Phase 5 在其上完成独立复审、issues #16–#18 修复、最终验收与文档定稿。
- M1/protocol 1、M2/protocol 2、M3/protocol 3、M4/protocol 4 冻结不变；不新增 ErrorCode；GraphIR v1 与 `parseGraph().strict()` 不变；初始画布 5 节点 / 1 连线；不写 ROSWORK。
- 真机授权：未获当前对话明确"允许真编译 / 真启动 ROSWORK"，按 D9 不执行真编译、真启动与真实 ROSWORK smoke；相关验收项按 NOT_RUN 标注，不推定为 PASS。

## 2. 门禁表（`p5-gate2`，2026-12-09 18:59 CST 起）

12 项验收全绿；预检/收尾脚本聚合 exit 1 系自检误判，事实均复核通过；当时执行 HEAD 为 Phase 5 交付链，最终交付 head `1894626`、合并提交 `e37b96f`。

| 项 | 结果 |
|---|---|
| `corepack pnpm build` | 0（Vite 241 modules，1.17s） |
| `corepack pnpm check` | 0（IR 5/5） |
| 全量 vitest | 34 files / 207 tests |
| Python agent / project / root | 104（103 passed + 1 skipped）/ 23 / 127（126 passed + 1 skipped） |
| `python3 -m py_compile` | review 修复无后端 py 改动（0 个）；全仓 tracked py 52 / services 45 口径保留 |
| `server.py --help` | 0（门禁固定项） |
| 默认全量 e2e | 90 → 88 passed + 2 skipped + 0 failed（2.4m / 142s） |
| 重点 spec | m6-run 12/12、binding 5/5、m6-nodes 7/7、lod 5/5、workspace-shell 4/4、m4-inspector 1/1 |
| 隔离 perf | 2 passed（full 672.9ms / placeholder 267.5ms，dragAvg 0.0125） |
| `git diff --check` | 0 |
| tracked pyc | 0 |
| 端口 / 进程 | 干净 |
| 初始画布 | 5 节点 / 1 连线 |

> 历史基线 `p5-gate`（2026-12-09 18:37–18:42 CST，12 项串行 exit 0，HEAD `9f99fec`）：build 0（Vite 241 modules，1.20s）；vitest 34 files / 206 tests；py_compile 全仓 tracked py 52 / services 45、本次改动 2 个；隔离 perf 2 passed（full 674.4ms / placeholder 300.7ms）。仅作历史留存，不作当前权威。

## 3. M6-AC-1..10 逐项结论

| AC | 结论 | 证据 |
|---|---|---|
| **AC-1** 每 Phase review→fix→re-review 闭环，无 P0/P1 才允许 PR | **PASS** | `M6-final-review.md` 四视角 VERDICT + P0/P1 清单（均为 0）+ 残余 P2；Phase 1/2-M1/2-M2/3/4 验收与复审记录见 `docs/reviews/M6-phase1-acceptance.md`、`M6-phase2-m1-acceptance.md`、`M6-phase2-m2-acceptance.md`、`M6-phase3-acceptance.md`、`M6-phase4-acceptance.md`；issue #17 P1 已由 `p5-fix-docs-grep` 修复并复检 |
| **AC-2** Unity 式多面板 + 只读代码 Tab + 既有 15 个 testid | **PASS** | workspace-shell 4/4、m4-inspector 1/1；`e2e/fixtures` 含 launch/params 只读样例；全仓 grep 无 `GameView` / `game-view` 新实现；build/check 0 |
| **AC-3** 多根 ROSWORK 工作区、文件树、最近/sidecar 恢复 | **PASS** | `e2e/fixtures/agent-mock/health.json` 列出 `nav2027_ws` / `adaptive_lio_ws` / `craneus_pcd2pgm_advanced`；workspace-shell 4/4 + sidecar 单测；D2 默认仅激活 `nav2027_ws` |
| **AC-4** 24 包扫描 + Diagnostics 7 问题 | **PARTIAL**（mock PASS；**真扫 smoke NOT_RUN**） | mock agent e2e + fixture 覆盖扫描与诊断；`p4-gate7` 历史 ROSWORK 只读 smoke 非本轮执行；本轮未获真扫描授权，真机部分 NOT_RUN（P2） |
| **AC-5** 参数树 ≥3 层、控件复用、双向绑定、5 节点不变 | **PASS** | binding 5/5、m6-nodes 7/7、m4-inspector 1/1；初始 5 节点/1 连线；D8 默认 YAML/launch 只读 + diff 建议 |
| **AC-6** DriverNode 展示 / 禁用态 / Inspector | **PASS** | m6-nodes 7/7（驱动卡片、注释项灰色禁用态、不参与连接态）；m4-inspector 1/1 验证 command/cwd/env/log |
| **AC-7** Topic Graph 端点、QoS 四元组、流向与不兼容警告 | **PASS** | m6-nodes 7/7 + lod 5/5；fixture 覆盖 sensor-data / transient-local 与不兼容 QoS；无 DDS 抓包 |
| **AC-8** 一键 Build/Run + Visualizer 三选 + 显式确认 | **PARTIAL**（mock/dry-run PASS；**真机 NOT_RUN**） | m6-run 12/12（`none` 空 argv + warning、start 拒绝、dry-run plan、确认后 start→stop、日志轮询）；#16 跟随修复 + #18 四例 e2e；真编译 / 真启动 RViz/Gazebo 未执行，NOT_RUN（P2） |
| **AC-9** 每节点 Start/Stop + 独立 PGID + 回收 | **PARTIAL**（mock/dry-run PASS；**真机 NOT_RUN**） | m6-nodes 7/7 卡片 start 只走 dry-run plan，不调 `/api/execution/start`；PGID + starttime 回收有实现与单测；真实进程启动 / `ps` 回收 smoke 未跑，NOT_RUN；per-node Stop 仍走 RunPanel（P2） |
| **AC-10** 总门禁不回归 M1–M5 | **PASS** | vitest 207 tests ≥ 61；全量 e2e 88 passed ≥ 50；p5-gate2 perf full 672.9ms / placeholder 267.5ms（约 650–700 / 270–301ms），保留 `<0.85×full` 断言（容差沿用 1e-6）；m6-run/binding/m6-nodes/lod/workspace-shell/m4-inspector 全绿；`git diff --check` 0；无新增 `any` / `@ts-ignore`；无未授权 push |

### 3.1 真机部分 NOT_RUN 汇总

- **AC-4** 真扫 ROSWORK smoke：NOT_RUN（未获当前对话明确授权）。
- **AC-8** 真编译 / 真启动（含 RViz / Gazebo 真实拉起）：NOT_RUN（同上）。
- **AC-9** 真实节点进程启动与 `ps` / `/proc` 回收 smoke：NOT_RUN（同上）。
- 以上均为授权边界而非失败；按 D9 以"未执行 + 原因"结项。

## 4. D1–D9 决策最终状态

| 决策 | 状态 | 最终口径 |
|---|---|---|
| D1 M6 分支切点 | **已接受** | M6 链按既有合并顺序推进；Phase 5 基线 `main@9f99fec`（PR #15 merge commit） |
| D2 哨兵全仓范围 | **采用默认，待用户最终确认** | 多根打开 ROSWORK，Explorer 同时显示三个根，默认仅激活 `nav2027_ws`，其他根点击时才扫描 |
| D3 一键默认 launch | **已接受** | `bringup/startup.launch.py` 为主；已含 tf 则不重复追加；保留每节点单独启动能力 |
| D4 RViz / Gazebo | **已接受** | RViz 沿用 launch 内置（去重）；Gazebo 保留 world 导入接口与缺失诊断，不做真实运行 |
| D5 代码编辑器 | **已接受** | 不内置 Monaco/CodeMirror；轻量只读 Tab + 行号 + "在 VSCode 中打开" |
| D6 agent 常驻 | **已接受** | 不自研常驻 AI agent；本地能力按需启动 / 外部工具接入 |
| D7 sidecar 落盘 | **已接受** | 工作区局部 `.rosui/` 持久化；任何写入前先备份，绝不覆盖未备份配置 |
| D8 参数真写范围 | **采用默认，待用户最终确认** | runtime 参数走 `rosapi/set_param`；YAML/launch 参数只读展示 + diff 建议，不直接回写源文件 |
| D9 真机 smoke 授权 | **已接受** | 仅在用户当前对话明确授权时真编译/真启动；本轮未授权，故 AC-4/8/9 真机部分 NOT_RUN，ROSWORK 源码与构建产物不修改 |

## 5. Issue 状态

| Issue | 状态 |
|---|---|
| #11 v3 `file/read` 软链逃逸 / FIFO | **已关闭**（PR #15 修复，`9f99fec`） |
| #12 topic scan 超时 | **已关闭**（PR #15 修复，`9f99fec`） |
| #13 Phase 3 文档语义 | **已关闭**（PR #15 修复，`9f99fec`） |
| #14 +Topic 循环 / 畸形 `.rosui.json` | **已关闭**（PR #15 修复，`9f99fec`） |
| #16 日志自动跟随生命周期缺口 | **由 Phase 5 PR #19 修复**：processId 变化/卸载重置，首条 metrics 兜底，DOM/e2e 覆盖 |
| #17 文档门禁口径 / grep P1 | **由 Phase 5 PR #19 修复**：`p5-fix-docs-grep` 清除命中字面量，README/Phase3/4/protocol4/backlog 口径统一，复检 grep 无命中 |
| #18 日志上限/跟随 e2e 与 truncated 语义 | **由 Phase 5 PR #19 修复**：mock burst 600/2100、>2000 行持久 truncated、四例 e2e，m6-run 12/12 |

## 6. 风险与发布

- 残余 P2 **六条**（与 `M6-final-review.md` §4 一致）：真编译/真启动未执行、per-node Stop 仍走 RunPanel、跨进程日志 e2e 仅单测、真实 ROSWORK smoke 未跑、日志内存 ring buffer、**e2e 全部 mock/dry-run，真链路无证据（假绿风险）**。
- Phase 5 PR #19 已合并（最终交付 head `1894626`，合并提交 `e37b96f`）。未经当前对话明确授权不 commit / 不 push。
