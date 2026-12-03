"""Project/sidecar HTTP surface (WS-C).

WS-A owns the HTTP server, token validation and generic envelope helpers.  This
module exposes a transport-agnostic dispatcher operating on literal method,
path and JSON body values; the server can mount these paths without WS-C
touching ``server.py`` or the workspace/vscode routes.
"""

from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import Any, Optional

from ..project.manager import ProjectManager, RosuiProjectError
from ..sidecar.workspaces import canonical_path
from ..sidecar.workspaces import (
    WorkspacesStore,
    default_config_path,
    normalize_recent,
    workspace_id_for_root,
)

PROJECT_ROUTES = (
    "POST /api/project/create",
    "POST /api/project/open",
    "POST /api/project/validate",
    "GET /api/project/recent",
)


class ProjectApiError(Exception):
    """Contract ErrorCode plus HTTP status for project routes."""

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

    def __init__(self, code: str, message: str, detail: Any = None) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.detail = detail

    @property
    def status(self) -> int:
        return self.HTTP_STATUS.get(self.code, 400)


def envelope_ok(data: Any) -> dict[str, Any]:
    return {"ok": True, "data": data}


def envelope_error(error: ProjectApiError) -> dict[str, Any]:
    payload: dict[str, Any] = {"code": error.code, "message": error.message}
    if error.detail is not None:
        payload["detail"] = error.detail
    return {"ok": False, "error": payload}


def _require_object(body: Any) -> dict[str, Any]:
    if not isinstance(body, dict):
        raise ProjectApiError("BAD_REQUEST", "request body must be a JSON object")
    return body


def _require_string(body: dict[str, Any], key: str) -> str:
    value = body.get(key)
    if not isinstance(value, str) or not value:
        raise ProjectApiError("BAD_REQUEST", f"{key} must be a non-empty string")
    return value


def _normalize_roots(allowed_roots: list[str]) -> list[str]:
    roots: list[str] = []
    for item in allowed_roots:
        if not isinstance(item, str) or not item:
            raise ProjectApiError("BAD_REQUEST", "allowedRoots must contain realpaths")
        roots.append(canonical_path(item))
    return roots


def _allowed_root(value: Any, allowed_roots: list[str]) -> str:
    if not isinstance(value, str) or not value:
        raise ProjectApiError("BAD_REQUEST", "root must be a non-empty string")
    if ".." in Path(value).parts:
        raise ProjectApiError("PATH_ESCAPE", "path components may not include '..'")
    root = canonical_path(value)
    if not any(
        root == allowed or root.startswith(allowed.rstrip("/") + "/")
        for allowed in allowed_roots
    ):
        raise ProjectApiError("ROOT_NOT_ALLOWED", "root is not in the allowed roots")
    return root


def _manager_options(
    options: dict[str, Any],
) -> tuple[ProjectManager, list[str], Optional[str]]:
    """Return manager, allowed roots and the optional project base.

    ``projectBase`` must be inside an allowed root.  When it is absent,
    projects may live under any allowed root.
    """
    raw_roots = options.get("allowedRoots", [])
    if not isinstance(raw_roots, list):
        raise ProjectApiError("BAD_REQUEST", "allowedRoots must be an array")
    allowed_roots = _normalize_roots(raw_roots)
    base = options.get("projectBase")
    if base is None:
        manager = ProjectManager()
    elif isinstance(base, str) and base:
        if not allowed_roots:
            raise ProjectApiError("ROOT_NOT_ALLOWED", "projectBase requires allowed roots")
        base_root = canonical_path(base)
        if not any(
            base_root == root or base_root.startswith(root.rstrip("/") + "/")
            for root in allowed_roots
        ):
            raise ProjectApiError("ROOT_NOT_ALLOWED", "projectBase is outside allowed roots")
        manager = ProjectManager(base_root)
    else:
        raise ProjectApiError("BAD_REQUEST", "projectBase must be a string")
    return manager, allowed_roots, base


def _config_path(options: dict[str, Any]) -> str:
    value = options.get("workspacesPath")
    if value is None:
        return default_config_path()
    if not isinstance(value, str) or not value:
        raise ProjectApiError("BAD_REQUEST", "workspacesPath must be a string")
    return canonical_path(value)


