"""Bounded, explicit single-key YAML rewrite for M2 (protocol 2).

The module deliberately rejects YAML constructs whose textual rewrite could
change unrelated semantics (anchors, aliases, merge keys, multiple documents,
multi-line scalars/flows, nested mappings and complex keys).  Only a YAML
scalar or a single-line flow sequence stored on one physical line may be
rewritten.  Locating a key always requires agreement of ``keyPath``, 1-based
``line`` and 1-based ``column`` from the scanned ``ParamSourceRef``.
"""

from __future__ import annotations

import difflib
import math
import os
import re
import shutil
import stat
from dataclasses import dataclass
from typing import Any

import yaml

from ..scanner.types import ParamSourceRef
from ..security import AgentError
from ..sidecar.atomic import atomic_write_bytes, backup_path_for

_MAX_YAML_BYTES = 1_048_576
_MAX_YAML_LINES = 20_000
_MAX_YAML_NODES = 20_000
_MAX_YAML_ALIASES = 64
_MAX_YAML_EXPANDED_NODES = 100_000
_ESCAPE_RE = re.compile(r"([.\[\]\\])")


@dataclass(frozen=True)
class RewritePreview:
    """Read-only textual preview of one key rewrite."""

    sourceId: str
    keyPath: str
    line: int
    column: int
    before: str
    after: str
    unifiedDiff: str
    wouldWrite: bool
    protocol: int = 2


@dataclass(frozen=True)
class RewriteResult:
    """Outcome of a preview or an atomic write."""

    sourceId: str
    rewrittenPath: str
    backupPath: str | None
    bytesWritten: int
    wouldWrite: bool
    protocol: int = 2


@dataclass(frozen=True)
class _LocatedKey:
    text: str
    lines: list[str]
    line: int
    column: int
    key: yaml.nodes.ScalarNode
    value: yaml.nodes.Node
    stack: tuple[str, ...]
    newline: str = "\n"


def preview_yaml_key_rewrite(
    ref: ParamSourceRef,
    expectedValue: Any,
    newValue: Any,
    *,
    text: str | None = None,
) -> RewritePreview:
    """Preview a strict single-key rewrite without touching the filesystem."""
    located = _locate(ref, text)
    _require_expected(located.value, expectedValue, ref)
    if ref.valueType in {"nested", "unknown"} or isinstance(located.value, yaml.nodes.MappingNode):
        raise AgentError("BAD_REQUEST", "nested YAML maps are not writable")
    current_value = _construct_scalar_or_array(located.value)
    _require_new_value_type(newValue, current_value)
    new_text = _render_value(newValue, located.value, current_value)

    lines = list(located.lines)
    original_line = lines[located.line - 1]
    value_start = located.value.start_mark.column
    value_end = located.value.end_mark.column
    rewritten_line = original_line[:value_start] + new_text + original_line[value_end:]
    lines[located.line - 1] = rewritten_line
    line_separator = "\r\n" if located.newline == "\r\n" else "\n"
    after = line_separator.join(lines)
    if located.text.endswith("\r\n"):
        after += "\r\n"
    elif located.text.endswith("\n"):
        after += "\n"
    diff = "".join(
        difflib.unified_diff(
            located.text.splitlines(keepends=True),
            after.splitlines(keepends=True),
            fromfile=ref.relativePath or ref.keyPath,
            tofile=ref.relativePath or ref.keyPath,
            n=3,
        )
    )
    return RewritePreview(
        sourceId=ref.sourceId,
        keyPath=ref.keyPath,
        line=located.line,
        column=located.column,
        before=located.text,
        after=after,
        unifiedDiff=diff,
        wouldWrite=True,
    )


