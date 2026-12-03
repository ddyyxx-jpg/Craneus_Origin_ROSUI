"""Fixed-template execution planning and process management (M2 / protocol 2).

This package never accepts arbitrary shell strings.  Plans are built from a
closed set of templates and an argv *list*; execution uses
``subprocess.Popen(argv, start_new_session=True)`` and process groups are
reclaimed only after a ``/proc/<pid>/stat`` starttime check.
"""

from __future__ import annotations

from .process import ProcessRecord, ProcessRegistry, default_registry, read_starttime
from .templates import TEMPLATE_IDS, VISUALIZER_IDS, plan_execution

__all__ = [
    "TEMPLATE_IDS",
    "VISUALIZER_IDS",
    "ProcessRecord",
    "ProcessRegistry",
    "default_registry",
    "plan_execution",
    "read_starttime",
]