def _create(
    body: dict[str, Any], options: dict[str, Any]
) -> dict[str, Any]:
    name = _require_string(body, "name")
    root_value = _require_string(body, "workspaceRoot")
    manager, allowed_roots, _ = _manager_options(options)
    root = _allowed_root(root_value, allowed_roots)
    ui = body.get("ui")
    if ui is not None and not isinstance(ui, dict):
        raise ProjectApiError("BAD_REQUEST", "ui must be an object or null")
    try:
        result = manager.create(name, root, ui=ui)
    except RosuiProjectError as exc:
        raise ProjectApiError(exc.code, exc.message, exc.detail) from exc
    store = WorkspacesStore(_config_path(options))
    config = store.touch(root)
    return {
        **result.to_json(),
        "workspaceId": workspace_id_for_root(root),
        "recent": config.recent,
    }


def _open_project(body: dict[str, Any], options: dict[str, Any]) -> dict[str, Any]:
    path = _require_string(body, "path")
    manager, allowed_roots, project_base = _manager_options(options)
    # Project paths must live under the configured project base, or under any
    # allowed root when no explicit base is set.  '..' and symlinks are
    # rejected by the manager's canonicalisation/containment check.
    project_roots = [canonical_path(project_base)] if project_base else allowed_roots
    try:
        result = manager.open(path, project_roots=project_roots)
    except RosuiProjectError as exc:
        raise ProjectApiError(exc.code, exc.message, exc.detail) from exc
    # The on-disk workspaceRoot is untrusted input: it must also be within the
    # allowed roots before it is written to the recent-workspaces file.
    root = _allowed_root(result.project["workspaceRoot"], allowed_roots)
    store = WorkspacesStore(_config_path(options))
    config = store.touch(root)
    return {
        **result.to_json(),
        "workspaceId": workspace_id_for_root(root),
        "recent": config.recent,
    }


def _validate(body: dict[str, Any], options: dict[str, Any]) -> dict[str, Any]:
    path = _require_string(body, "path")
    manager, allowed_roots, project_base = _manager_options(options)
    project_roots = [canonical_path(project_base)] if project_base else allowed_roots
    try:
        result = manager.open(path, project_roots=project_roots)
    except RosuiProjectError as exc:
        raise ProjectApiError(exc.code, exc.message, exc.detail) from exc
    return {
        "path": result.path,
        "valid": True,
        "warning": result.warning,
    }


def _recent(options: dict[str, Any]) -> dict[str, Any]:
    path = _config_path(options)
    store = WorkspacesStore(path)
    config = store.read()
    return {
        "workspaces": normalize_recent(config.recent),
        "configPath": canonical_path(path),
        "warning": config.warning,
    }


def handle_project_request(
    method: str,
    path: str,
    body: Optional[dict[str, Any]] = None,
    *,
    options: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    """Dispatch a project route to a strict M1 envelope.

    ``options`` is supplied by the owning server: ``allowedRoots`` (required
    for create/open), optional ``projectBase`` and optional ``workspacesPath``.
    No token handling is done here; WS-A validates ``X-Rosui-Token``.
    """
    options = options or {}
    route = f"{method.upper()} {path}"
    try:
        if route == "POST /api/project/create":
            return envelope_ok(_create(_require_object(body), options))
        if route == "POST /api/project/open":
            return envelope_ok(_open_project(_require_object(body), options))
        if route == "POST /api/project/validate":
            return envelope_ok(_validate(_require_object(body), options))
        if route == "GET /api/project/recent":
            return envelope_ok(_recent(options))
        raise ProjectApiError("NOT_FOUND", "unknown project route")
    except ProjectApiError as exc:
        return envelope_error(
            ProjectApiError(exc.code, exc.message, _safe_detail(exc.detail))
        )
    except RosuiProjectError as exc:
        return envelope_error(
            ProjectApiError(
                exc.code,
                "project operation failed",
                _safe_detail(exc.detail),
            )
        )
    except (ValueError, OSError):
        return envelope_error(
            ProjectApiError("BAD_REQUEST", "project operation failed")
        )


def _safe_detail(detail: Any) -> Any:
    """Strip manager-supplied detail to a path-free stable field."""
    if detail is None:
        return None
    if isinstance(detail, bool):
        return str(detail).lower()
    if isinstance(detail, (int, float)):
        return detail
    return "project operation rejected"
