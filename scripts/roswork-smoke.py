#!/usr/bin/env python3
"""Read-only ROSWORK smoke scan.

Runs the existing ``rosui-agent`` workspace scanner against a chosen root and
prints counts plus timing.  The scanned root is never written to: only file
metadata and git status are sampled before/after the scan for evidence.
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import os
import subprocess
import sys
import time
from collections import Counter
from pathlib import Path
from typing import Any

# Do not let imports create __pycache__ beside the scanned source tree.
sys.dont_write_bytecode = True

DEFAULT_ROOT = "/home/ddyyxx/ROSWORK"
AGENT_DIR_NAME = "rosui-agent"
AGENT_PACKAGE = "rosui_agent"
MAX_TOP_DIRS = 6
MAX_SAMPLE_FILES = 12
MAX_GIT_LINES = 40


def _load_agent_package() -> None:
    """Register the hyphenated ``services/rosui-agent`` dir as ``rosui_agent``."""
    if AGENT_PACKAGE in sys.modules:
        return
    repo_root = Path(__file__).resolve().parent.parent
    bootstrap = repo_root / "services" / AGENT_DIR_NAME / "tests" / "_bootstrap.py"
    if not bootstrap.is_file():
        raise FileNotFoundError(f"agent bootstrap not found: {bootstrap}")
    spec = importlib.util.spec_from_file_location("_rosui_agent_bootstrap", bootstrap)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"cannot load agent bootstrap: {bootstrap}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module.install()


_load_agent_package()

from rosui_agent.scanner import scan_workspace  # noqa: E402
from rosui_agent.scanner.launch_scanner import LAUNCH_SUFFIXES  # noqa: E402
from rosui_agent.scanner.package_scanner import IGNORED_DIRS  # noqa: E402
from rosui_agent.scanner.workspace import PARAM_SUFFIXES  # noqa: E402


def sample_paths(root: Path) -> list[str]:
    """Pick a bounded, deterministic set of paths for mtime/size sampling."""
    paths: list[str] = [str(root)]
    try:
        top_dirs = sorted(
            child
            for child in root.iterdir()
            if child.is_dir()
            and not child.is_symlink()
            and child.name not in IGNORED_DIRS
        )
    except OSError:
        top_dirs = []
    paths.extend(str(child) for child in top_dirs[:MAX_TOP_DIRS])

    candidates: list[str] = []
    for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
        dirnames[:] = sorted(
            name
            for name in dirnames
            if name not in IGNORED_DIRS
            and not os.path.islink(os.path.join(dirpath, name))
        )
        for filename in sorted(filenames):
            if not (filename == "package.xml" or filename.endswith(LAUNCH_SUFFIXES + PARAM_SUFFIXES)):
                continue
            path = os.path.join(dirpath, filename)
            if os.path.islink(path):
                continue
            candidates.append(path)
            if len(candidates) >= MAX_SAMPLE_FILES:
                break
        if len(candidates) >= MAX_SAMPLE_FILES:
            break
    paths.extend(candidates)

    unique: list[str] = []
    seen: set[str] = set()
    for path in paths:
        if path not in seen:
            seen.add(path)
            unique.append(path)
    return unique


def stat_paths(paths: list[str]) -> dict[str, dict[str, Any]]:
    """Read mtime_ns/size without following symlinks."""
    result: dict[str, dict[str, Any]] = {}
    for path in paths:
        try:
            stat = os.stat(path, follow_symlinks=False)
            result[path] = {"mtime_ns": stat.st_mtime_ns, "size": stat.st_size}
        except OSError as exc:
            result[path] = {"error": f"{type(exc).__name__}: {exc}"}
    return result


def git_state(root: Path, enabled: bool) -> dict[str, Any]:
    """Sample git status read-only; ``--no-optional-locks`` avoids index writes."""
    if not enabled:
        return {"checked": False}
    try:
        probe = subprocess.run(
            [
                "git",
                "--no-optional-locks",
                "-C",
                str(root),
                "rev-parse",
                "--is-inside-work-tree",
            ],
            capture_output=True,
            text=True,
            check=False,
        )
    except OSError as exc:
        return {"checked": True, "isRepo": False, "error": f"{type(exc).__name__}: {exc}"}
    if probe.returncode != 0 or probe.stdout.strip() != "true":
        return {
            "checked": True,
            "isRepo": False,
            "exitCode": probe.returncode,
            "stderr": probe.stderr.strip()[:500],
        }
    try:
        status = subprocess.run(
            [
                "git",
                "--no-optional-locks",
                "-C",
                str(root),
                "status",
                "--porcelain=v1",
                "--untracked-files=no",
            ],
            capture_output=True,
            text=True,
            check=False,
        )
    except OSError as exc:
        return {"checked": True, "isRepo": True, "error": f"{type(exc).__name__}: {exc}"}
    lines = status.stdout.splitlines()
    return {
        "checked": True,
        "isRepo": True,
        "exitCode": status.returncode,
        "lineCount": len(lines),
        "porcelain": lines[:MAX_GIT_LINES],
        "truncated": len(lines) > MAX_GIT_LINES,
        "stderr": status.stderr.strip()[:500],
    }


def same_git_state(before: dict[str, Any], after: dict[str, Any]) -> bool:
    if before.get("isRepo") is not True or after.get("isRepo") is not True:
        return before == after
    keys = ("exitCode", "lineCount", "porcelain", "truncated", "stderr")
    return all(before.get(key) == after.get(key) for key in keys)


def emit(payload: dict[str, Any]) -> None:
    print(json.dumps(payload, indent=2, ensure_ascii=False, sort_keys=False))


def main() -> int:
    started = time.perf_counter()
    parser = argparse.ArgumentParser(
        description="Read-only smoke scan of a ROS workspace root using rosui-agent scanner."
    )
    parser.add_argument(
        "--root",
        default=DEFAULT_ROOT,
        help=f"workspace root to scan read-only (default: {DEFAULT_ROOT})",
    )
    parser.add_argument(
        "--skip-git-check",
        action="store_true",
        help="skip the before/after git status sample",
    )
    args = parser.parse_args()

    root = Path(args.root).expanduser().resolve()
    if not root.is_dir():
        emit({"error": "ROOT_NOT_DIRECTORY", "root": str(root)})
        return 2

    paths = sample_paths(root)
    stat_before = stat_paths(paths)
    git_before = git_state(root, enabled=not args.skip_git_check)

    scan_started = time.perf_counter()
    try:
        snapshot, indexed_files = scan_workspace(str(root))
    except Exception as exc:  # noqa: BLE001 - report any scanner failure honestly
        scan_seconds = time.perf_counter() - scan_started
        emit(
            {
                "root": str(root),
                "error": f"{type(exc).__name__}: {exc}",
                "timing": {
                    "scanSeconds": round(scan_seconds, 3),
                    "totalSeconds": round(time.perf_counter() - started, 3),
                },
                "readOnly": {
                    "changedSamplePaths": [],
                    "gitStatusUnchanged": True,
                },
                "verdict": "SCAN_FAILED",
            }
        )
        return 1
    scan_seconds = time.perf_counter() - scan_started

    stat_after = stat_paths(paths)
    git_after = git_state(root, enabled=not args.skip_git_check)
    changed = [
        {"path": path, "before": stat_before.get(path), "after": stat_after.get(path)}
        for path in paths
        if stat_before.get(path) != stat_after.get(path)
    ]
    git_unchanged = same_git_state(git_before, git_after)
    read_only_ok = not changed and git_unchanged

    diagnostics = snapshot.get("diagnostics", [])
    packages = snapshot.get("packages", [])
    emit(
        {
            "root": str(root),
            "canonicalRoot": snapshot.get("root"),
            "workspaceId": snapshot.get("workspaceId"),
            "scannedAt": snapshot.get("scannedAt"),
            "counts": {
                "packages": len(packages),
                "packagesIgnored": sum(1 for item in packages if item.get("ignored")),
                "launchFiles": len(snapshot.get("launchFiles", [])),
                "parameterFiles": len(snapshot.get("parameterFiles", [])),
                "paramSources": len(snapshot.get("paramSources", [])),
                "diagnostics": len(diagnostics),
                "diagnosticsBySeverity": dict(Counter(item.get("severity") for item in diagnostics)),
                "diagnosticsByRule": dict(Counter(item.get("rule") for item in diagnostics)),
                "indexedFiles": indexed_files,
            },
            "timing": {
                "scanSeconds": round(scan_seconds, 3),
                "totalSeconds": round(time.perf_counter() - started, 3),
            },
            "readOnly": {
                "ignoredDirs": sorted(IGNORED_DIRS),
                "samplePathCount": len(paths),
                "changedSamplePaths": changed,
                "gitBefore": git_before,
                "gitAfter": git_after,
                "gitStatusUnchanged": git_unchanged,
            },
            "verdict": "READ_ONLY_OK" if read_only_ok else "READ_ONLY_SUSPECT",
        }
    )
    return 0 if read_only_ok else 3


if __name__ == "__main__":
    raise SystemExit(main())
