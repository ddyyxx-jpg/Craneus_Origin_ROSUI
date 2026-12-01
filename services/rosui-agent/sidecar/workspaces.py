"""``~/.config/rosui/workspaces.json`` sidecar for recent workspaces."""

from __future__ import annotations

import fcntl
import hashlib
import os
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from ..project.paths import ensure_parent_directory
from .atomic import atomic_write_json, read_json

MAX_RECENT = 20


def canonical_path(path: os.PathLike[str] | str) -> str:
    """Realpath/absolute POSIX representation (local to WS-C)."""
    return os.path.realpath(os.path.abspath(os.fspath(path))).replace(os.sep, "/")


def utc_now(now: Optional[datetime] = None) -> str:
    """ISO 8601 UTC timestamp ending in ``Z``."""
    value = now or datetime.now(timezone.utc)
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def workspace_id_for_root(root: str) -> str:
    """Stable workspace id: first 16 hex chars of sha256(realpath(root))."""
    return hashlib.sha256(canonical_path(root).encode("utf-8")).hexdigest()[:16]


def default_config_path() -> str:
    """Canonical path of the default sidecar file."""
    return canonical_path(
        os.path.join(os.path.expanduser("~"), ".config", "rosui", "workspaces.json")
    )


def _is_iso_utc(value: Any) -> bool:
    if not isinstance(value, str) or not value.endswith("Z"):
        return False
    try:
        datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ")
        return True
    except ValueError:
        return False


def normalize_recent(value: Any) -> list[dict[str, str]]:
    """Normalise the ``recent`` array, dropping invalid entries."""
    if not isinstance(value, list):
        return []
    entries: list[dict[str, str]] = []
    for item in value:
        if not isinstance(item, dict):
            continue
        workspace_id = item.get("workspaceId")
        root = item.get("root")
        label = item.get("label")
        last = item.get("lastOpenedAt")
        if (
            not isinstance(workspace_id, str)
            or not workspace_id
            or not isinstance(root, str)
            or not root
            or not isinstance(label, str)
            or not label
            or not _is_iso_utc(last)
        ):
            continue
        try:
            canonical_root = canonical_path(root)
        except (TypeError, ValueError):
            continue
        if canonical_root != workspace_id_for_root(canonical_root):
            # Keep the entry even if an externally edited id disagrees; the
            # workspace id is recomputed on read to guarantee stability.
            canonical_id = workspace_id_for_root(canonical_root)
        else:
            canonical_id = workspace_id
        entries.append(
            {
                "workspaceId": canonical_id,
                "root": canonical_root,
                "label": label,
                "lastOpenedAt": last,
            }
        )
    entries.sort(key=lambda entry: entry["lastOpenedAt"], reverse=True)
    return entries[:MAX_RECENT]


@dataclass
class WorkspacesConfig:
    """Validated workspaces.json data plus any non-fatal read warning."""

    version: int = 1
    roots: list[str] = field(default_factory=list)
    active_root: Optional[str] = None
    recent: list[dict[str, str]] = field(default_factory=list)
    warning: Optional[str] = None

    def to_json(self) -> dict[str, Any]:
        return {
            "version": 1,
            "roots": list(self.roots),
            "activeRoot": self.active_root,
            "recent": [dict(entry) for entry in self.recent],
        }


def parse_workspaces(value: Any, warning: Optional[str] = None) -> WorkspacesConfig:
    """Parse a loosely validated sidecar document into a strict config."""
    if not isinstance(value, dict):
        return WorkspacesConfig(warning=warning or "invalid workspaces.json root")
    config = WorkspacesConfig(warning=warning)
    raw_roots = value.get("roots")
    if isinstance(raw_roots, list):
        for item in raw_roots:
            if isinstance(item, str) and item:
                try:
                    config.roots.append(canonical_path(item))
                except (TypeError, ValueError):
                    continue
    active = value.get("activeRoot")
    if isinstance(active, str) and active:
        try:
            config.active_root = canonical_path(active)
        except (TypeError, ValueError):
            pass
    config.recent = normalize_recent(value.get("recent"))
    return config


def read_workspaces(path: str) -> WorkspacesConfig:
    """Read sidecar; malformed files become empty config plus a warning."""
    raw, warning = read_json(path)
    return parse_workspaces(raw, warning)


def write_workspaces(
    path: str,
    config: WorkspacesConfig,
    *,
    backup_dir: Optional[str] = None,
) -> None:
    """Atomically write a workspaces.json configuration."""
    path_str = os.fspath(path)
    parent = ensure_parent_directory(path_str)
    atomic_write_json(path_str, config.to_json(), backup_dir=backup_dir, allowed_root=parent)


class WorkspacesStore:
    """Read/update recent workspace metadata in the JSON sidecar."""

    def __init__(self, path: Optional[str] = None) -> None:
        self.path = canonical_path(path) if path is not None else default_config_path()
        self._lock_path = f"{self.path}.lock"

    def read(self) -> WorkspacesConfig:
        with self._locked():
            return read_workspaces(self.path)

    def write(self, config: WorkspacesConfig) -> None:
        with self._locked():
            write_workspaces(self.path, config)

    def touch(
        self,
        root: str,
        *,
        label: Optional[str] = None,
        now: Optional[datetime] = None,
    ) -> WorkspacesConfig:
        """Record *root* as active and most-recently opened."""
        canonical_root = canonical_path(root)
        stamp = utc_now(now)
        workspace_id = workspace_id_for_root(canonical_root)
        with self._locked():
            config = read_workspaces(self.path)
            entry = {
                "workspaceId": workspace_id,
                "root": canonical_root,
                "label": label or os.path.basename(canonical_root) or canonical_root,
                "lastOpenedAt": stamp,
            }
            recent = [item for item in config.recent if item["root"] != canonical_root]
            recent.insert(0, entry)
            config.recent = normalize_recent(recent)
            config.active_root = canonical_root
            if canonical_root not in config.roots:
                config.roots.append(canonical_root)
            write_workspaces(self.path, config)
            return config

    class _Locked:
        def __init__(self, path: str) -> None:
            self.path = path
            self.handle: Optional[Any] = None

        def __enter__(self) -> None:
            ensure_parent_directory(self.path)
            handle = open(self.path, "a+", encoding="utf-8")
            try:
                fcntl.flock(handle.fileno(), fcntl.LOCK_EX)
            except Exception:
                handle.close()
                raise
            self.handle = handle

        def __exit__(self, exc_type: Any, exc: Any, traceback: Any) -> None:
            if self.handle is not None:
                try:
                    fcntl.flock(self.handle.fileno(), fcntl.LOCK_UN)
                finally:
                    self.handle.close()
                    self.handle = None

    def _locked(self) -> _Locked:
        return self._Locked(self._lock_path)

    def recent(self) -> list[dict[str, str]]:
        return self.read().recent
