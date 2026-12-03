"""Path and token security for the loopback workspace agent."""

from __future__ import annotations

import hashlib
import hmac
import os
import re
from pathlib import Path
from typing import Iterable

HTTP_STATUS = {
    "BAD_REQUEST": 400,
    "PROJECT_INVALID": 400,
    "UNAUTHORIZED": 401,
    "ROOT_NOT_ALLOWED": 403,
    "PATH_ESCAPE": 403,
    "WRITE_DISABLED": 403,
    "NOT_FOUND": 404,
    "VSCODE_NOT_FOUND": 409,
    "SCAN_FAILED": 500,
}

_TOKEN_HEADER = "X-Rosui-Token"


class AgentError(Exception):
    """Contract error code with message, detail and HTTP status."""

    def __init__(self, code: str, message: str, detail: object = None) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.detail = detail

    @property
    def status(self) -> int:
        return HTTP_STATUS.get(self.code, 400)

    def to_envelope(self) -> dict[str, object]:
        error: dict[str, object] = {"code": self.code, "message": self.message}
        if self.detail is not None:
            error["detail"] = self.detail
        return {"ok": False, "error": error}


def error_envelope(code: str, message: str, detail: object = None) -> dict[str, object]:
    return AgentError(code, message, detail).to_envelope()


def ok_envelope(data: object) -> dict[str, object]:
    return {"ok": True, "data": data}


def canonical_path(path: os.PathLike[str] | str) -> str:
    """Realpath/absolute POSIX representation used in every path DTO."""
    return os.path.realpath(os.path.abspath(os.fspath(path))).replace(os.sep, "/")


def workspace_id_for_root(root: str) -> str:
    return hashlib.sha256(canonical_path(root).encode("utf-8")).hexdigest()[:16]


def normalize_roots(roots: Iterable[os.PathLike[str] | str]) -> list[str]:
    """Canonicalise allowed roots and keep the first copy of each."""
    result: list[str] = []
    for root in roots:
        value = canonical_path(root)
        if value not in result:
            result.append(value)
    return result


def check_token(headers: object, expected: str | None) -> None:
    """Require exactly one valid ``X-Rosui-Token`` header.

    The contract makes the token mandatory for every ``/api/*`` request,
    including health.  A missing, empty or non-string expected token must
    never turn authentication into allow-all.  Repeated token headers are
    rejected outright rather than resolved by an ambiguous first/last rule.
    """
    if not isinstance(expected, str) or not expected.strip():
        raise AgentError("UNAUTHORIZED", "agent token is not configured")
    supplied_values = _header_values(headers, _TOKEN_HEADER)
    if len(supplied_values) != 1:
        raise AgentError("UNAUTHORIZED", "missing or invalid X-Rosui-Token")
    supplied = supplied_values[0]
    if not isinstance(supplied, str) or not hmac.compare_digest(supplied, expected):
        raise AgentError("UNAUTHORIZED", "missing or invalid X-Rosui-Token")


def _header_values(headers: object, name: str) -> list[object]:
    """Read all values of *name* from common header objects, without guessing."""
    get_all = getattr(headers, "get_all", None)
    if callable(get_all):
        values = get_all(name)
    else:
        get = getattr(headers, "get", None)
        if not callable(get):
            return []
        value = get(name)
        if value is None:
            return []
        values = value if isinstance(value, list) else [value]
    if isinstance(values, (str, bytes)):
        return [values]
    if isinstance(values, (list, tuple)):
        return list(values)
    return [values]


def check_relative_path(path: str) -> str:
    """Reject absolute paths and any ``.``/``..`` components."""
    if not isinstance(path, str) or not path:
        raise AgentError("BAD_REQUEST", "path must be a non-empty string")
    normalized = path.replace("\\", "/")
    parts = Path(normalized).parts
    if normalized.startswith("/") or ".." in parts:
        raise AgentError("PATH_ESCAPE", "path contains forbidden components")
    return "/".join(parts)


def ensure_allowed_root(path: os.PathLike[str] | str, allowed_roots: Iterable[str]) -> str:
    """Canonicalise *path* and require it to be inside an allowed root."""
    raw = os.fspath(path)
    if not isinstance(raw, str) or not raw:
        raise AgentError("BAD_REQUEST", "root must be a non-empty string")
    if not raw.replace("\\", "/").startswith("/"):
        check_relative_path(raw)
    target = canonical_path(raw)
    roots = normalize_roots(allowed_roots)
    if not roots or not any(_is_within(root, target) for root in roots):
        raise AgentError("ROOT_NOT_ALLOWED", "path is outside allowed roots")
    return target


def ensure_root_child(path: os.PathLike[str] | str, root: str) -> str:
    """Require *path* to canonicalise within *root* (root itself included)."""
    raw = os.fspath(path)
    if not isinstance(raw, str) or not raw:
        raise AgentError("BAD_REQUEST", "path must be a non-empty string")
    check_relative_path(raw)
    target = canonical_path(raw)
    if not _is_within(canonical_path(root), target):
        raise AgentError("PATH_ESCAPE", "path escapes allowed workspace root")
    return target


def relative_to(root: str, path: str) -> str:
    canonical_root = canonical_path(root)
    canonical_file = canonical_path(path)
    if not _is_within(canonical_root, canonical_file):
        raise AgentError("PATH_ESCAPE", "path escapes allowed workspace root")
    relative = os.path.relpath(canonical_file, canonical_root)
    return relative.replace(os.sep, "/") if relative != "." else ""


def stable_id(*parts: str) -> str:
    return hashlib.sha256("\0".join(parts).encode("utf-8")).hexdigest()[:16]


def project_name_valid(name: object) -> bool:
    return (
        isinstance(name, str)
        and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,63}", name) is not None
    )


def _is_within(root: str, target: str) -> bool:
    normalized_root = canonical_path(root)
    normalized_target = canonical_path(target)
    if normalized_root == "/":
        return normalized_target.startswith("/")
    if normalized_target == normalized_root:
        return True
    return normalized_target.startswith(normalized_root + "/")
