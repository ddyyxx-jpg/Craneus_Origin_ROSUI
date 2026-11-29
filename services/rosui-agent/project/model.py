"""DTOs and strict validators for the frozen M1 ``.rosui`` on-disk format."""

from __future__ import annotations

import math
from datetime import datetime, timezone
from typing import Any, Optional

PROJECT_JSON_FIELDS = frozenset(
    {"version", "name", "workspaceRoot", "createdAt", "updatedAt", "ui"}
)
UI_FIELDS = frozenset({"openTabs", "activeTab", "dockSizes"})
MANIFEST_FIELDS = frozenset(
    {
        "schemaVersion",
        "status",
        "sourceRoot",
        "createdAt",
        "updatedAt",
        "files",
        "warnings",
    }
)

# GraphIR v1 enums mirror packages/ir/src/index.ts exactly.
PARAM_VALUE_TYPES = frozenset(
    {"double", "integer", "boolean", "string", "string_array", "double_array"}
)
PARAM_MODES = frozenset({"static", "runtime"})
PARAM_WIDGETS = frozenset({"number", "text", "boolean", "select", "pose", "json"})
PARAM_BINDING_FIELDS = frozenset(
    {"node", "param", "valueType", "mode", "widget", "value", "constraints"}
)
PARAM_CONSTRAINT_FIELDS = frozenset({"min", "max", "step", "options", "unit"})
NODE_IR_FIELDS = frozenset({"id", "type", "position", "params"})
EDGE_IR_FIELDS = frozenset(
    {"id", "source", "sourcePort", "target", "targetPort"}
)


class ProjectValidationError(ValueError):
    """Raised when a project document violates the frozen contract."""


def _is_timestamp(value: Any) -> bool:
    if not isinstance(value, str) or not value.endswith("Z"):
        return False
    try:
        datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ")
        return True
    except ValueError:
        return False


def utc_now(now: Optional[datetime] = None) -> str:
    """ISO 8601 UTC timestamp ending in ``Z`` (local to avoid sidecar cycles)."""
    value = now or datetime.now(timezone.utc)
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def graph_ir_document() -> dict[str, Any]:
    """Empty GraphIR v1 document; the app default graph is never modified."""
    return {"version": 1, "nodes": [], "edges": []}


