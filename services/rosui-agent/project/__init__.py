""".rosui project scaffold and validation for M1.

Exports are resolved lazily: importing ``project.paths`` must not initialize
``project.model`` or ``project.manager`` while the sidecar package is still
loading.
"""

import sys
from importlib import import_module

__all__ = [
    "PROJECT_JSON_FIELDS",
    "graph_ir_document",
    "make_export_manifest",
    "make_project_json",
    "validate_export_manifest",
    "validate_graph_ir",
    "validate_project_json",
    "ProjectManager",
    "ProjectResult",
    "RosuiProjectError",
]

_MODEL_EXPORTS = frozenset(
    {
        "PROJECT_JSON_FIELDS",
        "graph_ir_document",
        "make_export_manifest",
        "make_project_json",
        "validate_export_manifest",
        "validate_graph_ir",
        "validate_project_json",
    }
)
_MANAGER_EXPORTS = frozenset({"ProjectManager", "ProjectResult", "RosuiProjectError"})


def __getattr__(name: str):
    target = "model" if name in _MODEL_EXPORTS else "manager" if name in _MANAGER_EXPORTS else None
    if target is None:
        raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
    module = import_module(f"{__name__}.{target}")
    value = getattr(module, name)
    globals()[name] = value
    setattr(sys.modules[__name__], name, value)
    return value
