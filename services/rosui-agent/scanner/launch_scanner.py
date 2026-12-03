"""Launch-file discovery and file-level enabled-state detection."""

from __future__ import annotations

import os
import re
from datetime import datetime, timezone
from typing import Any

from ..security import canonical_path, relative_to, stable_id
from .package_scanner import IGNORED_DIRS
from .types import Diagnostic, LaunchInfo

LAUNCH_SUFFIXES = (".launch.py", ".launch.xml", ".launch.yaml", ".launch.yml")


def discover_launch_files(root: str) -> list[LaunchInfo]:
    results: dict[str, LaunchInfo] = {}
    for dirpath, dirnames, filenames in os.walk(canonical_path(root), followlinks=False):
        dirnames[:] = sorted(
            name
            for name in dirnames
            if name not in IGNORED_DIRS and not os.path.islink(os.path.join(dirpath, name))
        )
        for filename in filenames:
            if not filename.endswith(LAUNCH_SUFFIXES):
                continue
            path = os.path.join(dirpath, filename)
            if os.path.islink(path):
                continue
            absolute = canonical_path(path)
            relative = relative_to(root, absolute)
            package = _package_name(root, dirpath)
            results[absolute] = LaunchInfo(
                id=stable_id("launch", relative),
                path=absolute,
                relativePath=relative,
                packageName=package,
                kind=_kind(filename),
                size=os.path.getsize(absolute),
                modifiedAt=_iso_utc(os.path.getmtime(absolute)),
                enabled=_is_enabled(absolute),
            )
    return sorted(results.values(), key=lambda item: item.relativePath)


def launch_diagnostics(launches: list[LaunchInfo]) -> list[Diagnostic]:
    diagnostics: list[Diagnostic] = []
    for launch in launches:
        if launch.enabled:
            continue
        diagnostics.append(
            Diagnostic(
                id=stable_id(launch.relativePath, "launch-disabled"),
                rule="launch.file.disabled",
                severity="info",
                message="Launch file appears fully commented out or disabled.",
                file=launch.path,
                line=None,
                column=None,
                hint="Enable the file in source control if this launch target is needed.",
            )
        )
    return diagnostics


def _kind(filename: str) -> str:
    if filename.endswith(".launch.py"):
        return "python"
    if filename.endswith(".launch.xml"):
        return "xml"
    if filename.endswith((".launch.yaml", ".launch.yml")):
        return "yaml"
    return "unknown"


def _is_enabled(path: str) -> bool:
    try:
        with open(path, "r", encoding="utf-8") as handle:
            lines = handle.read().splitlines()
    except (OSError, UnicodeError):
        return False
    for line in lines:
        stripped = line.strip()
        if stripped and not stripped.startswith("#"):
            return True
    return False


def _package_name(root: str, directory: str) -> str | None:
    current = canonical_path(directory)
    root = canonical_path(root)
    while current.startswith(root.rstrip("/") + "/") or current == root:
        marker = os.path.join(current, "package.xml")
        if os.path.isfile(marker):
            name = _package_display_name(marker)
            if name:
                return name
        if current == root:
            break
        current = os.path.dirname(current)
    return None


def _package_display_name(path: str) -> str | None:
    import xml.etree.ElementTree as ET

    try:
        root = ET.parse(path).getroot()
    except (OSError, ET.ParseError):
        return None
    for child in root.iter("name"):
        if child.text and child.text.strip():
            return child.text.strip()
    return None


def _iso_utc(timestamp: float) -> str:
    return datetime.fromtimestamp(timestamp, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
