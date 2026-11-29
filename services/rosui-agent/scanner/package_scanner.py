"""package.xml discovery and parsing with stdlib only."""

from __future__ import annotations

import os
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from typing import Any, Iterable

from ..security import canonical_path, relative_to, stable_id
from .types import Diagnostic, LaunchInfo, ParamFileInfo

IGNORED_DIRS = frozenset({".git", "build", "install", "log", "node_modules", ".rosui"})


@dataclass
class Package:
    name: str
    path: str
    relativePath: str
    buildType: str | None
    version: str | None
    ignored: bool
    launchFiles: list[LaunchInfo] = field(default_factory=list)
    parameterFiles: list[ParamFileInfo] = field(default_factory=list)
    diagnostics: list[Diagnostic] = field(default_factory=list)

    def to_json(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "path": self.path,
            "relativePath": self.relativePath,
            "buildType": self.buildType,
            "version": self.version,
            "ignored": self.ignored,
            "launchFiles": [item.to_json() for item in self.launchFiles],
            "parameterFiles": [item.to_json() for item in self.parameterFiles],
            "diagnostics": [item.to_json() for item in self.diagnostics],
        }


def discover_packages(root: str) -> list[Package]:
    """Find every package.xml below *root*, without following symlinks."""
    root = canonical_path(root)
    results: list[Package] = []
    for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
        dirnames[:] = sorted(
            name for name in dirnames if name not in IGNORED_DIRS and not _is_link(dirpath, name)
        )
        if "package.xml" not in filenames:
            continue
        path = os.path.join(dirpath, "package.xml")
        if _is_link(dirpath, "package.xml"):
            continue
        package = _parse_package(root, path)
        if package is not None:
            results.append(package)
    results.sort(key=lambda item: (item.relativePath, item.name))
    return results


def _parse_package(root: str, path: str) -> Package | None:
    relative = relative_to(root, path)
    try:
        tree = ET.parse(path)
    except (OSError, ET.ParseError) as exc:
        return Package(
            name=os.path.basename(os.path.dirname(path)) or "unknown",
            path=canonical_path(path),
            relativePath=relative,
            buildType=None,
            version=None,
            ignored=os.path.exists(os.path.join(os.path.dirname(path), "COLCON_IGNORE")),
            diagnostics=[
                Diagnostic(
                    id=stable_id(relative, "package-xml-invalid"),
                    rule="package.xml.parse",
                    severity="error",
                    message=f"Failed to parse package.xml: {exc}",
                    file=canonical_path(path),
                    line=None,
                    column=None,
                    hint=None,
                )
            ],
        )
    element = tree.getroot()
    name = _text(element, "name") or os.path.basename(os.path.dirname(path)) or "unknown"
    build_type = _dependency(element, "buildtool_depend")
    version = _text(element, "version")
    return Package(
        name=name,
        path=canonical_path(path),
        relativePath=relative,
        buildType=build_type,
        version=version,
        ignored=os.path.exists(os.path.join(os.path.dirname(path), "COLCON_IGNORE")),
    )


def _text(element: ET.Element, tag: str) -> str | None:
    for child in element.iter(tag):
        if child.text and child.text.strip():
            return child.text.strip()
    return None


def _dependency(element: ET.Element, tag: str) -> str | None:
    for child in element.iter(tag):
        if child.attrib.get("condition"):
            continue
        if child.text and child.text.strip():
            return child.text.strip()
    return None


def _is_link(parent: str, name: str) -> bool:
    return os.path.islink(os.path.join(parent, name))
