"""Compose package/launch/parameter indexes into a WorkspaceSnapshot."""

from __future__ import annotations

import os
import time
from datetime import datetime, timezone
from typing import Any

from ..param_index.yaml_index import index_yaml_file
from ..security import (
    AgentError,
    canonical_path,
    relative_to,
    stable_id,
    workspace_id_for_root,
)
from .launch_scanner import discover_launch_files, launch_diagnostics
from .package_scanner import IGNORED_DIRS, discover_packages
from .types import Diagnostic, LaunchInfo, ParamFileInfo, ParamSourceRef

PARAM_SUFFIXES = (".yaml", ".yml")


def scan_workspace(root: str) -> tuple[dict[str, Any], int]:
    """Scan *root* read-only and return ``(WorkspaceSnapshot, indexedFiles)``."""
    canonical = canonical_path(root)
    if not os.path.isdir(canonical):
        raise FileNotFoundError(canonical)

    packages = discover_packages(canonical)
    launches = discover_launch_files(canonical)
    package_by_dir = {
        os.path.dirname(package.path): package for package in packages
    }
    param_files, param_sources, param_diagnostics = _discover_params(
        canonical, package_by_dir
    )

    for package in packages:
        package.launchFiles = [
            item for item in launches if _within_package(item.path, package)
        ]
        package.parameterFiles = [
            item for item in param_files if _within_package(item.path, package)
        ]

    diagnostics = launch_diagnostics(launches)
    for package in packages:
        diagnostics.extend(package.diagnostics)
    diagnostics.extend(param_diagnostics)
    diagnostics.sort(key=lambda item: (item.rule, item.file or "", item.line or 0))

    indexed = len(packages) + len(launches) + len(param_files)
    return {
        "workspaceId": workspace_id_for_root(canonical),
        "root": canonical,
        "packages": [package.to_json() for package in packages],
        "launchFiles": [item.to_json() for item in launches],
        "parameterFiles": [item.to_json() for item in param_files],
        "paramSources": [ref.to_json() for ref in param_sources],
        "diagnostics": [item.to_json() for item in diagnostics],
        "scannedAt": _utc_now(),
    }, indexed


def _discover_params(
    root: str,
    package_by_dir: dict[str, Any],
) -> tuple[list[ParamFileInfo], list[ParamSourceRef], list[Diagnostic]]:
    files: dict[str, ParamFileInfo] = {}
    sources: list[ParamSourceRef] = []
    diagnostics: list[Diagnostic] = []
    for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
        dirnames[:] = sorted(
            name
            for name in dirnames
            if name not in IGNORED_DIRS and not os.path.islink(os.path.join(dirpath, name))
        )
        for filename in sorted(filenames):
            if not filename.endswith(PARAM_SUFFIXES):
                continue
            path = os.path.join(dirpath, filename)
            if os.path.islink(path):
                continue
            absolute = canonical_path(path)
            package_name = _package_for_path(absolute, package_by_dir)
            try:
                info, refs, notes = index_yaml_file(
                    root, absolute, package_name=package_name
                )
            except AgentError as exc:
                info, refs = _textual_yaml_fallback(root, absolute, package_name)
                info.parseStatus = "partial"
                notes = [
                    Diagnostic(
                        id=stable_id(os.path.relpath(absolute, root), "yaml-parse-failed"),
                        rule="yaml.parse",
                        severity="warning",
                        message=exc.message,
                        file=absolute,
                        line=None,
                        column=None,
                        hint=None,
                    )
                ]
            files[absolute] = info
            sources.extend(refs)
            diagnostics.extend(notes)
    return (
        sorted(files.values(), key=lambda item: item.relativePath),
        sorted(sources, key=lambda item: (item.relativePath, item.line, item.column)),
        diagnostics,
    )


def _textual_yaml_fallback(
    root: str, path: str, package_name: str | None
) -> tuple[Any, list[Any]]:
    """Keep textual key indexing when safe YAML parsing is deliberately skipped."""
    return index_yaml_file(root, path, package_name=package_name, parse_yaml=False)[:2]


def _package_for_path(path: str, package_by_dir: dict[str, Any]) -> str | None:
    current = os.path.dirname(path)
    root = os.path.dirname(current)
    while current and current != root:
        package = package_by_dir.get(current)
        if package is not None:
            return package.name
        current = os.path.dirname(current)
    return None


def _within_package(path: str, package: Any) -> bool:
    package_dir = os.path.dirname(package.path)
    return path == package_dir or path.startswith(package_dir.rstrip("/") + "/")


def _utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
