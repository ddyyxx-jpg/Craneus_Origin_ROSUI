"""Transport-agnostic ``/api/workspace/*`` dispatchers (WS-A)."""

from __future__ import annotations

import os
import time
from typing import Any, Optional

from ..scanner import scan_workspace
from ..security import (
    AgentError,
    canonical_path,
    ensure_allowed_root,
    error_envelope,
    ok_envelope,
    workspace_id_for_root,
)
from ..sidecar.workspaces import WorkspacesStore, normalize_recent

WORKSPACE_ROUTES = (
    "POST /api/workspace/open",
    "POST /api/workspace/scan",
    "GET /api/workspace/recent",
)


def handle_workspace_request(
    method: str,
    path: str,
    body: Optional[dict[str, Any]] = None,
    *,
    options: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    """Return a strict M1 envelope; no token handling happens here."""
    options = options or {}
    route = f"{method.upper()} {path}"
    try:
        if route == "POST /api/workspace/open":
            return ok_envelope(_open(_body_object(body), options))
        if route == "POST /api/workspace/scan":
            return ok_envelope(_scan(_body_object(body), options))
        if route == "GET /api/workspace/recent":
            return ok_envelope(_recent(options))
        raise AgentError("NOT_FOUND", "unknown workspace route")
    except AgentError as exc:
        return exc.to_envelope()
    except FileNotFoundError as exc:
        return error_envelope("NOT_FOUND", "workspace root does not exist", str(exc))
    except (OSError, ValueError, TypeError) as exc:
        return error_envelope("SCAN_FAILED", "workspace operation failed", str(exc))


def health_data(allowed_roots: list[str], version: str) -> dict[str, Any]:
    return {
        "protocol": 1,
        "mode": "m1",
        "version": version,
        "allowedRoots": [canonical_path(root) for root in allowed_roots],
        "dryRunOnly": True,
    }


def _open(body: dict[str, Any], options: dict[str, Any]) -> dict[str, Any]:
    if set(body) != {"root"}:
        raise AgentError("BAD_REQUEST", "open expects exactly {root}")
    root = ensure_allowed_root(body["root"], options.get("allowedRoots", []))
    if not os.path.isdir(root):
        raise AgentError("NOT_FOUND", "workspace root is not a directory")
    started = time.monotonic()
    snapshot, _ = scan_workspace(root)
    duration = max(0.0, (time.monotonic() - started) * 1000)
    store = _store(options)
    config = store.touch(root)
    return {
        "workspaceId": workspace_id_for_root(root),
        "root": root,
        "snapshot": snapshot,
        "recent": normalize_recent(config.recent),
        "sidecarPath": store.path,
    }


def _scan(body: dict[str, Any], options: dict[str, Any]) -> dict[str, Any]:
    if not body or set(body) - {"workspaceId", "root"}:
        raise AgentError("BAD_REQUEST", "scan expects workspaceId and/or root")
    roots = options.get("allowedRoots", [])
    workspace_id = body.get("workspaceId")
    if workspace_id is not None and not isinstance(workspace_id, str):
        raise AgentError("BAD_REQUEST", "workspaceId must be a string")
    root = body.get("root")
    if root is None:
        if not workspace_id:
            raise AgentError("BAD_REQUEST", "scan requires workspaceId or root")
        root = _root_from_recent(workspace_id, options)
    else:
        if not isinstance(root, str):
            raise AgentError("BAD_REQUEST", "root must be a string")
        root = ensure_allowed_root(root, roots)
        if workspace_id is not None and workspace_id != workspace_id_for_root(root):
            raise AgentError("BAD_REQUEST", "workspaceId does not match root")
    if not os.path.isdir(root):
        raise AgentError("NOT_FOUND", "workspace root is not a directory")
    started = time.monotonic()
    snapshot, indexed = scan_workspace(root)
    duration_ms = int((time.monotonic() - started) * 1000)
    return {
        "workspaceId": workspace_id_for_root(root),
        "root": root,
        "snapshot": snapshot,
        "durationMs": max(0, duration_ms),
        "indexedFiles": indexed,
    }


def _recent(options: dict[str, Any]) -> dict[str, Any]:
    store = _store(options)
    config = store.read()
    return {
        "workspaces": normalize_recent(config.recent),
        "configPath": store.path,
    }


def _body_object(body: Optional[dict[str, Any]]) -> dict[str, Any]:
    if not isinstance(body, dict):
        raise AgentError("BAD_REQUEST", "request body must be a JSON object")
    return body


def _store(options: dict[str, Any]) -> WorkspacesStore:
    path = options.get("workspacesPath")
    if path is None:
        return WorkspacesStore()
    if not isinstance(path, str) or not path:
        raise AgentError("BAD_REQUEST", "workspacesPath must be a string")
    return WorkspacesStore(canonical_path(path))


def _root_from_recent(workspace_id: str, options: dict[str, Any]) -> str:
    for entry in _store(options).recent():
        if entry["workspaceId"] == workspace_id:
            return ensure_allowed_root(entry["root"], options.get("allowedRoots", []))
    raise AgentError("NOT_FOUND", "workspaceId was not found in recent workspaces")
