"""M2 single-key YAML write routes (protocol 2, envelope unchanged).

Token validation stays in ``RosuiAgent.dispatch``.  These handlers only
receive already-authenticated requests plus server-side ``options``.
"""

from __future__ import annotations

import os
from typing import Any, Optional

from ..param_write import RewriteResult, preview_yaml_key_rewrite, rewrite_yaml_key
from ..param_index import index_yaml_file
from ..scanner.types import ParamSourceRef
from ..security import (
    AgentError,
    canonical_path,
    ensure_allowed_root,
    error_envelope,
    ok_envelope,
)

PARAM_WRITE_ROUTES = (
    "POST /api/param/write/preview",
    "POST /api/param/write",
)

_PREVIEW_FIELDS = {
    "sourceId",
    "filePath",
    "keyPath",
    "expectedValue",
    "newValue",
}

_WRITE_FIELDS = _PREVIEW_FIELDS | {"dryRun"}


def handle_param_write_request(
    method: str,
    path: str,
    body: Optional[dict[str, Any]] = None,
    *,
    options: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    """Return the frozen ``{ ok, data?, error? }`` envelope."""
    options = options or {}
    route = f"{method.upper()} {path}"
    try:
        payload = _body_object(body)
        if route == "POST /api/param/write/preview":
            return ok_envelope(_preview(payload, options))
        if route == "POST /api/param/write":
            return ok_envelope(_write(payload, options))
        raise AgentError("NOT_FOUND", "unknown param write route")
    except AgentError as exc:
        return exc.to_envelope()
    except (OSError, ValueError, TypeError):
        return error_envelope("BAD_REQUEST", "invalid param write request")


def _preview(body: dict[str, Any], options: dict[str, Any]) -> dict[str, Any]:
    _require_fields(body, _PREVIEW_FIELDS, "param/write/preview")
    ref = _resolve_ref(body, options, require_existing=True)
    preview = preview_yaml_key_rewrite(
        ref, body["expectedValue"], body["newValue"]
    )
    return {
        "protocol": 2,
        "sourceId": ref.sourceId,
        "keyPath": ref.keyPath,
        "line": preview.line,
        "column": preview.column,
        "before": preview.before,
        "after": preview.after,
        "unifiedDiff": preview.unifiedDiff,
        "wouldWrite": preview.wouldWrite,
    }


def _write(body: dict[str, Any], options: dict[str, Any]) -> dict[str, Any]:
    if "dryRun" not in body:
        body = dict(body, dryRun=True)
    if "allowWrite" not in body:
        body = dict(body, allowWrite=False)
    _require_fields(body, _WRITE_FIELDS | {"allowWrite"}, "param/write")
    dry_run = body["dryRun"]
    if not isinstance(dry_run, bool):
        raise AgentError("BAD_REQUEST", "dryRun must be a boolean")
    allow_write = body["allowWrite"]
    if not isinstance(allow_write, bool):
        raise AgentError("BAD_REQUEST", "allowWrite must be a boolean")
    if not dry_run and not allow_write:
        raise AgentError("WRITE_DISABLED", "parameter writeback is disabled")

    ref = _resolve_ref(body, options, require_existing=True)
    if dry_run:
        preview_yaml_key_rewrite(ref, body["expectedValue"], body["newValue"])
        return RewriteResult(
            sourceId=ref.sourceId,
            rewrittenPath=canonical_path(ref.filePath),
            backupPath=None,
            bytesWritten=0,
            wouldWrite=True,
        ).__dict__

    root = _root(options, ref.filePath)
    backup_dir = _backup_dir(options, root)
    return rewrite_yaml_key(
        ref,
        body["expectedValue"],
        body["newValue"],
        targetRoot=root,
        backupDir=backup_dir,
    ).__dict__


def _resolve_ref(
    body: dict[str, Any], options: dict[str, Any], *, require_existing: bool
) -> ParamSourceRef:
    source_id = body["sourceId"]
    file_path = body["filePath"]
    key_path = body["keyPath"]
    if not isinstance(source_id, str) or not source_id:
        raise AgentError("BAD_REQUEST", "sourceId must be a non-empty string")
    if not isinstance(file_path, str) or not file_path:
        raise AgentError("BAD_REQUEST", "filePath must be a non-empty string")
    if not isinstance(key_path, str) or not key_path:
        raise AgentError("BAD_REQUEST", "keyPath must be a non-empty string")

    resolved = ensure_allowed_root(file_path, options.get("allowedRoots", []))
    if os.path.islink(file_path):
        raise AgentError("PATH_ESCAPE", "symlink YAML files are not writable")
    if not os.path.isfile(resolved):
        raise AgentError("NOT_FOUND", "YAML file does not exist")

    root = _root(options, resolved)
    _, refs, _ = index_yaml_file(root, resolved)
    matches = [
        ref
        for ref in refs
        if ref.sourceId == source_id and ref.keyPath == key_path
    ]
    if len(matches) != 1:
        raise AgentError("NOT_FOUND", "sourceId/keyPath does not match a YAML key")
    ref = matches[0]
    if require_existing and canonical_path(ref.filePath) != resolved:
        raise AgentError("BAD_REQUEST", "filePath does not match the indexed source")
    return ref


def _root(options: dict[str, Any], path: str) -> str:
    roots = options.get("allowedRoots", [])
    if not roots:
        raise AgentError("ROOT_NOT_ALLOWED", "no workspace root is allowed")
    for root in roots:
        candidate = canonical_path(root)
        target = canonical_path(path)
        if candidate == target or target.startswith(candidate.rstrip("/") + "/"):
            return candidate
    raise AgentError("ROOT_NOT_ALLOWED", "path is outside allowed roots")


def _backup_dir(options: dict[str, Any], root: str) -> str:
    configured = options.get("backupDir")
    if configured is None:
        return os.path.join(root, ".rosui", "backups")
    if not isinstance(configured, str) or not configured:
        raise AgentError("BAD_REQUEST", "backupDir must be a non-empty string")
    return ensure_allowed_root(configured, options.get("allowedRoots", [root]))


def _require_fields(
    body: dict[str, Any], required: set[str], route: str
) -> None:
    if set(body) != required:
        raise AgentError("BAD_REQUEST", f"{route} has unexpected or missing fields")


def _body_object(body: Optional[dict[str, Any]]) -> dict[str, Any]:
    if not isinstance(body, dict):
        raise AgentError("BAD_REQUEST", "request body must be a JSON object")
    return body


__all__ = ["PARAM_WRITE_ROUTES", "handle_param_write_request"]
