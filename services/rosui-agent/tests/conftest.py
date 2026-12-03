"""Import shim for root-level unittest discovery.

Project tests import ``conftest`` directly; when discovery starts at
``services/rosui-agent/tests`` that module is not on ``sys.path``.  Reuse the
root bootstrap so project tests keep their original directory-level behavior.
"""

from __future__ import annotations

from _bootstrap import install as _install

_install()

# Re-export the project bootstrap's public helper for compatibility.
from _bootstrap import install  # noqa: F401,E402
