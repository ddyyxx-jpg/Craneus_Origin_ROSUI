"""Fixed-template argv/cwd/env planning for M2 execution routes.

Only the closed template set below is accepted.  Every argument is validated
and passed as an individual argv element; no shell string, shell metacharacter,
``sudo`` or arbitrary command is ever accepted or sourced.
"""

from __future__ import annotations

import os
import re
import shutil
from typing import Any

from ..security import AgentError, canonical_path, check_relative_path

TEMPLATE_IDS = ("build", "launch", "node", "visualizer")
VISUALIZER_IDS = ("rviz", "gazebo", "none")

# Reject shell metacharacters, whitespace, globbing, redirections, quoting,
# substitution, NUL/control bytes and comment markers in any user-supplied
# argument.  This is a defence-in-depth check: argv is never passed to a
# shell, but rejecting these characters keeps "looks like a command" payloads
# out of the plan entirely.
_SHELL_META = re.compile(r"[\x00-\x20\x7f|;&<>$`\\\"'*?!(){}\[\]~#]")
_SAFE_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]*\Z")
_LAUNCH_FILE = re.compile(r"[A-Za-z0-9_./-]+\Z")


def plan_execution(
    workspaceRoot: Any,
    templateId: Any,
    *,
    packageName: Any = None,
    launchFile: Any = None,
    nodeName: Any = None,
    visualizer: Any = None,
    allowedRoots: Any = None,
) -> dict[str, Any]:
    """Build a plan data object for *templateId* without launching anything."""
    roots = allowedRoots if isinstance(allowedRoots, (list, tuple)) else []
    root = _workspace_root(workspaceRoot, roots)
    template = _template_id(templateId)

    warnings: list[str] = []
    argv: list[str] = []

    if template == "build":
        argv = ["colcon", "build", "--base-paths", root]
        warnings.append("build writes build/install/log under the workspace root")

    elif template == "launch":
        package = _safe_name(packageName, "packageName")
        launch = _launch_file(launchFile)
        argv = ["ros2", "launch", package, launch]

    elif template == "node":
        package = _safe_name(packageName, "packageName")
        node = _safe_name(nodeName, "nodeName")
        argv = ["ros2", "run", package, node]

    elif template == "visualizer":
        visual = _visualizer(visualizer)
        if visual == "rviz":
            argv = ["rviz2"]
            warnings.append("rviz defaults are used; pass a launch file via the launch template for custom config")
        elif visual == "gazebo":
            argv = ["gazebo"]
            warnings.append("gazebo is started without a world; supply a world through the launch template")
        else:
            warnings.append("visualizer 'none' produces no command; it cannot be executed")

    argv = _resolve_executable(argv, warnings)
    env = _plan_env(root)
    return {
        "protocol": 2,
        "templateId": template,
        "argv": argv,
        "cwd": root,
        "env": env,
        "dryRun": True,
        "warnings": warnings,
    }


def _resolve_executable(argv: list[str], warnings: list[str]) -> list[str]:
    """Resolve known ROS executables to absolute paths, warning when absent."""
    if not argv:
        return argv
    resolved = list(argv)
    command = resolved[0]
    if command not in {"colcon", "ros2", "rviz2", "gazebo"}:
        return resolved
    found = shutil.which(command)
    if found:
        resolved[0] = found
    else:
        warnings.append(f"{command} not found on PATH")
    return resolved


def _workspace_root(value: Any, allowed_roots: Any) -> str:
    if not isinstance(value, str) or not value:
        raise AgentError("BAD_REQUEST", "workspaceRoot must be a non-empty string")
    # Absolute path required; realpath must land inside an allowed root.
    canonical = canonical_path(value)
    roots = [canonical_path(item) for item in allowed_roots if isinstance(item, str) and item]
    if not roots or not any(_within(item, canonical) for item in roots):
        raise AgentError("ROOT_NOT_ALLOWED", "workspaceRoot is outside allowed roots")
    if not os.path.isdir(canonical):
        raise AgentError("NOT_FOUND", "workspaceRoot is not a directory")
    return canonical


def _template_id(value: Any) -> str:
    if not isinstance(value, str) or value not in TEMPLATE_IDS:
        raise AgentError("BAD_REQUEST", "unknown or missing templateId")
    return value


def _safe_name(value: Any, field: str) -> str:
    if not isinstance(value, str) or _SAFE_NAME.fullmatch(value) is None:
        raise AgentError("BAD_REQUEST", f"{field} must be a plain identifier")
    if _SHELL_META.search(value):
        raise AgentError("BAD_REQUEST", f"{field} contains forbidden characters")
    return value


def _launch_file(value: Any) -> str:
    if not isinstance(value, str) or not value:
        raise AgentError("BAD_REQUEST", "launchFile is required for the launch template")
    normalized = check_relative_path(value)
    if _LAUNCH_FILE.fullmatch(normalized) is None or ".." in normalized.split("/"):
        raise AgentError("BAD_REQUEST", "launchFile must be a relative ROS package path")
    # A leading dash would turn the launch file into a ``ros2 launch`` option
    # (e.g. ``--help``), so it must never reach argv.
    if normalized.startswith("-"):
        raise AgentError("BAD_REQUEST", "launchFile must not start with '-'")
    if _SHELL_META.search(normalized):
        raise AgentError("BAD_REQUEST", "launchFile contains forbidden characters")
    return normalized


def _visualizer(value: Any) -> str:
    if not isinstance(value, str) or value not in VISUALIZER_IDS:
        raise AgentError("BAD_REQUEST", "visualizer must be 'rviz', 'gazebo' or 'none'")
    return value


def _plan_env(root: str) -> dict[str, str]:
    """Minimal deterministic environment; never sources user shell scripts."""
    return {
        "ROSUI_WORKSPACE_ROOT": root,
        "PYTHONUNBUFFERED": "1",
    }


def _within(root: str, target: str) -> bool:
    if root == "/":
        return target.startswith("/")
    return target == root or target.startswith(root + "/")
