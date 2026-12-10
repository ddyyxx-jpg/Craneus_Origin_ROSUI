# M6 Phase 6 计划：归档收尾（issue #20 文档口径 + mock 保真）

> 文档性质：Phase 6 归档收尾计划；改动范围 7 个文档（含 2 新建）+ 2 个 mock 文件，共 10 文件；不新增功能，不改产品协议 / 冻结契约，仅 mock 保真修复（issue #20）。
>
> 基线：`main@e37b96f`（Phase 5 PR #19 merge commit；**最终交付 head `1894626`**，合并提交 `e37b96f`）。工作分支：`feat/m6-phase6-archive`。Phase 6 PR #21 已创建（head `f51e96a`，OPEN，不 merge）。

## 1. 目标与范围

Phase 6 只做归档收尾，把 Phase 5 遗留的 issue #20 文档项、文档口径与 mock 保真风险表述统一，不扩大产品范围。

1. **修 issue #20 文档项**
   - `README.md`、`docs/reviews/M6-acceptance.md`、`docs/reviews/M6-final-review.md`、`docs/backlog.md`：Phase 5 权威口径（历史，p5-gate2）从旧交付字面量改为**最终交付 head `1894626`** 与**合并提交 `e37b96f`**（`e37b96f` 是 PR #19 merge commit）。门禁段落只说明当时执行 HEAD 属于 Phase 5 交付链，不写死未发生的后续 hash。
   - `docs/reviews/M6-acceptance.md`：残余 P2 数量改为**六条**，与 `docs/reviews/M6-final-review.md` §4 清单一致，包含「e2e 全部 mock/dry-run，真链路无证据（假绿风险）」。
   - `docs/M6-落地方案.md`：删除无来源 P5 前固定 perf 基准数值，统一为当前阈值语义 `placeholder < 0.85 × full`、`dragAvg ≤ full × 1.2`，并说明历史 perf 因测量浮动不作为固定基准。
2. **Phase 6 计划 / 验收文档**
   - 新建本计划与 `docs/reviews/M6-phase6-acceptance.md`。
   - `README.md` 补 Phase 6 状态与 Phase 6 PR #21 已创建（head `f51e96a`，OPEN，不 merge）；`docs/backlog.md` 新增 T-041。

**非范围**：不新增 UI / 协议 / 路由 / ErrorCode；不改 GraphIR v1、初始 5 节点 / 1 连线、M1–M4 冻结契约；不跑真编译 / 真启动 / 真 ROSWORK smoke；不 commit / 不 push。

## 2. 文档写域（disjoint）

| 文件 | Phase 6 动作 |
|---|---|
| `README.md` | Phase 6 状态 + PR #21 已创建（head `f51e96a`，OPEN，不 merge）；权威 HEAD 口径；文档入口补 Phase 6 计划/验收；backlog 索引扩到 T-041 |
| `docs/backlog.md` | T-040 口径统一；新增 T-041 |
| `docs/M6-落地方案.md` | perf 改为阈值语义 + 历史测量浮动说明 |
| `docs/reviews/M6-acceptance.md` | 权威 HEAD 口径；残余 P2 六条 |
| `docs/reviews/M6-final-review.md` | 权威 HEAD 口径 |
| `docs/M6-phase6-plan.md` | 本计划（新建） |
| `docs/reviews/M6-phase6-acceptance.md` | Phase 6 验收（新建） |

## 3. mock 保真与风险口径

- 默认 e2e 继续 mock agent / dry-run plan 驱动；**全绿只证明 mock/dry-run 路径**，不可推定为真链路通过。
- 六条残余 P2 与 `M6-final-review.md` §4 对齐：真编译/真启动未执行、per-node Stop 仍走 RunPanel、跨进程日志 e2e 仅单测、真实 ROSWORK smoke 未跑、日志内存 ring buffer、e2e 全 mock/dry-run 假绿风险。
- AC-4/8/9 真机部分仍 **NOT_RUN**（真扫 ROSWORK、真编译 / 真启动 RViz/Gazebo、真实进程启动与 `ps`/`/proc` 回收），按 D9 以“未执行 + 原因”结项。

## 4. 门禁与发布方式

- 文档验收：`grep -RInE '旧权威 HEAD 字面量|无来源 perf 基准字面量' README.md docs` 零命中（exit 1）；`git diff --check` 0。
- Phase 6 组合门禁（`p6-gate`，2026-12-10 18:06 CST 起，工作树基于 `e37b96f`，提交后最终 head `f51e96a`；门禁在最终内容复跑，12 项 exit 0）已完成：build 0（Vite 241 modules）；check 0（IR 5/5）；vitest 34 files / 207 tests；Python agent 104（103 passed + 1 skipped）/ project 23 / root 127（126 passed + 1 skipped）；`py_compile` 45 个 services/rosui-agent py 全通过（全仓 tracked 52）；默认全量 e2e 90 → 88 passed + 2 skipped + 0 failed（2.3m / 141s）；m6-run 12/12；隔离 perf 2 passed（full 679ms / placeholder 269.2ms）；`git diff --check` 0；tracked pyc = 0；端口/进程干净；初始 5 节点 / 1 连线。
- 发布方式：Phase 6 PR #21 已创建（head `f51e96a`，OPEN，不 merge）；未经当前对话明确授权不 commit / 不 push（包括 force-push / 建远端分支 / 推 tag）。

---

> 本计划仅归档收尾，不新增功能、不改产品协议 / 冻结契约，仅 mock 保真修复（issue #20），不重跑已合并 PR #19 的门禁结论；Phase 5 权威数字仍见 `docs/reviews/M6-acceptance.md` 与 `docs/reviews/M6-final-review.md`。
