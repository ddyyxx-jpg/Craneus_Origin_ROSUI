"""Transport-agnostic ``/api/v3/*`` dispatchers (M3 / protocol 3).

Token validation stays in ``RosuiAgent.dispatch``.  Handlers only consume
already-authenticated requests plus server-side ``options`` and return the
frozen ``{ ok, data?, error? }`` envelope.
"""

from __future__ import annotations

import errno
import os
import stat
from typing import Any, Optional

from ..scanner.driver_scanner import scan_drivers
from ..scanner.topic_scanner import scan_topics
from ..security import (
    AgentError,
    canonical_path,
    ensure_allowed_root,
    error_envelope,
    ok_envelope,
    relative_to,
)

V3_ROUTES = (
    "POST /api/v3/drivers/scan",
    "POST /api/v3/topics/scan",
    "POST /api/v3/file/read",
)

_PROTOCOL = 3
_MAX_FILE_BYTES = 1024 * 1024
_MAX_LINES = 2000
_DEFAULT_SCAN_BUDGET_SECONDS = 10.0
_MAX_SCAN_BUDGET_SECONDS = 300.0


def handle_v3_request(
    method: str,
    path: str,
    body: Optional[dict[str, Any]] = None,
    *,
    options: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    """Return an M1-shaped envelope carrying ``protocol: 3`` in success data."""
    options = options or {}
    route = f"{method.upper()} {path}"
    try:
        payload = _body_object(body)
        if route == "POST /api/v3/drivers/scan":
            return ok_envelope(_drivers(payload, options))
        if route == "POST /api/v3/topics/scan":
            return ok_envelope(_topics(payload, options))
        if route == "POST /api/v3/file/read":
            return ok_envelope(_file_read(payload, options))
        raise AgentError("NOT_FOUND", "unknown v3 route")
    except AgentError as exc:
        return exc.to_envelope()
    except (OSError, ValueError, TypeError):
        return error_envelope("BAD_REQUEST", "invalid v3 request")


def _body_object(body: Optional[dict[str, Any]]) -> dict[str, Any]:
    if not isinstance(body, dict):
        raise AgentError("BAD_REQUEST", "request body must be a JSON object")
    return body


def _scan_budget_seconds(options: dict[str, Any]) -> float | None:
    """Validate/clamp the optional scan budget; invalid values use the default."""
    if "scanBudgetSeconds" not in options:
        return None
    value = options["scanBudgetSeconds"]
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return _DEFAULT_SCAN_BUDGET_SECONDS
    seconds = float(value)
    if seconds <= 0 or seconds != seconds or seconds in (float("inf"), float("-inf")):
        return _DEFAULT_SCAN_BUDGET_SECONDS
    return min(seconds, _MAX_SCAN_BUDGET_SECONDS)


def _root(body: dict[str, Any], options: dict[str, Any]) -> str:
    value = body.get("root")
    if not isinstance(value, str) or not value:
        raise AgentError("BAD_REQUEST", "root must be a non-empty string")
    root = ensure_allowed_root(value, options.get("allowedRoots", []))
    if not os.path.isdir(root):
        raise AgentError("NOT_FOUND", "workspace root is not a directory")
    return root


def _drivers(body: dict[str, Any], options: dict[str, Any]) -> dict[str, Any]:
    if not body or set(body) != {"root"}:
        raise AgentError("BAD_REQUEST", "drivers/scan expects exactly {root}")
    root = _root(body, options)
    try:
        result = scan_drivers(root)
    except (OSError, ValueError, TypeError):
        raise AgentError("SCAN_FAILED", "driver scan failed")
    return {"protocol": _PROTOCOL, "root": root, **result}


def _topics(body: dict[str, Any], options: dict[str, Any]) -> dict[str, Any]:
    if not body or not set(body) <= {"root", "topics"}:
        raise AgentError("BAD_REQUEST", "topics/scan expects {root, topics?}")
    if "root" not in body:
        raise AgentError("BAD_REQUEST", "topics/scan requires root")
    root = _root(body, options)
    requested = body.get("topics")
    if requested is not None:
        if not isinstance(requested, list) or any(
            not isinstance(name, str) or not name for name in requested
        ):
            raise AgentError("BAD_REQUEST", "topics must be a list of names")
    try:
        result = scan_topics(
            root,
            requested,
            budget_seconds=_scan_budget_seconds(options),
        )
    except (OSError, ValueError, TypeError):
        raise AgentError("SCAN_FAILED", "topic scan failed")
    return {"protocol": _PROTOCOL, "root": root, **result}


def _file_read(body: dict[str, Any], options: dict[str, Any]) -> dict[str, Any]:
    if not body or not set(body) <= {"path", "startLine", "maxLines"}:
        raise AgentError("BAD_REQUEST", "file/read expects {path, startLine?, maxLines?}")
    value = body.get("path")
    if not isinstance(value, str) or not value:
        raise AgentError("BAD_REQUEST", "path must be a non-empty string")
    start_line = body.get("startLine", 1)
    max_lines = body.get("maxLines", 400)
    if isinstance(start_line, bool) or not isinstance(start_line, int) or start_line < 1:
        raise AgentError("BAD_REQUEST", "startLine must be >= 1")
    if isinstance(max_lines, bool) or not isinstance(max_lines, int) or not 1 <= max_lines <= _MAX_LINES:
        raise AgentError("BAD_REQUEST", f"maxLines must be between 1 and {_MAX_LINES}")

    resolved = ensure_allowed_root(value, options.get("allowedRoots", []))
    # Reject symlinks on the *original* path before canonicalisation: even an
    # in-root symlink pointing at a readable regular file must stay unreadable
    # ("symlink files are not readable"), so lstat runs on the caller's path.
    try:
        original_info = os.lstat(value)
    except OSError as exc:
        if exc.errno == errno.ELOOP:
            raise AgentError("PATH_ESCAPE", "symlink files are not readable") from exc
        if exc.errno in (errno.ENOENT, errno.ENOTDIR):
            raise AgentError("NOT_FOUND", "file does not exist") from exc
        raise AgentError("NOT_FOUND", "file is not readable") from exc
    if stat.S_ISLNK(original_info.st_mode):
        raise AgentError("PATH_ESCAPE", "symlink files are not readable")

    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
    try:
        fd = os.open(resolved, flags)
    except OSError as exc:
        if exc.errno == errno.ELOOP:
            raise AgentError("PATH_ESCAPE", "symlink files are not readable") from exc
        if exc.errno == errno.ENOTDIR:
            raise AgentError("NOT_FOUND", "file does not exist") from exc
        raise AgentError("NOT_FOUND", "file is not readable") from exc
    try:
        # O_NONBLOCK keeps FIFO/device opens from blocking; fstat before any
        # read rejects those special files immediately (regular reads are
        # unaffected by O_NONBLOCK on POSIX).
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode):
            raise AgentError("NOT_FOUND", "file does not exist")
        if info.st_size > _MAX_FILE_BYTES:
            raise AgentError("BAD_REQUEST", "file exceeds 1MB limit")
        try:
            with os.fdopen(fd, "rb") as handle:
                fd = -1
                raw = handle.read(_MAX_FILE_BYTES + 1)
        except OSError as exc:
            raise AgentError("NOT_FOUND", "file is not readable") from exc
    finally:
        if fd >= 0:
            os.close(fd)
    if len(raw) > _MAX_FILE_BYTES or b"\x00" in raw:
        raise AgentError("BAD_REQUEST", "binary files are not readable")
    try:
        text = raw.decode("utf-8")
    except UnicodeError:
        raise AgentError("BAD_REQUEST", "file is not valid UTF-8")

    lines = text.splitlines()
    total_lines = len(lines)
    window = lines[start_line - 1:start_line - 1 + max_lines]
    return {
        "protocol": _PROTOCOL,
        "path": resolved,
        "relativePath": relative_to(_root_for_file(resolved, options), resolved),
        "totalLines": total_lines,
        "lines": [
            {"number": start_line + index, "text": line}
            for index, line in enumerate(window)
        ],
        "truncated": (start_line - 1 + len(window)) < total_lines,
    }


def _root_for_file(path: str, options: dict[str, Any]) -> str:
    for root in options.get("allowedRoots", []):
        candidate = canonical_path(root)
        target = canonical_path(path)
        if target == candidate or target.startswith(candidate.rstrip("/") + "/"):
            return candidate
    raise AgentError("ROOT_NOT_ALLOWED", "path is outside allowed roots")


__all__ = ["V3_ROUTES", "handle_v3_request"]