def rewrite_yaml_key(
    ref: ParamSourceRef,
    expectedValue: Any,
    newValue: Any,
    *,
    targetRoot: str,
    backupDir: str,
) -> RewriteResult:
    """Atomically rewrite one key after all strict guards pass."""
    from ..project.paths import contains

    raw_path = ref.filePath
    if not isinstance(raw_path, str) or not raw_path:
        raise AgentError("BAD_REQUEST", "filePath must be a non-empty string")
    if os.path.islink(raw_path):
        raise AgentError("PATH_ESCAPE", "symlink YAML files are not writable")
    literal_parts = raw_path.replace("\\", "/").split("/")
    if any(part == ".." for part in literal_parts):
        raise AgentError("PATH_ESCAPE", "filePath contains forbidden components")
    canonical = os.path.realpath(os.path.abspath(raw_path))
    if not contains(targetRoot, canonical):
        raise AgentError("ROOT_NOT_ALLOWED", "filePath is outside allowed roots")
    if not os.path.isfile(canonical):
        raise AgentError("NOT_FOUND", "YAML file does not exist")

    try:
        with open(canonical, "r", encoding="utf-8", newline="") as handle:
            text = handle.read()
    except (OSError, UnicodeError):
        raise AgentError("BAD_REQUEST", "YAML file could not be read as UTF-8")

    preview = preview_yaml_key_rewrite(ref, expectedValue, newValue, text=text)
    payload = preview.after.encode("utf-8")
    with open(canonical, "rb") as handle:
        original = handle.read()
    original_mode = stat.S_IMODE(os.stat(canonical).st_mode)
    os.makedirs(backupDir, exist_ok=True)
    backup_path = backup_path_for(canonical, backupDir)
    actual_backup = backup_path
    try:
        actual_backup = atomic_write_bytes(
            canonical,
            payload,
            backup_dir=backupDir,
            allowed_root=targetRoot,
        ) or backup_path
    except Exception:
        with open(canonical, "rb") as handle:
            if handle.read() != original:
                with open(canonical, "wb") as restore:
                    restore.write(original)
                os.chmod(canonical, original_mode)
        if not os.path.islink(actual_backup) and os.path.isfile(actual_backup):
            shutil.copyfile(actual_backup, canonical)
        raise
    return RewriteResult(
        sourceId=ref.sourceId,
        rewrittenPath=canonical.replace(os.sep, "/"),
        backupPath=actual_backup.replace(os.sep, "/"),
        bytesWritten=len(payload),
        wouldWrite=True,
    )


def _locate(ref: ParamSourceRef, text: str | None) -> _LocatedKey:
    if not isinstance(ref.keyPath, str) or not ref.keyPath:
        raise AgentError("BAD_REQUEST", "keyPath must be a non-empty string")
    if isinstance(ref.line, bool) or not isinstance(ref.line, int) or ref.line < 1:
        raise AgentError("BAD_REQUEST", "line must be an integer >= 1")
    if isinstance(ref.column, bool) or not isinstance(ref.column, int) or ref.column < 1:
        raise AgentError("BAD_REQUEST", "column must be an integer >= 1")

    if text is None:
        raw_path = ref.filePath
        if not isinstance(raw_path, str) or not raw_path:
            raise AgentError("BAD_REQUEST", "filePath must be a non-empty string")
        if os.path.islink(raw_path):
            raise AgentError("PATH_ESCAPE", "symlink YAML files are not writable")
        try:
            with open(raw_path, "r", encoding="utf-8", newline="") as handle:
                text = handle.read()
        except FileNotFoundError:
            raise AgentError("NOT_FOUND", "YAML file does not exist")
        except (OSError, UnicodeError):
            raise AgentError("BAD_REQUEST", "YAML file could not be read as UTF-8")
    if not isinstance(text, str):
        raise AgentError("BAD_REQUEST", "text must be a string")
    if len(text.encode("utf-8")) > _MAX_YAML_BYTES or text.count("\n") > _MAX_YAML_LINES:
        raise AgentError("BAD_REQUEST", "YAML file is too large to rewrite")

    normalized = text.replace("\r\n", "")
    has_crlf = "\r\n" in text
    has_bare_lf = "\n" in normalized
    if "\r" in normalized or (has_crlf and has_bare_lf):
        raise AgentError("BAD_REQUEST", "mixed or legacy Mac line endings are not writable")
    newline = "\r\n" if has_crlf else "\n"

    lines = text.splitlines()
    if ref.line > len(lines):
        raise AgentError("NOT_FOUND", "source line is outside the YAML document")
    line_text = lines[ref.line - 1]
    if ref.column > len(line_text) + 1:
        raise AgentError("NOT_FOUND", "source column is outside the key line")

    _reject_aliases(text)
    root = _compose(text)
    _check_complexity(root)
    matches: list[_LocatedKey] = []

    def walk(node: yaml.nodes.Node, stack: tuple[str, ...]) -> None:
        if isinstance(node, yaml.nodes.MappingNode):
            for key, value in node.value:
                _reject_complex_key(key)
                name = key.value
                next_stack = stack + (name,)
                if (
                    key.start_mark.line + 1 == ref.line
                    and key.start_mark.column + 1 == ref.column
                ):
                    matches.append(
                        _LocatedKey(
                            text=text,
                            lines=lines,
                            line=ref.line,
                            column=ref.column,
                            key=key,
                            value=value,
                            stack=next_stack,
                            newline=newline,
                        )
                    )
                walk(value, next_stack)
        elif isinstance(node, yaml.nodes.SequenceNode):
            for item in node.value:
                walk(item, stack)

    walk(root, ())
    if not matches:
        raise AgentError("NOT_FOUND", "YAML key line/column does not identify one key")
    if len(matches) > 1:
        raise AgentError("BAD_REQUEST", "YAML key line/column is ambiguous")
    located = matches[0]
    if _escape_key_path(located.stack) != ref.keyPath:
        raise AgentError("BAD_REQUEST", "keyPath does not match the located YAML key")
    return located


