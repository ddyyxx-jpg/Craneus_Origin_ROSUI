"""Strict JSON IO helpers: atomic writes, backups and symlink protection."""

from __future__ import annotations

import json
import os
import stat
import tempfile
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Optional

from ..project.paths import (
    ProjectPathError,
    canonical_path,
    ensure_parent_directory,
    ensure_rooted_path,
)


def utc_compact(now: Optional[datetime] = None) -> str:
    """UTC timestamp used in backup names, e.g. 20261129T054500Z."""
    value = now or datetime.now(timezone.utc)
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def backup_path_for(
    target: str,
    backup_dir: str,
    now: Optional[datetime] = None,
    taken: Optional[set[str]] = None,
) -> str:
    """Return a collision-resistant backup path with a unique suffix."""
    base = os.path.basename(target)
    stamp = utc_compact(now)
    taken = taken if taken is not None else set()
    while True:
        unique = f"{os.getpid()}-{uuid.uuid4().hex}"
        name = f"{base}.bak-{stamp}-{unique}"
        if name not in taken and not os.path.lexists(os.path.join(backup_dir, name)):
            taken.add(name)
            return os.path.join(backup_dir, name)


def _fsync_dir(directory: str) -> None:
    flags = os.O_RDONLY | getattr(os, "O_DIRECTORY", 0)
    try:
        fd = os.open(directory, flags)
    except OSError:
        return
    try:
        os.fsync(fd)
    except OSError:
        pass
    finally:
        os.close(fd)


def atomic_write_bytes(
    target: str,
    payload: bytes,
    *,
    backup_dir: Optional[str] = None,
    allowed_root: Optional[str] = None,
    now: Optional[datetime] = None,
    json_guard: Optional[Callable[[bytes], Any]] = None,
) -> Optional[str]:
    """Atomically write *payload* to *target*, backing up an existing file.

    A temporary file is created in the target's directory, flushed and fsynced,
    then ``os.replace``d into place.  On any failure the original is untouched
    and the temporary file is removed.  Returns the backup path when a backup
    was made, otherwise ``None``.
    """
    target_path = os.fspath(target)
    if ".." in Path(target_path).parts:
        raise ProjectPathError("PATH_ESCAPE", "path components may not include '..'")
    parent = ensure_parent_directory(target_path)
    canonical_target = canonical_path(target_path)

    # Reject writing through a symlink or to a non-regular existing file.
    if os.path.islink(target_path):
        raise ProjectPathError("PATH_ESCAPE", "refusing to write through a symlink")
    if os.path.exists(target_path) and not os.path.isfile(target_path):
        raise ProjectPathError("BAD_REQUEST", "target is not a regular file")

    if allowed_root is not None:
        root = canonical_path(allowed_root)
        if not (
            canonical_target == root
            or canonical_target.startswith(root.rstrip("/") + "/")
        ):
            raise ProjectPathError("PATH_ESCAPE", "target escapes its allowed root")
        parent = ensure_parent_directory(target_path, root=root)

    if json_guard is not None:
        json_guard(payload)

    backup: Optional[str] = None
    if backup_dir is not None:
        backup_root = canonical_path(backup_dir)
        if not os.path.isdir(backup_root):
            raise ProjectPathError("BAD_REQUEST", "backup directory does not exist")
        if os.path.exists(target_path):
            backup = backup_path_for(canonical_target, backup_root, now=now)

    fd, tmp_path = tempfile.mkstemp(prefix=".rosui-tmp-", dir=parent)
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(payload)
            handle.flush()
            os.fsync(handle.fileno())
        try:
            existing_mode = stat.S_IMODE(os.stat(target_path).st_mode)
        except FileNotFoundError:
            existing_mode = 0o600
        os.chmod(tmp_path, existing_mode)
        if backup is not None:
            os.replace(target_path, backup)
            _fsync_dir(parent)
        os.replace(tmp_path, target_path)
        _fsync_dir(parent)
        tmp_path = ""
        return backup
    except Exception:
        if backup is not None and not os.path.exists(target_path):
            try:
                os.replace(backup, target_path)
            except OSError:
                pass
        raise
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.unlink(tmp_path)
            except OSError:
                pass


def read_json(path: str) -> tuple[Any, Optional[str]]:
    """Read strict JSON.  Returns ``(value, None)`` or ``(empty dict, warning)``."""
    try:
        resolved = ensure_rooted_path(path, os.path.dirname(os.path.abspath(path)) or ".")
    except ProjectPathError as exc:
        return {}, str(exc)
    if not os.path.exists(resolved) or os.path.islink(resolved):
        return {}, None
    try:
        with open(resolved, "r", encoding="utf-8") as handle:
            return json.load(handle), None
    except (OSError, ValueError) as exc:
        return {}, f"invalid JSON in {resolved}: {exc}"


def atomic_write_json(
    target: str,
    value: Any,
    *,
    backup_dir: Optional[str] = None,
    allowed_root: Optional[str] = None,
    now: Optional[datetime] = None,
) -> Optional[str]:
    """Serialise *value* as strict UTF-8 JSON and write it atomically."""
    payload = (json.dumps(value, ensure_ascii=False, allow_nan=False) + "\n").encode(
        "utf-8"
    )

    def guard(data: bytes) -> None:
        json.loads(data.decode("utf-8"), parse_constant=_reject_constant)

    return atomic_write_bytes(
        target,
        payload,
        backup_dir=backup_dir,
        allowed_root=allowed_root,
        now=now,
        json_guard=guard,
    )


def _reject_constant(value: str) -> None:
    raise ValueError(f"non-standard JSON constant: {value}")
