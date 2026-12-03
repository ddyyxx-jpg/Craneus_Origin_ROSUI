# M6 Phase 2-M2 验收报告 — 参数写回 / 设置 / 轮询 watcher / 真执行链 / protocol 2

- 日期：2026-12-03（Asia/Shanghai）
- 基线：`main@edc1c32`（`edc1c32eb21e9876623f4173b839ea7c5c36f45b`；PR #8 已用普通 merge 合并，state=`MERGED`，mergedAt=`2026-12-03T01:25:09Z`，mergeCommit=`edc1c32`，远端 main=head=`edc1c32`）+ 分支 `feat/m6-phase2-m2-full`
- 状态：S1–S6 全量完成并通过 review 修复，`m2-gate8`（2026-12-03 14:01 CST，12 项串行 exit 0，HEAD 全程钉住 `4b13df3`）组合通过；**M2 PR #9 已创建并推送 review 修复（初始 head `d9bbe7b`；最终 head 以 PR `headRefOid` 为准），交用户审，不 merge**。`m2-gate6`（2026-12-03 12:59 CST）、`m2-gate4`（2026-12-03 12:25 CST）与 `m2-gate3`（2026-12-03 10:21 CST）为历史基线。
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
| S4 watcher | 复用 `POST /api/workspace/scan` 只读轮询、去抖 200–300ms（默认间隔 1000ms 时 250ms）、无 SSE | `apps/web/src/workspace/useParamWatcher.ts` 与 `useParamWatcher.test.ts` |
| S5 执行链 | 固定模板 plan/start/stop/processes、`allowExecute` 守卫、PGID + starttime 回收 | `services/rosui-agent/execution/{__init__.py,templates.py,process.py}`、`services/rosui-agent/api/execution_routes.py`、`services/rosui-agent/tests/agent/test_execution_routes.py`、`apps/web/src/execution/**`（`model.ts`、`RunPanel.tsx`、`RunPanel.test.tsx`）、`apps/web/src/services/m2Client.ts`、`e2e/m6-run.spec.ts` |
| S6 只读 smoke | 真实 ROSWORK 只读扫描与报告 | `scripts/roswork-smoke.py`、`docs/reviews/M6-phase2-m2-roswork-smoke.md` |

## 3. 协议边界

- 两个新路由族 `param_write_routes` / `execution_routes` 沿用 `{ ok, data?, error? }` envelope；成功 `data.protocol=2`，失败仍为 `{ ok:false, error }`，无 `data.protocol`。
- 写回 API：`preview` 只读、返回 `before/after/unifiedDiff`；`write` 中 `dryRun` 默认 true，`allowWrite` 可省略（缺省 false，更安全，不传即不写），`dryRun=false && allowWrite!==true` → `WRITE_DISABLED`（复用既有码）。执行链 `dryRun` 默认 true，`allowExecute` 守卫，模板枚举、拒绝 shell 元字符、无 sudo。
- M1/protocol 1 冻结不变：health `protocol:1/mode:'m1'`；既有 envelope/ErrorCode/DTO/token/loopback 8787/白名单 realpath/备份命名与原子写语义不变；不新增 `TIMEOUT`/`UNAVAILABLE` 或任何 ErrorCode。
- 设置载体为前端 localStorage key `rosui.m2.settings.v1`：默认 `allowProductionWrite=false`、`vscodeDryRun=true`、`watcherEnabled=false`、`watcherIntervalMs=1000`（clamp 300–5000）、`executionDryRun=true`；不进 GraphIR、不改 protocol 1 DTO。`allowProductionWrite` 是前端设置层开关（决定是否发送 `allowWrite=true`），服务端不识别，只强制 `allowWrite` 与 `dryRun` 双守卫。

## 4. 门禁表（`m2-gate8`，2026-12-03 14:01 CST，12 项串行 exit 0，HEAD 全程钉住 `4b13df3`）

> 历史基线 `m2-gate6`（2026-12-03 12:59 CST，12 项串行 exit 0）：build 1.11s、vitest 27 files / 154 tests、Python agent 65 / project 23 / root 88、py_compile 13 个 py、e2e 2.1m、perf full 687.6ms / placeholder 277.1ms（dragAvg 0.0125/0.0125）；`m2-gate4`（2026-12-03 12:25 CST，12 项串行 exit 0）：build 1.09s、vitest 27 files / 150 tests、Python agent 65 / project 23 / root 88、py_compile 6 个本次改动 py、e2e 2.2m、perf full 667.9ms / placeholder 270.7ms（dragAvg 0.0125/0.0125）；`m2-gate3`（2026-12-03 10:21 CST，12 项串行 exit 0）：build 1.13s、vitest 27 files / 147 tests、Python agent 59 / project 23 / root 82、e2e 2.1m、perf full 671.9ms / placeholder 280.3ms（dragAvg 0.015/0.0125）；均仅作历史留存，不作当前权威。

