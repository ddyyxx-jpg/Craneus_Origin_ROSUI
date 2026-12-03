# M6 Phase 2-M2 验收报告 — 参数写回 / 设置 / 轮询 watcher / 真执行链 / protocol 2

- 日期：2026-12-03（Asia/Shanghai）
- 基线：`main@edc1c32`（`edc1c32eb21e9876623f4173b839ea7c5c36f45b`；PR #8 已用普通 merge 合并，state=`MERGED`，mergedAt=`2026-12-03T01:25:09Z`，mergeCommit=`edc1c32`，远端 main=head=`edc1c32`）+ 分支 `feat/m6-phase2-m2-full`
- 状态：S1–S6 全量完成，`m2-gate3`（2026-12-03 10:21 CST，12 项串行 exit 0）组合通过；**M2 PR 待创建/交用户审，不 merge**。不写死尚未发生的 M2 commit/PR hash，最终 head 以 PR `headRefOid` 为准。
- 关联：[`docs/M6-phase2-m2-plan.md`](../M6-phase2-m2-plan.md)、[`docs/M6-phase2-protocol2.md`](../M6-phase2-protocol2.md)（M2 / protocol 2 正式附录）、[`docs/M6-phase2-contract.md`](../M6-phase2-contract.md)（M1/protocol 1 冻结不变）、[`docs/reviews/M6-phase2-m2-roswork-smoke.md`](M6-phase2-m2-roswork-smoke.md)、[`docs/reviews/M6-phase2-m1-acceptance.md`](M6-phase2-m1-acceptance.md)（M1 历史交付）。

## 1. 范围与非范围

**范围**：S1 YAML 单键写回核心；S2 参数写回 API + protocol 2 附录；S3 前端 diff 预览/逐项确认/可编辑新值/VSCode 打开 + 应用设置；S4 轮询 watcher；S5 真执行链（build/launch/node/visualizer 固定模板，默认 dry-run）；S6 ROSWORK 只读 smoke。

**非范围**：不改 M1/protocol 1 的任何冻结条款（health 仍 `protocol:1/mode:'m1'`）；不新增 ErrorCode；不引入 SSE/WebSocket；不内置大编辑器（VSCode 打开为入口，git 插件由用户 VSCode 自行处理）；默认门禁不真跑 colcon/launch；不写 ROSWORK 源文件/build/install/log；M2 PR 不自行 merge。

## 2. 交付清单（文件 / 模块）

| 步骤 | 模块 | 主要文件 |
|---|---|---|
| S1 写回核心 | YAML 单键定位、preview/rewrite、备份+原子写 | `services/rosui-agent/param_write/{__init__.py,yaml_rewrite.py}`、`services/rosui-agent/tests/agent/test_yaml_rewrite.py` |
| S2 写回 API | `POST /api/param/write/preview`、`POST /api/param/write`；路由注册 | `services/rosui-agent/api/param_write_routes.py`、`services/rosui-agent/tests/agent/test_param_write_routes.py`、`services/rosui-agent/server.py`；附录 `docs/M6-phase2-protocol2.md` |
| S3 前端写回/设置 | diff 预览、逐项确认、可编辑新值、VSCode 打开、设置面板、M2 client | `apps/web/src/paramWrite/**`（`model.ts`、`ParamWriteDialog.tsx`、`interaction.test.ts` 等）、`apps/web/src/settings/**`（`store.ts`、`SettingsPanel.tsx`）、`apps/web/src/services/m2Client.ts`、`apps/web/src/services/agentClient.ts`、`apps/web/src/paramNodes/**`、`apps/web/src/workspace/store.ts`、`e2e/m6-param-write.spec.ts` |
| S4 watcher | 复用 `POST /api/workspace/scan` 轮询、去抖 250ms、无 SSE | `apps/web/src/workspace/useParamWatcher.ts` 与 `useParamWatcher.test.ts` |
| S5 执行链 | 固定模板 plan/start/stop/processes、`allowExecute` 守卫、PGID + starttime 回收 | `services/rosui-agent/execution/{__init__.py,templates.py,process.py}`、`services/rosui-agent/api/execution_routes.py`、`services/rosui-agent/tests/agent/test_execution_routes.py`、`apps/web/src/execution/**`（`model.ts`、`RunPanel.tsx`、`RunPanel.test.tsx`）、`apps/web/src/services/m2Client.ts`、`e2e/m6-run.spec.ts` |
| S6 只读 smoke | 真实 ROSWORK 只读扫描与报告 | `scripts/roswork-smoke.py`、`docs/reviews/M6-phase2-m2-roswork-smoke.md` |

## 3. 协议边界

