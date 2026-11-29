"""Workspace sidecar and atomic file IO for M1."""

from .atomic import atomic_write_json, backup_path_for
from .workspaces import (
    WorkspacesConfig,
    WorkspacesStore,
    default_config_path,
    normalize_recent,
    read_workspaces,
    utc_now,
    workspace_id_for_root,
    write_workspaces,
)

__all__ = [
    "atomic_write_json",
    "backup_path_for",
    "WorkspacesConfig",
    "WorkspacesStore",
    "default_config_path",
    "normalize_recent",
    "read_workspaces",
    "utc_now",
    "workspace_id_for_root",
    "write_workspaces",
]
