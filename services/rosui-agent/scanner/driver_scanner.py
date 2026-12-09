"""Static scan of ROS 2 launch files for driver nodes (M3 / protocol 3).

Only ``.launch.xml`` and ``.launch.py`` sources are parsed.  A commented-out
XML ``<node>`` block, a Python ``# Node(...)`` line or an explicit
``condition=`` that evaluates to a literal false is reported as disabled.
Parse failures degrade to warnings and never abort the scan.
"""

from __future__ import annotations

import os
import re
from typing import Any

import defusedxml.ElementTree as ET
from defusedxml.common import DefusedXmlException

from ..security import canonical_path, relative_to, stable_id
from .package_scanner import IGNORED_DIRS
from .types import DriverInfo

LAUNCH_SUFFIXES = (".launch.xml", ".launch.py")
MAX_LAUNCH_BYTES = 1024 * 1024


def scan_drivers(root: str) -> dict[str, Any]:
    """Return protocol-3 driver scan data with warnings (never raises)."""
    root = canonical_path(root)
    drivers: list[DriverInfo] = []
    warnings: list[str] = []
    try:
        if not os.path.isdir(root):
            raise FileNotFoundError(root)
        for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
            dirnames[:] = sorted(
                name
                for name in dirnames
                if name not in IGNORED_DIRS
                and not os.path.islink(os.path.join(dirpath, name))
            )
            for filename in sorted(filenames):
                if not filename.endswith(LAUNCH_SUFFIXES):
                    continue
                path = os.path.join(dirpath, filename)
                if os.path.islink(path):
                    continue
                try:
                    relative = relative_to(root, path)
                    if os.stat(path).st_size > MAX_LAUNCH_BYTES:
                        warnings.append(f"skipping {relative}: launch file exceeds 1MB limit")
                        continue
                    with open(path, "r", encoding="utf-8") as handle:
                        text = handle.read(MAX_LAUNCH_BYTES + 1)
                    if len(text.encode("utf-8")) > MAX_LAUNCH_BYTES:
                        warnings.append(f"skipping {relative}: launch file exceeds 1MB limit")
                        continue
                except (OSError, UnicodeError, ValueError) as exc:
                    warnings.append(f"failed to read {relative}: {type(exc).__name__}")
                    continue
                if filename.endswith(".launch.xml"):
                    found = _parse_xml(text, relative, warnings)
                else:
                    found = _parse_python(text, relative)
                drivers.extend(found)
    except (OSError, ValueError) as exc:
        warnings.append(f"driver scan failed: {type(exc).__name__}")
    drivers.sort(key=lambda item: (item.sourcePath, item.sourceLine, item.id))
    return {"drivers": [item.to_json() for item in drivers], "warnings": warnings}


def _parse_xml(text: str, relative: str, warnings: list[str] | None = None) -> list[DriverInfo]:
    results: list[DriverInfo] = []
    warnings = warnings if warnings is not None else []
    lines = text.splitlines()
    local_name = os.path.basename(relative)
    try:
        tree = ET.fromstring(text)
    except (ET.ParseError, DefusedXmlException):
        # A broken file still yields commented candidates via a text fallback.
        results.extend(_disabled_xml_blocks(lines, relative))
        warnings.append("invalid XML launch syntax")
        return results

    active: set[int] = set()
    for node in tree.iter("node"):
        attrs = {key.lower(): value for key, value in node.attrib.items()}
        pkg = attrs.get("pkg", "")
        executable = attrs.get("exec", "")
        name = attrs.get("name", "") or executable
        line = _find_line(lines, "node", name, pkg, executable, active)
        if not (pkg and executable):
            continue
        disabled, reason = _disabled_xml(line, lines)
        results.append(_make_driver(
            relative, local_name, name, pkg, executable, line, disabled, reason, warnings
        ))

    # Commented blocks are absent from ElementTree; recover each one from text.
    seen = {(item.sourceLine, item.name) for item in results}
    results.extend(
        item
        for item in _disabled_xml_blocks(lines, relative)
        if (item.sourceLine, item.name) not in seen
    )
    return results


def _disabled_xml_blocks(lines: list[str], relative: str) -> list[DriverInfo]:
    results: list[DriverInfo] = []
    local_name = os.path.basename(relative)
    for index, raw in enumerate(lines, 1):
        if not raw.lstrip().startswith("<!--"):
            continue
        block = _strip_xml_comment(raw)
        if "<node" not in block:
            continue
        for attrs in _iter_xml_node_tags(block):
            pkg = attrs.get("pkg", "")
            executable = attrs.get("exec", "")
            if not (pkg and executable):
                continue
            name = attrs.get("name", "") or executable
            results.append(_make_driver(
                relative, local_name, name, pkg, executable, index, True,
                "launch 中该 node 被注释；不参与连接态",
            ))
    return results