def _compose(text: str) -> yaml.nodes.Node:
    loader = yaml.SafeLoader(text)
    try:
        node = loader.get_single_node()
        if node is None:
            raise AgentError("NOT_FOUND", "YAML document is empty")
        return node
    except AgentError:
        raise
    except yaml.YAMLError:
        raise AgentError("BAD_REQUEST", "invalid YAML document")
    finally:
        loader.dispose()


def _reject_aliases(text: str) -> None:
    """Reject anchors and aliases anywhere in the document before composing."""
    parser = yaml.SafeLoader(text)
    try:
        while True:
            event = parser.get_event()
            if event is None:
                break
            if isinstance(event, yaml.AliasEvent) or getattr(event, "anchor", None):
                raise AgentError("BAD_REQUEST", "YAML aliases/anchors are not writable")
    except AgentError:
        raise
    except yaml.YAMLError:
        raise AgentError("BAD_REQUEST", "invalid YAML document")
    finally:
        parser.dispose()


def _check_complexity(root: yaml.nodes.Node) -> None:
    seen: set[int] = set()
    aliases = 0
    expanded = 0

    def visit(node: yaml.nodes.Node) -> None:
        nonlocal aliases, expanded
        identity = id(node)
        if identity in seen:
            aliases += 1
            if aliases > _MAX_YAML_ALIASES:
                raise AgentError("BAD_REQUEST", "YAML alias limit exceeded")
            return
        seen.add(identity)
        if len(seen) > _MAX_YAML_NODES:
            raise AgentError("BAD_REQUEST", "YAML node limit exceeded")
        if isinstance(node, yaml.nodes.ScalarNode):
            expanded += 1
        elif isinstance(node, yaml.nodes.SequenceNode):
            expanded += 1
            for child in node.value:
                visit(child)
        elif isinstance(node, yaml.nodes.MappingNode):
            expanded += 1
            for key, value in node.value:
                visit(key)
                visit(value)
        if expanded > _MAX_YAML_EXPANDED_NODES:
            raise AgentError("BAD_REQUEST", "YAML alias expansion limit exceeded")

    visit(root)


def _reject_complex_key(key: yaml.nodes.Node) -> None:
    if not isinstance(key, yaml.nodes.ScalarNode):
        raise AgentError("BAD_REQUEST", "complex YAML keys are not writable")
    if key.tag == "tag:yaml.org,2002:merge":
        raise AgentError("BAD_REQUEST", "YAML merge keys are not writable")


def _require_expected(value: yaml.nodes.Node, expected: Any, ref: ParamSourceRef) -> None:
    current = _construct_scalar_or_array(value)
    if ref.valueType in {"double", "integer", "boolean", "string"} and not isinstance(
        current, (bool, int, float, str)
    ):
        raise AgentError("BAD_REQUEST", "expectedValue does not match the current YAML value")
    if ref.valueType in {"string_array", "double_array"} and not isinstance(current, list):
        raise AgentError("BAD_REQUEST", "expectedValue does not match the current YAML value")
    if not _strict_equal(current, expected):
        raise AgentError(
            "BAD_REQUEST", "expectedValue does not match the current YAML value"
        )


