"""Transport-agnostic ``/api/vscode/open`` dispatcher (WS-A)."""

from __future__ import annotations

import os
import shlex
import shutil
import subprocess
from typing import Any, Optional

from ..security import (
    AgentError,
    canonical_path,
    ensure_allowed_root,
    error_envelope,
    ok_envelope,
)

VSCODE_ROUTES = ("POST /api/vscode/open",)
_EDITORS = ("code", "code-insiders", "codium")


def handle_vscode_request(
    method: str,
    path: str,
    body: Optional[dict[str, Any]] = None,
    *,
    options: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    options = options or {}
    route = f"{method.upper()} {path}"
    try:
        if route == "POST /api/vscode/open":
            return ok_envelope(_open(_body_object(body), options))
        raise AgentError("NOT_FOUND", "unknown vscode route")
    except AgentError as exc:
        return exc.to_envelope()
    except (OSError, ValueError, TypeError) as exc:
        return error_envelope("BAD_REQUEST", "invalid vscode request", str(exc))


def _open(body: dict[str, Any], options: dict[str, Any]) -> dict[str, Any]:
    if set(body) - {"path", "line", "column", "dryRun"}:
        raise AgentError("BAD_REQUEST", "unknown field in vscode/open request")
    if "path" not in body or "line" not in body:
        raise AgentError("BAD_REQUEST", "path and line are required")
    if not isinstance(body["path"], str) or not body["path"]:
        raise AgentError("BAD_REQUEST", "path must be a non-empty string")
    line = _positive_int(body["line"], "line")
    column = _positive_int(body.get("column", 1), "column")
    dry_run = body.get("dryRun", True)
    if not isinstance(dry_run, bool):
        raise AgentError("BAD_REQUEST", "dryRun must be a boolean")

    allowed_roots = options.get("allowedRoots", [])
    target = ensure_allowed_root(body["path"], allowed_roots)
    if not os.path.isfile(target):
        raise AgentError("NOT_FOUND", "vscode target is not a file")

    def response(command: list[str], opened: bool) -> dict[str, Any]:
        display = " ".join(shlex.quote(item) for item in command)
        return {
            "path": target,
            "line": line,
            "column": column,
            "dryRun": dry_run,
            "command": command,
            "displayCommand": display,
            "opened": opened,
        }

    if dry_run:
        return response(["code", "-g", f"{target}:{line}:{column}"], False)
    editor = _find_editor(options)
    command = [editor, "-g", f"{target}:{line}:{column}"]
    try:
        subprocess.Popen(command, close_fds=True, start_new_session=True)
    except OSError as exc:
        raise AgentError("VSCODE_NOT_FOUND", f"failed to launch editor: {exc}") from exc
    return response(command, True)


def _find_editor(options: dict[str, Any]) -> str:
    override = options.get("vscodeExecutable")
    if override is not None:
        if not isinstance(override, str) or not override or os.path.isabs(override):
            raise AgentError("BAD_REQUEST", "vscodeExecutable must be a command name")
        found = shutil.which(override)
        if found is None:
            raise AgentError("VSCODE_NOT_FOUND", f"editor not found: {override}")
        return found
    for name in _EDITORS:
        found = shutil.which(name)
        if found is not None:
            return found
    raise AgentError("VSCODE_NOT_FOUND", "no supported VSCode executable found")


def _body_object(body: Optional[dict[str, Any]]) -> dict[str, Any]:
    if not isinstance(body, dict):
        raise AgentError("BAD_REQUEST", "request body must be a JSON object")
    return body


def _positive_int(value: Any, name: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or value < 1:
        raise AgentError("BAD_REQUEST", f"{name} must be an integer >= 1")
    return value