def _strip_xml_comment(raw: str) -> str:
    start = raw.find("<!--")
    end = raw.find("-->", start)
    return raw[start + 4:end if end != -1 else len(raw)]


def _iter_xml_node_tags(block: str) -> list[dict[str, str]]:
    found: list[dict[str, str]] = []
    for match in re.finditer(r"<node\b([^>]*)>", block, re.IGNORECASE):
        attrs: dict[str, str] = {}
        for key, _quote, value in re.findall(
            r"([A-Za-z_][\w:.-]*)\s*=\s*(['\"])(.*?)\2", match.group(1), re.DOTALL
        ):
            attrs[key.lower()] = value.strip()
        found.append(attrs)
    return [attrs for attrs in found if attrs.get("pkg") and attrs.get("exec")]


def _parse_python(text: str, relative: str) -> list[DriverInfo]:
    results: list[DriverInfo] = []
    local_name = os.path.basename(relative)
    for index, raw in enumerate(text.splitlines(), 1):
        match = re.search(r"\bNode\s*\(", raw)
        if not match:
            continue
        attrs = _extract_call_kwargs(raw[match.end():])
        pkg = attrs.get("package", "")
        executable = attrs.get("executable", "")
        name = attrs.get("name", "") or executable
        if not (pkg and executable):
            continue
        stripped = raw.lstrip()
        disabled = stripped.startswith("#")
        reason = "launch 中该 node 被 # 注释；不参与连接态" if disabled else _false_condition(attrs)
        if reason:
            disabled = True
        results.append(_make_driver(
            relative, local_name, name, pkg, executable, index, disabled, reason
        ))
    return results


def _extract_call_kwargs(fragment: str) -> dict[str, str]:
    """Extract literal keyword values from the first ``Node(...)`` call."""
    depth = 0
    end = len(fragment)
    for pos, char in enumerate(fragment):
        if char == "(":
            depth += 1
        elif char == ")":
            if depth == 0:
                end = pos
                break
            depth -= 1
    body = fragment[:end]
    attrs: dict[str, str] = {}
    for match in re.finditer(
        r"([A-Za-z_]\w*)\s*=\s*(['\"])(.*?)\2|([A-Za-z_]\w*)\s*=\s*(False|True)\b",
        body,
        re.DOTALL,
    ):
        if match.group(1):
            attrs[match.group(1)] = match.group(3).strip()
        else:
            attrs[match.group(4)] = match.group(5)
    return attrs


def _false_condition(attrs: dict[str, str]) -> str | None:
    condition = attrs.get("condition", "")
    if condition in {"False", "false"}:
        return "launch 中该 node 的 condition 为 false；不参与连接态"
    return None


def _disabled_xml(line: int, lines: list[str]) -> tuple[bool, str | None]:
    if line < 1 or line > len(lines):
        return False, None
    raw = lines[line - 1]
    if "<!--" in raw or raw.lstrip().startswith("#"):
        return True, "launch 中该 node 被注释；不参与连接态"
    condition = re.search(r"\bif\s*=\s*['\"](?:false|0)['\"]", raw, re.IGNORECASE)
    if condition:
        return True, "launch 中该 node 的 condition 为 false；不参与连接态"
    return False, None


def _make_driver(
    relative: str,
    local_name: str,
    name: str,
    package: str,
    executable: str,
    line: int,
    disabled: bool,
    reason: str | None,
    warnings: list[str] | None = None,
) -> DriverInfo:
    # DTO 的 sourceLine 是 1-based 行号。无匹配行时保持 0，不伪造第 1 行。
    source_line = line if line >= 1 else 0
    if source_line == 0 and warnings is not None:
        warnings.append(
            f"source line not found for {name} in {relative}; sourceLine is 0"
        )
    return DriverInfo(
        id=name,
        name=name,
        packageName=package,
        executable=executable,
        launchFile=local_name,
        enabled=not disabled,
        sourcePath=relative,
        sourceLine=source_line,
        reason=reason if disabled and reason else None,
    )


def _find_line(
    lines: list[str],
    tag: str,
    name: str,
    package: str,
    executable: str,
    used: set[int],
) -> int:
    """Locate the exact node tag; return 0 when the source line is unknown."""
    for index, raw in enumerate(lines, 1):
        if index in used or f"<{tag}" not in raw.lower():
            continue
        tag_match = re.search(rf"<{tag}\b([^>]*)>", raw, re.IGNORECASE)
        if not tag_match:
            continue
        attrs = _iter_xml_node_tags(tag_match.group(0))
        attrs = attrs[0] if attrs else {}
        if (
            (name and attrs.get("name") == name)
            or (package and attrs.get("pkg") == package)
            or (executable and attrs.get("exec") == executable)
        ):
            used.add(index)
            return index
    return 0