def _construct_scalar_or_array(node: yaml.nodes.Node) -> Any:
    if isinstance(node, yaml.nodes.ScalarNode):
        if node.style and node.style in {"|", ">", "+", "-"}:
            raise AgentError("BAD_REQUEST", "multiline YAML scalars are not writable")
        if node.start_mark.line != node.end_mark.line:
            raise AgentError("BAD_REQUEST", "multiline YAML scalars are not writable")
        try:
            return yaml.safe_load(yaml.serialize(node, Dumper=yaml.SafeDumper))
        except yaml.YAMLError:
            raise AgentError("BAD_REQUEST", "invalid YAML document")
    if isinstance(node, yaml.nodes.SequenceNode):
        if node.flow_style is not True:
            raise AgentError("BAD_REQUEST", "block YAML sequences are not writable")
        if node.start_mark.line != node.end_mark.line:
            raise AgentError("BAD_REQUEST", "multiline YAML arrays are not writable")
        try:
            result = yaml.safe_load(yaml.serialize(node, Dumper=yaml.SafeDumper))
        except yaml.YAMLError:
            raise AgentError("BAD_REQUEST", "invalid YAML document")
        if isinstance(result, list):
            return result
        raise AgentError("BAD_REQUEST", "unsupported YAML array")
    raise AgentError("BAD_REQUEST", "nested YAML maps are not writable")


def _require_new_value_type(new_value: Any, current: Any) -> None:
    """Require the new scalar type to stay compatible with the current scalar."""
    if isinstance(current, bool):
        valid = isinstance(new_value, bool)
    elif isinstance(current, int):
        valid = isinstance(new_value, int) and not isinstance(new_value, bool)
    elif isinstance(current, float):
        valid = isinstance(new_value, (int, float)) and not isinstance(new_value, bool)
    elif isinstance(current, str):
        valid = isinstance(new_value, str)
    elif isinstance(current, list):
        valid = isinstance(new_value, list)
    else:
        valid = False
    if not valid:
        raise AgentError("BAD_REQUEST", "newValue type does not match the current YAML value")


def _strict_equal(current: Any, expected: Any) -> bool:
    if isinstance(current, bool) or isinstance(expected, bool):
        return type(current) is type(expected) and current == expected
    if isinstance(current, (int, float)) and isinstance(expected, (int, float)):
        return type(current) is type(expected) and current == expected
    if isinstance(current, list) and isinstance(expected, list):
        return len(current) == len(expected) and all(
            _strict_equal(left, right) for left, right in zip(current, expected)
        )
    return type(current) is type(expected) and current == expected


def _render_value(value: Any, current_node: yaml.nodes.Node, current: Any = None) -> str:
    if isinstance(value, bool):
        return str(value).lower()
    if isinstance(value, int) and not isinstance(value, bool):
        if isinstance(current, float):
            return repr(float(value))
        return str(value)
    if isinstance(value, float):
        if not math.isfinite(value):
            raise AgentError("BAD_REQUEST", "non-finite float values are not writable")
        return repr(value)
    if value is None:
        return "null"
    if isinstance(value, str):
        if "\n" in value or "\r" in value:
            raise AgentError("BAD_REQUEST", "newValue strings may not contain newlines")
        node = yaml.ScalarNode("tag:yaml.org,2002:str", value, style='"')
        return yaml.serialize(node, Dumper=yaml.SafeDumper).rstrip("\n")
    if isinstance(value, list):
        _validate_array_items(value)
        quoted = []
        for item in value:
            if isinstance(item, str):
                scalar = yaml.ScalarNode(
                    "tag:yaml.org,2002:str", item, style='"'
                )
                quoted.append(yaml.serialize(scalar, Dumper=yaml.SafeDumper).rstrip("\n"))
            else:
                quoted.append(_render_value(item, current_node))
        return "[" + ", ".join(quoted) + "]"
    raise AgentError("BAD_REQUEST", "unsupported newValue type")


def _validate_array_items(value: list[Any]) -> None:
    if not value:
        raise AgentError("BAD_REQUEST", "empty YAML arrays are not writable")
    for item in value:
        if isinstance(item, (str, int, float, bool)) and not isinstance(item, bool) or isinstance(item, bool):
            continue
        raise AgentError("BAD_REQUEST", "YAML array items must be scalars")


def _escape_key_path(stack: tuple[str, ...]) -> str:
    return ".".join(_ESCAPE_RE.sub(r"\\\1", part) for part in stack)


__all__ = [
    "RewritePreview",
    "RewriteResult",
    "preview_yaml_key_rewrite",
    "rewrite_yaml_key",
]