| 项目 | 结果 |
|---|---|
| `corepack pnpm build` | exit 0；Vite 229 modules，1.11s |
| `corepack pnpm check` | exit 0；IR 5/5 |
| 全量 vitest | exit 0；27 files / 156 tests passed |
| Python unittest | agent 66 passed / 1 skipped（67 total，ROS smoke opt-in）/ project 23 passed / root 89 passed / 1 skipped（90 total），exit 0（root 为 `tests` 目录总数，三者不相加） |
| `python3 -m py_compile` | 本次改动 4 个 py 通过，pyc 输出 /tmp，exit 0 |
| `server.py --help` | exit 0 |
| 默认全量 e2e | `node node_modules/@playwright/test/cli.js test --workers=1` exit 0；73 tests → 71 passed + 2 skipped + 0 failed（132s / 2.2m） |
| M2 spec | `m6-param-open` 2/2、`m6-param-write` 3/3、`m6-run` 3/3 |
| 隔离 perf e2e | `ROSUI_PERF=1 node node_modules/@playwright/test/cli.js test e2e/perf.spec.ts --workers=1` exit 0；2 passed；full firstFrame 685ms / placeholder 278.4ms，dragAvg 0.015/0.0125，200 节点 / 149 连线 |
| `git diff --check` | exit 0 |
| 端口/进程终态 | 5180/9090/8787 无监听、无残留进程 |
| ROSWORK 只读 smoke | exit 0；计数与只读证据见 §6 |

## 5. 测试计数小结

- 前端：全量 vitest 27 files / 156 tests passed；默认全量 e2e 73 tests / 71 passed + 2 skipped + 0 failed（132s / 2.2m）；隔离 perf 2 passed（full 685ms / placeholder 278.4ms，dragAvg 0.015/0.0125）。
- Python：agent 66 passed / 1 skipped（67 total，ROS smoke opt-in）/ project 23 / root discover 89 passed / 1 skipped（90 total）；本次改动 4 个 py 通过 `py_compile`（pyc 输出 /tmp）；`server.py --help` 0。
- M2 新增 e2e 覆盖：`m6-param-open` 2/2、`m6-param-write` 3/3、`m6-run` 3/3。
- 历史 M1 数字（`p2-gate-final5`：vitest 17 files / 107 tests、e2e 67→65+2/0、agent 32/project 23/discover 55）保留在 M1 验收报告中，不覆盖、不作为本轮结果。

## 6. 安全 / 隔离边界与 ROSWORK 只读 smoke

- YAML 写回只接受单键标量/单行数组；拒绝 alias、merge key、multiline、嵌套 map；target 必须匹配 `ParamSourceRef` + realpath 白名单；`expectedValue` 类型+值严格相等；失败原文件字节不变；备份+原子写沿用 M1 §4.7。
- 所有真实写回测试只用 `tempfile.TemporaryDirectory()` 或临时副本；ROSWORK 只读；生产写回受前端设置层 `allowProductionWrite`（默认 false，决定是否发送 `allowWrite=true`）与服务端 `allowWrite`/`dryRun` 双守卫约束，打开后仍需 UI 逐项确认；真执行默认 dry-run、`allowExecute` 守卫；进程注册表仅内存态；进程回收用进程组 + `/proc` starttime 防 PID 复用误杀。
- ROSWORK 只读 smoke：`timeout 300 python3 scripts/roswork-smoke.py --root /home/ddyyxx/ROSWORK` exit 0；packages 68、launchFiles 26、parameterFiles 269、paramSources 9159、diagnostics 0、indexedFiles 363、scanSeconds 0.495；前后 19 个样本 mtime/size 不变，未写任何源文件。详见 [`docs/reviews/M6-phase2-m2-roswork-smoke.md`](M6-phase2-m2-roswork-smoke.md)。

## 7. 风险与未做项

- 真执行默认 dry-run；未在 e2e 真跑 colcon/launch，真执行不进默认门禁。
- 进程注册表仅内存态，agent 重启后不持久。
- 生产写回受前端设置层 `allowProductionWrite`（默认 false，决定是否发送 `allowWrite=true`）与服务端 `allowWrite`/`dryRun` 双守卫约束；打开后仍需 UI 逐项确认，不静默覆盖外部改动。
- watcher 为只读轮询（去抖 200–300ms（默认间隔 1000ms 时 250ms），复用 `POST /api/workspace/scan`），无 SSE/WebSocket；不读取写入来源，无 origin token 回声抑制，不声称已实现自写回抑制回声；外部改动先提示 diff，不静默回写。
- M1/protocol 1 冻结不变、不新增 ErrorCode；M2 全部新语义由 protocol 2 附录承载。
- 未内置通用代码编辑器；大批量编辑在用户 VSCode 中完成。
- **PR #9 review 修复项（本轮已落地，非未做项）**：YAML 写回保留 CRLF 行尾（`\r\n`，混合行尾拒绝 `BAD_REQUEST`）、原子写保留原文件 mode（如 640→640）、未知 YAML tag 统一映射 `BAD_REQUEST`、integer 精度校验（int 字段拒绝 float/类型不符，写回后可 `safe_load` 单文档）；watcher 拆分轮询/防抖双 timer 且首次变化后轮询不中断；RunPanel 定时 `listProcesses` 识别自然退出并从 running 转 idle；`expectedValue` 改用 YAML 索引值（`source.value`）而非运行时值；执行链子进程 env 改为白名单 + plan env、模板命令用 `shutil.which` 解析绝对路径、ProcessRegistry 增加并发上限（8）与重复 start 防护。上述修复已纳入历史基线 `m2-gate4`，经 `m2-gate6` 复核，并由 `m2-gate8` 最终确认。

## 8. 发布方式

S1–S6 合成**单个 M2 PR #9** 已创建并推送 review 修复（初始 head `d9bbe7b`；最终 head 以 PR `headRefOid` 为准），交用户审，**不 merge**；review 修复已按用户授权推送，后续变更未经当前对话明确授权不再 push。