- 两个新路由族 `param_write_routes` / `execution_routes` 沿用 `{ ok, data?, error? }` envelope；成功 `data.protocol=2`，失败仍为 `{ ok:false, error }`，无 `data.protocol`。
- 写回 API：`preview` 只读、返回 `before/after/unifiedDiff`；`write` 中 `dryRun` 默认 true，`dryRun=false && allowWrite!==true` → `WRITE_DISABLED`（复用既有码）。执行链 `dryRun` 默认 true，`allowExecute` 守卫，模板枚举、拒绝 shell 元字符、无 sudo。
- M1/protocol 1 冻结不变：health `protocol:1/mode:'m1'`；既有 envelope/ErrorCode/DTO/token/loopback 8787/白名单 realpath/备份命名与原子写语义不变；不新增 `TIMEOUT`/`UNAVAILABLE` 或任何 ErrorCode。
- 设置载体为前端 localStorage key `rosui.m2.settings.v1`：默认 `allowProductionWrite=false`、`vscodeDryRun=true`、`watcherEnabled=false`、`watcherIntervalMs=1000`（clamp 300–5000）、`executionDryRun=true`；不进 GraphIR、不改 protocol 1 DTO。

## 4. 门禁表（`m2-gate3`，2026-12-03 10:21 CST，12 项串行 exit 0）

| 项目 | 结果 |
|---|---|
| `corepack pnpm build` | exit 0；Vite 229 modules，1.13s |
| `corepack pnpm check` | exit 0；IR 5/5 |
| 全量 vitest | exit 0；27 files / 147 tests passed |
| Python unittest | agent 59 / project 23 / root 82 passed，exit 0（root 为 `tests` 目录总数，三者不相加） |
| `python3 -m py_compile` | 12 个新增/改动 py，exit 0 |
| `server.py --help` | exit 0 |
| 默认全量 e2e | exit 0；73 tests → 71 passed + 2 skipped + 0 failed，2.1m |
| M2 spec | `m6-param-open` 2/2、`m6-param-write` 3/3、`m6-run` 3/3 |
| 隔离 perf e2e | exit 0；2 passed；full firstFrame 671.9ms / placeholder 280.3ms，dragAvg 0.015/0.0125，200 节点 / 149 连线 |
| `git diff --check` | exit 0 |
| 端口/进程终态 | 5180/9090/8787 无监听、无残留进程 |
| ROSWORK 只读 smoke | exit 0；计数与只读证据见 §6 |

## 5. 测试计数小结

- 前端：全量 vitest 27 files / 147 tests passed；默认全量 e2e 73 tests / 71 passed + 2 skipped + 0 failed；隔离 perf 2 passed。
- Python：agent 59 / project 23 / root discover 82 passed；12 个新增/改动 py 通过 `py_compile`；`server.py --help` 0。
- M2 新增 e2e 覆盖：`m6-param-open` 2/2、`m6-param-write` 3/3、`m6-run` 3/3。
- 历史 M1 数字（`p2-gate-final5`：vitest 17 files / 107 tests、e2e 67→65+2/0、agent 32/project 23/discover 55）保留在 M1 验收报告中，不覆盖、不作为本轮结果。

## 6. 安全 / 隔离边界与 ROSWORK 只读 smoke

- YAML 写回只接受单键标量/单行数组；拒绝 alias、merge key、multiline、嵌套 map；target 必须匹配 `ParamSourceRef` + realpath 白名单；`expectedValue` 类型+值严格相等；失败原文件字节不变；备份+原子写沿用 M1 §4.7。
- 所有真实写回测试只用 `tempfile.TemporaryDirectory()` 或临时副本；ROSWORK 只读；生产写回默认关闭、打开后仍需 UI 逐项确认；真执行默认 dry-run、`allowExecute` 守卫；进程注册表仅内存态；进程回收用进程组 + `/proc` starttime 防 PID 复用误杀。
- ROSWORK 只读 smoke：`timeout 300 python3 scripts/roswork-smoke.py --root /home/ddyyxx/ROSWORK` exit 0；packages 68、launchFiles 26、parameterFiles 269、paramSources 9159、diagnostics 0、indexedFiles 363、scanSeconds 0.495；前后 19 个样本 mtime/size 不变，未写任何源文件。详见 [`docs/reviews/M6-phase2-m2-roswork-smoke.md`](M6-phase2-m2-roswork-smoke.md)。

## 7. 风险与未做项

- 真执行默认 dry-run；未在 e2e 真跑 colcon/launch，真执行不进默认门禁。
- 进程注册表仅内存态，agent 重启后不持久。
- 生产写回默认关闭；打开后仍需 UI 逐项确认，不静默覆盖外部改动。
- watcher 为轮询（去抖 250ms，复用 `POST /api/workspace/scan`），无 SSE/WebSocket；外部改动先提示 diff，不静默回写。
- M1/protocol 1 冻结不变、不新增 ErrorCode；M2 全部新语义由 protocol 2 附录承载。
- 未内置通用代码编辑器；大批量编辑在用户 VSCode 中完成。

## 8. 发布方式

S1–S6 合成**单个 M2 PR**，待创建并交用户审，**不 merge**；未经当前对话明确授权不 push。不写死尚未发生的 M2 commit/PR hash，最终 head 以 PR `headRefOid` 为准。
