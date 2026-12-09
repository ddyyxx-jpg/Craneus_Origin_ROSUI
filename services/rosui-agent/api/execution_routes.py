"""Transport-agnostic ``/api/execution/*`` dispatcher (M2 / protocol 2).

Routes:
  POST /api/execution/plan
  POST /api/execution/start
  POST /api/execution/stop
  GET  /api/execution/processes
  POST /api/execution/logs
"""

from __future__ import annotations

from typing import Any, Optional

from ..execution import default_registry, plan_execution
from ..security import AgentError, error_envelope, ok_envelope

EXECUTION_ROUTES = (
    "POST /api/execution/plan",
    "POST /api/execution/start",
    "POST /api/execution/stop",
    "GET /api/execution/processes",
    "POST /api/execution/logs",
)

_PLAN_FIELDS = {
    "workspaceRoot",
    "templateId",
    "packageName",
    "launchFile",
    "nodeName",
    "visualizer",
}
_START_FIELDS = _PLAN_FIELDS | {"dryRun", "allowExecute"}


def handle_execution_request(
    method: str,
    path: str,
    body: Optional[dict[str, Any]] = None,
    *,
    options: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    """Return an M1-shaped envelope carrying ``protocol: 2`` in success data."""
    options = options or {}
    route = f"{method.upper()} {path}"
    try:
        if route == "POST /api/execution/plan":
            return ok_envelope(_plan(_body_object(body), options))
        if route == "POST /api/execution/start":
            return ok_envelope(_start(_body_object(body), options))
        if route == "POST /api/execution/stop":
            return ok_envelope(_stop(_body_object(body), options))
        if route == "GET /api/execution/processes":
            return ok_envelope(_processes(options))
        if route == "POST /api/execution/logs":
            return ok_envelope(_logs(_body_object(body), options))
        raise AgentError("NOT_FOUND", "unknown execution route")
    except AgentError as exc:
        return exc.to_envelope()
    except (OSError, ValueError, TypeError):
        return error_envelope("BAD_REQUEST", "invalid execution request")


def _body_object(body: Optional[dict[str, Any]]) -> dict[str, Any]:
    if not isinstance(body, dict):
        raise AgentError("BAD_REQUEST", "request body must be a JSON object")
    return body


def _plan(body: dict[str, Any], options: dict[str, Any]) -> dict[str, Any]:
    if not body or set(body) - _PLAN_FIELDS:
        raise AgentError("BAD_REQUEST", "unknown field in execution plan request")
    for required in ("workspaceRoot", "templateId"):
        if required not in body:
            raise AgentError("BAD_REQUEST", f"{required} is required")
    return plan_execution(
        body["workspaceRoot"],
        body["templateId"],
        packageName=body.get("packageName"),
        launchFile=body.get("launchFile"),
        nodeName=body.get("nodeName"),
        visualizer=body.get("visualizer"),
        allowedRoots=options.get("allowedRoots", []),
    )


def _start(body: dict[str, Any], options: dict[str, Any]) -> dict[str, Any]:
    if not body or set(body) - _START_FIELDS:
        raise AgentError("BAD_REQUEST", "unknown field in execution start request")
    for required in ("workspaceRoot", "templateId"):
        if required not in body:
            raise AgentError("BAD_REQUEST", f"{required} is required")
    dry_run = body.get("dryRun", True)
    if not isinstance(dry_run, bool):
        raise AgentError("BAD_REQUEST", "dryRun must be a boolean")

    plan = plan_execution(
        body["workspaceRoot"],
        body["templateId"],
        packageName=body.get("packageName"),
        launchFile=body.get("launchFile"),
        nodeName=body.get("nodeName"),
        visualizer=body.get("visualizer"),
        allowedRoots=options.get("allowedRoots", []),
    )
    if dry_run:
        return plan

    if not plan["argv"]:
        raise AgentError("BAD_REQUEST", "template produced an empty argv; nothing to execute")

    if body.get("allowExecute") is not True:
        raise AgentError("WRITE_DISABLED", "execution is disabled until allowExecute is true")

    registry = options.get("processRegistry", default_registry)
    started = registry.start(plan["templateId"], plan["argv"], plan["cwd"], plan["env"])
    return {
        "protocol": 2,
        **started,
        "dryRun": False,
    }


def _stop(body: dict[str, Any], options: dict[str, Any]) -> dict[str, Any]:
    if set(body) != {"processId"}:
        raise AgentError("BAD_REQUEST", "stop expects exactly {processId}")
    registry = options.get("processRegistry", default_registry)
    stopped = registry.stop(body["processId"])
    return {"protocol": 2, **stopped}


def _processes(options: dict[str, Any]) -> dict[str, Any]:
    registry = options.get("processRegistry", default_registry)
    return {"protocol": 2, "processes": registry.list()}


def _logs(body: dict[str, Any], options: dict[str, Any]) -> dict[str, Any]:
    if not body or set(body) - {"processId", "after"}:
        raise AgentError("BAD_REQUEST", "logs expects {processId, after?}")
    if "processId" not in body:
        raise AgentError("BAD_REQUEST", "processId is required")
    after = body.get("after", 0)
    if isinstance(after, bool) or not isinstance(after, int) or after < 0:
        raise AgentError("BAD_REQUEST", "after must be a non-negative integer")
    registry = options.get("processRegistry", default_registry)
    result = registry.logs(body["processId"], after)
    return {"protocol": 4, "processId": body["processId"], **result}
