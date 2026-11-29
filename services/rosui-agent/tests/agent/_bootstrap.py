"""Bootstrap the hyphenated ``rosui-agent`` directory as package ``rosui_agent``."""

from __future__ import annotations

import importlib.util
import pathlib
import sys

AGENT_ROOT = pathlib.Path(__file__).resolve().parents[2]
PACKAGE_NAME = "rosui_agent"


def install() -> None:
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
