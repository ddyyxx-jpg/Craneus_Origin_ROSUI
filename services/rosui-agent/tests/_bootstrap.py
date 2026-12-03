"""Root-level unittest shim for the hyphenated ``rosui-agent`` directory.

Agent and project tests historically import ``_bootstrap`` and ``conftest``
from their own directories.  A root-level ``unittest discover -s tests`` only
puts the tests directory on ``sys.path``, so re-export the same helpers here
without weakening either existing bootstrap.
"""

from __future__ import annotations

import importlib.util
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
AGENT_ROOT = ROOT
PACKAGE_NAME = "rosui_agent"


def install() -> None:
    """Register ``rosui_agent`` as a package backed by the agent directory."""
    existing = sys.modules.get(PACKAGE_NAME)
    if existing is not None and list(getattr(existing, "__path__", [])) != [str(AGENT_ROOT)]:
        sys.modules.pop(PACKAGE_NAME, None)
    if PACKAGE_NAME in sys.modules:
        return
    spec = importlib.util.spec_from_file_location(
        PACKAGE_NAME,
        AGENT_ROOT / "__init__.py",
        submodule_search_locations=[str(AGENT_ROOT)],
    )
    if spec is None or spec.loader is None:
        raise RuntimeError(f"cannot load {PACKAGE_NAME}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[PACKAGE_NAME] = module
    spec.loader.exec_module(module)
