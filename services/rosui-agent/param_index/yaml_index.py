"""Index YAML keys to exact source lines using a conservative text scan."""

from __future__ import annotations

import os
import re
from typing import Any, Iterable

from ..security import canonical_path, relative_to, stable_id
from ..scanner.types import Diagnostic, ParamFileInfo, ParamSourceRef

_KEY_RE = re.compile(r"""(?P<indent>\s*)(?P<key>-?\s*(?:"[^"]*"|'[^']*'|[^\s:#][^:#]*?))\s*:""")
_COMMENT_RE = re.compile(r"(?:^|\s)#")
_ESCAPE_RE = re.compile(r"([.\[\]\\])")


def index_yaml_file(
    root: str,
    path: str,
    *,
    package_name: str | None = None,
    parse_yaml: bool = True,
) -> tuple[ParamFileInfo, list[ParamSourceRef], list[Diagnostic]]:
    """Return file metadata, parameter refs and diagnostics for one YAML file."""
    canonical = canonical_path(path)
    relative = relative_to(root, canonical)
    try:
        with open(canonical, "r", encoding="utf-8") as handle:
            lines = handle.read().splitlines()
    except (OSError, UnicodeError) as exc:
        diagnostic = Diagnostic(
            id=stable_id(relative, "read-failed"),
            rule="yaml.read",
            severity="error",
            message=f"Failed to read YAML file: {exc}",
            file=canonical,
            line=None,
            column=None,
            hint=None,
        )
        return _file_info(canonical, relative, package_name, "failed", []), [], [diagnostic]

    entries = _parse_key_lines(lines, relative)
    values = _load_yaml_values(canonical, parse_yaml) if parse_yaml else None
    diagnostics: list[Diagnostic] = []
    if parse_yaml and values is None:
        diagnostics.append(
            Diagnostic(
                id=stable_id(relative, "yaml-parse-failed"),
                rule="yaml.parse",
                severity="warning",
                message="PyYAML could not parse this file; using textual key index.",
                file=canonical,
                line=None,
                column=None,
                hint=None,
            )
        )

    refs: list[ParamSourceRef] = []
    for entry in entries:
        key_path = ".".join(_escape_key(part) for part in entry["stack"])
        if values is not None:
            value = _lookup(values, entry["stack"])
            exists = value is not _MISSING
        else:
            value, exists = _inline_value(entry["rest"]), True
        value_type = value_type_of(value)
        group = entry["stack"][0] if len(entry["stack"]) > 1 else None
        refs.append(
            ParamSourceRef(
                sourceId=stable_id(relative, key_path),
                filePath=canonical,
                relativePath=relative,
                line=entry["line"],
                column=entry["column"],
                keyPath=key_path,
                group=group,
                name=entry["stack"][-1],
                valueType=value_type,
                value=_json_value(value) if exists else None,
                editableInVscode=True,
            )
        )

    status = "ok" if not diagnostics else "partial"
    info = _file_info(
        canonical, relative, package_name, status, [ref.sourceId for ref in refs]
    )
    return info, refs, diagnostics


def value_type_of(value: Any) -> str:
    if value is None or value is _MISSING:
        return "unknown"
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, int):
        return "integer"
    if isinstance(value, float):
        return "double"
    if isinstance(value, str):
        return "string"
    if isinstance(value, list):
        if not value:
            return "unknown"
        if all(isinstance(item, (int, float)) and not isinstance(item, bool) for item in value):
            return "double_array"
        if all(isinstance(item, str) for item in value):
            return "string_array"
        return "nested"
    return "nested"


def _file_info(
    path: str,
    relative: str,
    package_name: str | None,
    status: str,
    source_ids: Iterable[str],
) -> ParamFileInfo:
    stat = os.stat(path)
    return ParamFileInfo(
        id=stable_id("param", relative),
        path=path,
        relativePath=relative,
        packageName=package_name,
        size=stat.st_size,
        modifiedAt=_iso_utc(stat.st_mtime),
        parseStatus=status,
        paramCount=len(source_ids),
        sourceIds=list(source_ids),
    )


def _parse_key_lines(lines: list[str], relative: str) -> list[dict[str, Any]]:
    entries: list[dict[str, Any]] = []
    stack: list[tuple[int, str]] = []
    for line_number, line in enumerate(lines, start=1):
        stripped = _strip_comment(line)
        match = _KEY_RE.match(stripped)
        if not match:
            continue
        indent = len(match.group("indent").expandtabs(2))
        raw_key = match.group("key").strip()
        if raw_key.startswith("-"):
            raw_key = raw_key[1:].strip()
        key = _unquote(raw_key)
        if not key:
            continue
        while stack and stack[-1][0] >= indent:
            stack.pop()
        stack.append((indent, key))
        key_token = match.group("key")
        offset = len(match.group("indent")) + len(key_token) - len(key_token.lstrip())
        entries.append(
            {
                "line": line_number,
                "column": offset + 1,
                "stack": [item[1] for item in stack],
                "rest": stripped[match.end():],
            }
        )
    return entries


def _strip_comment(line: str) -> str:
    quote: str | None = None
    for index, char in enumerate(line):
        if quote:
            if char == quote:
                quote = None
            continue
        if char in "\"'":
            quote = char
        elif char == "#" and (index == 0 or line[index - 1].isspace()):
            return line[:index]
    return line


def _unquote(value: str) -> str:
    if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
        return value[1:-1]
    return value


def _escape_key(key: str) -> str:
    return _ESCAPE_RE.sub(r"\\\1", key)


def _inline_value(rest: str) -> Any:
    text = rest.strip()
    if not text:
        return None
    lowered = text.lower()
    if lowered in {"true", "false"}:
        return lowered == "true"
    if lowered in {"null", "~"}:
        return None
    if re.fullmatch(r"[-+]?\d+", text):
        return int(text)
    if re.fullmatch(r"[-+]?(?:\d+\.\d*|\.\d+|\d+)(?:[eE][-+]?\d+)?", text):
        return float(text)
    return _unquote(text)


def _load_yaml_values(path: str, parse_yaml: bool) -> Any:
    if not parse_yaml:
        return None
    try:
        import yaml  # type: ignore[import-untyped]
    except ImportError:
        return None
    try:
        with open(path, "r", encoding="utf-8") as handle:
            return yaml.safe_load(handle)
    except Exception:
        return None


class _Missing:
    pass


_MISSING = _Missing()


def _lookup(document: Any, stack: list[str]) -> Any:
    current = document
    for key in stack:
        if isinstance(current, dict) and key in current:
            current = current[key]
        else:
            return _MISSING
    return current


def _json_value(value: Any) -> Any:
    if value is _MISSING or isinstance(value, (str, int, float, bool)) or value is None:
        return value if value is not _MISSING else None
    if isinstance(value, list):
        return [_json_value(item) for item in value]
    if isinstance(value, dict):
        return {str(key): _json_value(item) for key, item in value.items()}
    return str(value)


def _iso_utc(timestamp: float) -> str:
    from datetime import datetime, timezone

    return datetime.fromtimestamp(timestamp, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
