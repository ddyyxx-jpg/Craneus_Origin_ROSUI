# M6 Phase2-M2 — ROSWORK 只读 smoke 报告

- 日期：2026-12-03（Asia/Shanghai）
- 写域：`scripts/roswork-smoke.py`、本报告；未改其它文件。
- 目标：复用 `services/rosui-agent/scanner` 对真实 `/home/ddyyxx/ROSWORK` 做一次只读扫描，记录命令、exit code、计数、耗时，以及前后「只读、未写入」证据。
- 边界：只读、未写入 ROSWORK 源文件 / `build` / `install` / `log`；未 commit/push/merge；未清理 `__pycache__`；未跑 Playwright/e2e；未用 sudo。

## 1. 脚本用法

```bash
# 默认 root：/home/ddyyxx/ROSWORK
python3 scripts/roswork-smoke.py

# 显式 root
python3 scripts/roswork-smoke.py --root /home/ddyyxx/ROSWORK

# 跳过 git 前后采样（仍做 mtime/size 抽样）
python3 scripts/roswork-smoke.py --skip-git-check
```

脚本行为：

- 仅调用现有只读扫描器 `rosui_agent.scanner.scan_workspace(root)`。
- 扫描器自身跳过 `.git`、`build`、`install`、`log`、`node_modules`、`.rosui` 及 symlink；脚本不写、不删、不创建这些目录或文件。
- 输出 JSON：`root` / `canonicalRoot` / `workspaceId` / `scannedAt` / `counts` / `timing` / `readOnly` / `verdict`。
- `counts` 包含包数（含 ignored 数）、launch 文件数、参数文件数、参数源数、诊断数（按 severity/rule 分组）、`indexedFiles`。
- `timing` 给出 `scanSeconds`（扫描器调用耗时）与 `totalSeconds`（进程总耗时）。
- `readOnly.changedSamplePaths` 为空、`gitStatusUnchanged=true` 时 `verdict=READ_ONLY_OK`；异常时 `verdict=READ_ONLY_SUSPECT` 且 exit 3；扫描失败 exit 1；root 非目录 exit 2。
- 脚本在导入前设 `sys.dont_write_bytecode=True`，避免 Python 在仓库侧写 `__pycache__`；使用 `_bootstrap.install()` 把 `services/rosui-agent` 注册为 `rosui_agent`，不改扫描器。

## 2. 真实 smoke 记录

命令（使用 `timeout` 作为扫描量过大的防护，实际未超时）：

```bash
timeout 300 python3 scripts/roswork-smoke.py --root /home/ddyyxx/ROSWORK
```

真实结果：

- `SMOKE_EXIT=0`，stderr 为空。
- `root=/home/ddyyxx/ROSWORK`，`canonicalRoot=/home/ddyyxx/ROSWORK`，`workspaceId=7af59211bdef9b5f`，`scannedAt=2026-12-03T01:34:35Z`。

计数：

| 项目 | 数值 |
|---|---:|
| packages | 68 |
| packagesIgnored | 0 |
| launchFiles | 26 |
| parameterFiles | 269 |
| paramSources | 9159 |
| diagnostics | 0 |
| diagnosticsBySeverity | `{}` |
| diagnosticsByRule | `{}` |
| indexedFiles | 363 |

耗时：

| 项目 | 数值 |
|---|---:|
| scanSeconds | 0.495 |
| totalSeconds | 0.503 |

## 3. 只读 / 未写入证据

前后检查由脚本自身在同一次运行内完成：

- 抽样 `samplePathCount=19`：root 自身、最多 6 个顶层目录、最多 12 个 `package.xml` / launch / 参数 YAML 文件；记录 `mtime_ns` 与 `size`。
- 扫描后再次抽样：`changedSamplePaths=[]`，即 19 个样本路径的 mtime/size 全部一致。
- git 检查：`git --no-optional-locks -C /home/ddyyxx/ROSWORK rev-parse --is-inside-work-tree` 前后均为 exit 128，stderr `fatal: 不是 Git 仓库（或者任何父目录）：.git`；`isRepo=false`。因此没有可比的 `git status` 输出，前后状态一致，`gitStatusUnchanged=true`。
- 最终 `verdict=READ_ONLY_OK`，脚本 exit 0。
- 辅助只读复核：`find /home/ddyyxx/ROSWORK -type d -name __pycache__ -newermt '2026-12-03 09:33:00'` 输出为空（exit 0），未见本次运行新增的 `__pycache__` 目录。

结论：**脚本对 `/home/ddyyxx/ROSWORK` 只读、未写入**；未触碰源文件、`build` / `install` / `log`，也未创建 symlink/缓存目录。

## 4. 验收命令

| 命令 | 结果 |
|---|---|
| `python3 -m py_compile scripts/roswork-smoke.py` | exit 0 |
| `timeout 300 python3 scripts/roswork-smoke.py --root /home/ddyyxx/ROSWORK` | exit 0；完整数字见 §2；`verdict=READ_ONLY_OK` |
| `git diff --check` | exit 0 |

## 5. 风险与限制

- `/home/ddyyxx/ROSWORK` 不是 git 仓库，因此「前后 git status 一致」只能以两次相同的 `isRepo=false` 探针表示；本次主要只读证据是 19 个路径的 mtime/size 抽样一致。
- 抽样不是全量哈希：理论上未抽中的路径若被其它进程修改，本脚本不会发现；脚本自身只调用只读扫描器与 `stat`/git 只读探针，不存在写入路径。
- 扫描器跳过 `build`/`install`/`log`/`.git`/`.rosui` 等目录，计数代表源文件视图，不代表这些被忽略目录的磁盘规模。
- `timeout 300` 只是外层防护；本次 0.503s 完成，未触发超时。
- 本次没有运行 Playwright/e2e、没有启动 agent/端口、没有 sudo、没有 commit/push/merge，也没有清理任何 `__pycache__`。
