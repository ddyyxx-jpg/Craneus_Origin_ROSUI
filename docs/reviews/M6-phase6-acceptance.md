# M6 Phase 6 验收报告（归档收尾）

> 基线：`main@e37b96f`（PR #19 merge commit，最终交付 head `1894626`）；分支 `feat/m6-phase6-archive`；Phase 6 PR #21 已创建（head `f51e96a`，OPEN，不 merge）。
>
> 范围：归档收尾，修 issue #20 文档项、补 Phase 6 计划与验收、统一 mock 保真风险口径；改动范围 7 个文档（含 2 新建）+ 2 个 mock 文件，共 10 文件；**无新功能，不改产品协议 / 冻结契约，仅 mock 保真修复（issue #20），不 commit / 不 push**。

## 1. issue #20 四项文档修复

| # | 修复项 | 结果 |
|---|---|---|
| 1 | `README.md`、`docs/reviews/M6-acceptance.md`、`docs/reviews/M6-final-review.md`、`docs/backlog.md` 中 Phase 5 权威口径（历史，p5-gate2）从旧字面量改为**最终交付 head `1894626` + 合并提交 `e37b96f`**（PR #19 merge commit），门禁段落不再写死未发生的后续 hash | ✅ 已改 |
| 2 | `M6-acceptance.md` 残余 P2 数量改为**六条**，与 `M6-final-review.md` §4 清单一致（含 e2e 全 mock/dry-run 假绿风险） | ✅ 已改 |
| 3 | `docs/M6-落地方案.md` 删除无来源 perf 固定基准，改为阈值语义 `placeholder < 0.85 × full`、`dragAvg ≤ full × 1.2`，并说明历史 perf 因测量浮动不作固定基准 | ✅ 已改 |
| 4 | `README.md` 补 Phase 6 状态与 Phase 6 PR #21 已创建（head `f51e96a`，OPEN，不 merge）；`docs/backlog.md` 新增 T-041 | ✅ 已改 |

## 2. 文档门禁（本轮实测）

| 项 | 命令 / 结果 |
|---|---|
| 旧字面量零命中 | `grep -RInE '旧权威 HEAD 字面量\|无来源 perf 基准字面量' README.md docs` → **exit 1**（无命中） |
| diff 检查 | `git diff --check` → **exit 0** |
| 改动范围 | 7 个文档（含 2 新建）+ `apps/web/src/workspace/mockTransport.ts`、`apps/web/src/workspace/mockTransport.test.ts` 2 个 mock 文件，共 10 文件；不改产品协议 / 冻结契约，仅 mock 保真修复（issue #20）；无 commit / push |

## 2.1 Phase 6 组合门禁（p6-gate 真实结果）

> 2026-12-10 18:06 CST 起，工作树基于 `e37b96f`，提交后最终 head `f51e96a`；门禁在最终内容复跑，12 项 exit 0。

| 项 | 实测结果 |
|---|---|
| build | exit 0（Vite 241 modules） |
| check | exit 0（IR 5/5） |
| vitest | 34 files / 207 tests |
| Python 测试 | agent 104（103 passed + 1 skipped）/ project 23 / root 127（126 passed + 1 skipped） |
| `py_compile` | 45 个 services/rosui-agent py 全通过（全仓 tracked 52） |
| 默认全量 e2e | 90 → 88 passed + 2 skipped + 0 failed（2.3m / 141s） |
| m6-run | 12/12 |
| 隔离 perf | 2 passed（full 679ms / placeholder 269.2ms） |
| `git diff --check` | exit 0 |
| tracked pyc | 0 |
| 端口/进程 | 干净 |
| 画布初始状态 | 5 节点 / 1 连线 |

## 3. 风险与边界

- **AC-4 真扫 ROSWORK smoke：NOT_RUN**（未获当前对话明确真扫授权）。
- **AC-8 真编译 / 真启动（含 RViz / Gazebo 真实拉起）：NOT_RUN**（同上）。
- **AC-9 真实节点进程启动与 `ps` / `/proc` 回收 smoke：NOT_RUN**（同上）。
- e2e 默认全为 mock / dry-run：覆盖 plan、fixture、日志状态机，**不等于真执行**；存在“假绿”风险，故与 final-review §4 第六项 P2 对齐并明确标注。
- 跨进程日志 e2e 仅单测覆盖、日志 ring buffer 仅内存、per-node Stop 仍走 RunPanel：均为既有 P2，Phase 6 不修。
- 发布边界：PR #19 已合并于 `e37b96f`；Phase 6 PR #21 已创建（head `f51e96a`，OPEN，不 merge），未经当前对话明确授权不 commit / push。

## 4. 结论

Phase 6 文档项已按 issue #20 口径收尾：Phase 5 权威口径（历史）为 head `1894626` / 合并提交 `e37b96f`，残余 P2 统一为六条，perf 改为阈值语义，计划与验收文档齐备。**文档层面 PASS（grep 零命中、diff check 0）；组合门禁 p6-gate 12 项 exit 0 已回填（见 §2.1）。Phase 6 PR #21 已创建（head `f51e96a`，OPEN，不 merge）。**
