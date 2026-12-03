"""Unittest bootstrap for WS-C project tests.

The agent directory is hyphenated and therefore not importable as a plain
Python package name.  Registering a namespace package alias here lets the
tests (and optionally the server) use ``rosui_agent.project`` etc. without
adding third-party dependencies or modifying WS-A-owned files.
"""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path
from types import ModuleType

AGENT_ROOT = Path(__file__).resolve().parents[2]
ALIAS = "rosui_agent"


def _ensure_alias() -> None:
    if ALIAS in sys.modules:
        return
    module = ModuleType(ALIAS)
    module.__path__ = [str(AGENT_ROOT)]
    module.__package__ = ALIAS
    sys.modules[ALIAS] = module

    def load(name: str, path: Path) -> None:
        if name in sys.modules:
            return
        spec = importlib.util.spec_from_file_location(
            name, path / "__init__.py", submodule_search_locations=[str(path)]
        )
        if spec is None or spec.loader is None:
            raise RuntimeError(f"cannot load {name}")
        child = importlib.util.module_from_spec(spec)
        sys.modules[name] = child
        spec.loader.exec_module(child)

    load(f"{ALIAS}.project", AGENT_ROOT / "project")
    load(f"{ALIAS}.sidecar", AGENT_ROOT / "sidecar")
    load(f"{ALIAS}.api", AGENT_ROOT / "api")
    setattr(module, "project", sys.modules[f"{ALIAS}.project"])
    setattr(module, "sidecar", sys.modules[f"{ALIAS}.sidecar"])
    setattr(module, "api", sys.modules[f"{ALIAS}.api"])


_ensure_alias()