def make_project_json(
    name: str,
    workspace_root: str,
    *,
    created_at: Optional[str] = None,
    updated_at: Optional[str] = None,
    ui: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    """Build a project.json document with only frozen top-level fields."""
    stamp = created_at or utc_now()
    document: dict[str, Any] = {
        "version": 1,
        "name": name,
        "workspaceRoot": workspace_root,
        "createdAt": stamp,
        "updatedAt": updated_at or stamp,
    }
    if ui is not None:
        document["ui"] = ui
    return document


def make_export_manifest(
    source_root: Optional[str] = None,
    *,
    created_at: Optional[str] = None,
    updated_at: Optional[str] = None,
) -> dict[str, Any]:
    """Build the M1 not-exported export-manifest skeleton."""
    stamp = created_at or utc_now()
    return {
        "schemaVersion": 1,
        "status": "not_exported",
        "sourceRoot": source_root,
        "createdAt": stamp,
        "updatedAt": updated_at or stamp,
        "files": [],
        "warnings": [],
    }


def validate_project_json(value: Any) -> dict[str, Any]:
    """Validate a project.json document and return it unchanged."""
    if not isinstance(value, dict):
        raise ProjectValidationError("project.json must be a JSON object")
    unknown = set(value) - PROJECT_JSON_FIELDS
    if unknown:
        raise ProjectValidationError(
            f"project.json has unknown fields: {', '.join(sorted(unknown))}"
        )
    if value.get("version") != 1 or isinstance(value.get("version"), bool):
        raise ProjectValidationError("project.json version must be 1")
    if not isinstance(value.get("name"), str) or not value["name"]:
        raise ProjectValidationError("project.json name must be a non-empty string")
    root = value.get("workspaceRoot")
    if not isinstance(root, str) or not root.startswith("/") or ".." in root.split("/"):
        raise ProjectValidationError("workspaceRoot must be an absolute realpath")
    for field in ("createdAt", "updatedAt"):
        if not _is_timestamp(value.get(field)):
            raise ProjectValidationError(f"{field} must be ISO 8601 UTC")
    if "ui" in value and value["ui"] is not None:
        ui = value["ui"]
        if not isinstance(ui, dict):
            raise ProjectValidationError("ui must be an object or null")
        unknown_ui = set(ui) - UI_FIELDS
        if unknown_ui:
            raise ProjectValidationError(
                f"ui has unknown fields: {', '.join(sorted(unknown_ui))}"
            )
        if "openTabs" in ui and not (
            isinstance(ui["openTabs"], list)
            and all(isinstance(tab, str) and not tab.startswith("/") for tab in ui["openTabs"])
        ):
            raise ProjectValidationError("openTabs must contain non-absolute tab refs")
        if "activeTab" in ui and ui["activeTab"] is not None and not isinstance(
            ui["activeTab"], str
        ):
            raise ProjectValidationError("activeTab must be a string or null")
        if "dockSizes" in ui and not (
            isinstance(ui["dockSizes"], dict)
            and all(
                isinstance(key, str) and isinstance(size, (int, float)) and not isinstance(size, bool)
                for key, size in ui["dockSizes"].items()
            )
        ):
            raise ProjectValidationError("dockSizes must map strings to numbers")
    return value


def _is_finite_number(value: Any) -> bool:
    """zod ``z.number().finite()``: int/float, never bool, NaN or Infinity."""
    return (
        isinstance(value, (int, float))
        and not isinstance(value, bool)
        and math.isfinite(value)
    )


def _require_nonempty_string(value: Any, label: str) -> None:
    if not isinstance(value, str) or not value:
        raise ProjectValidationError(f"{label} must be a non-empty string")


def _validate_param_constraints(value: Any, label: str) -> None:
    if not isinstance(value, dict):
        raise ProjectValidationError(f"{label} must be an object")
    unknown = set(value) - PARAM_CONSTRAINT_FIELDS
    if unknown:
        raise ProjectValidationError(
            f"{label} has unknown fields: {', '.join(sorted(unknown))}"
        )
    for key in ("min", "max"):
        if key in value and not _is_finite_number(value[key]):
            raise ProjectValidationError(f"{label}.{key} must be a finite number")
    if "step" in value and not (
        _is_finite_number(value["step"]) and value["step"] > 0
    ):
        raise ProjectValidationError(f"{label}.step must be a positive finite number")
    if "options" in value and not (
        isinstance(value["options"], list)
        and all(isinstance(item, str) for item in value["options"])
    ):
        raise ProjectValidationError(f"{label}.options must be an array of strings")
    if "unit" in value and not isinstance(value["unit"], str):
        raise ProjectValidationError(f"{label}.unit must be a string")


def _validate_param_binding(value: Any, label: str) -> None:
    if not isinstance(value, dict):
        raise ProjectValidationError(f"{label} must be an object")
    unknown = set(value) - PARAM_BINDING_FIELDS
    if unknown:
        raise ProjectValidationError(
            f"{label} has unknown fields: {', '.join(sorted(unknown))}"
        )
    _require_nonempty_string(value.get("node"), f"{label}.node")
    _require_nonempty_string(value.get("param"), f"{label}.param")
    if not isinstance(value.get("valueType"), str) or value["valueType"] not in PARAM_VALUE_TYPES:
        raise ProjectValidationError(f"{label}.valueType has an invalid enum value")
    if not isinstance(value.get("mode"), str) or value["mode"] not in PARAM_MODES:
        raise ProjectValidationError(f"{label}.mode has an invalid enum value")
    if not isinstance(value.get("widget"), str) or value["widget"] not in PARAM_WIDGETS:
        raise ProjectValidationError(f"{label}.widget has an invalid enum value")
    if "value" in value:
        item = value["value"]
        valid_item = (
            _is_finite_number(item)
            or isinstance(item, str)
            or isinstance(item, bool)
            or (
                isinstance(item, list)
                and all(
                    _is_finite_number(part) or isinstance(part, str) for part in item
                )
            )
        )
        if not valid_item:
            raise ProjectValidationError(f"{label}.value is not a valid ParamValue")
    if "constraints" in value:
        _validate_param_constraints(value["constraints"], f"{label}.constraints")


def validate_graph_ir(value: Any) -> dict[str, Any]:
    """Strict GraphIR v1 validation mirroring ``parseGraph(...).strict()``.

    Every object level is closed: unknown fields, wrong enum values, empty
    strings, non-finite numbers and invalid ParamBinding shapes are rejected
    exactly where zod's strict schemas would reject them.
    """
    if not isinstance(value, dict):
        raise ProjectValidationError("graph.json must be a JSON object")
    unknown = set(value) - {"version", "nodes", "edges"}
    if unknown:
        raise ProjectValidationError(
            f"graph.json has unknown fields: {', '.join(sorted(unknown))}"
        )
    if value.get("version") != 1 or isinstance(value.get("version"), bool):
        raise ProjectValidationError("graph.json version must be 1")
    if not isinstance(value.get("nodes"), list) or not isinstance(value.get("edges"), list):
        raise ProjectValidationError("graph.json nodes/edges must be arrays")
    for index, node in enumerate(value["nodes"]):
        label = f"nodes[{index}]"
        if not isinstance(node, dict) or set(node) != NODE_IR_FIELDS:
            raise ProjectValidationError(f"{label} has an invalid NodeIR shape")
        _require_nonempty_string(node["id"], f"{label}.id")
        _require_nonempty_string(node["type"], f"{label}.type")
        pos = node["position"]
        if not isinstance(pos, dict) or set(pos) != {"x", "y"}:
            raise ProjectValidationError(f"{label}.position must have x/y only")
        if not all(_is_finite_number(pos[key]) for key in ("x", "y")):
            raise ProjectValidationError(
                f"{label}.position values must be finite numbers"
            )
        params = node["params"]
        if not isinstance(params, dict):
            raise ProjectValidationError(f"{label}.params must be an object")
        for key, binding in params.items():
            _validate_param_binding(binding, f"{label}.params[{key!r}]")
    for index, edge in enumerate(value["edges"]):
        label = f"edges[{index}]"
        if not isinstance(edge, dict) or set(edge) != EDGE_IR_FIELDS:
            raise ProjectValidationError(f"{label} has an invalid EdgeIR shape")
        for key in EDGE_IR_FIELDS:
            _require_nonempty_string(edge[key], f"{label}.{key}")
    return value


def validate_export_manifest(value: Any) -> dict[str, Any]:
    """Validate the frozen M1 export-manifest skeleton."""
    if not isinstance(value, dict):
        raise ProjectValidationError("export-manifest.json must be a JSON object")
    unknown = set(value) - MANIFEST_FIELDS
    if unknown:
        raise ProjectValidationError(
            f"export-manifest.json has unknown fields: {', '.join(sorted(unknown))}"
        )
    if value.get("schemaVersion") != 1 or isinstance(value.get("schemaVersion"), bool):
        raise ProjectValidationError("schemaVersion must be 1")
    if value.get("status") != "not_exported":
        raise ProjectValidationError("M1 status must be 'not_exported'")
    source = value.get("sourceRoot")
    if source is not None and (
        not isinstance(source, str) or not source.startswith("/") or ".." in source.split("/")
    ):
        raise ProjectValidationError("sourceRoot must be an absolute realpath or null")
    for field in ("createdAt", "updatedAt"):
        if not _is_timestamp(value.get(field)):
            raise ProjectValidationError(f"{field} must be ISO 8601 UTC")
    if value.get("files") != [] or value.get("warnings") != []:
        raise ProjectValidationError("M1 files/warnings must be empty arrays")
    return value
