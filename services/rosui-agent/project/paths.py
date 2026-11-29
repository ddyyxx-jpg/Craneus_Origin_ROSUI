"""Internal limited path helpers (WS-C only).

WS-A owns ``services/rosui-agent/security.py``; importing it would couple this
module to a file owned by another worker.  These helpers implement the same
contract subset needed by project/sidecar code: canonicalise with ``realpath``,
require containment inside an allowed root, and reject symlink/escaping paths.
"""

from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Iterable, Optional

PROJECT_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$")


class ProjectPathError(ValueError):
    """Raised when a path is malformed or escapes its allowed root."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def canonical_path(path: os.PathLike[str] | str) -> str:
    """Return the realpath/absolute POSIX representation of *path*."""
    return os.path.realpath(os.path.abspath(os.fspath(path))).replace(os.sep, "/")


def contains(allowed_root: str, candidate: str) -> bool:
    """True when *candidate* is inside *allowed_root* (root itself included)."""
    root = canonical_path(allowed_root)
    target = canonical_path(candidate)
    return target == root or target.startswith(root.rstrip("/") + "/")


def ensure_allowed_path(
    path: os.PathLike[str] | str,
    allowed_roots: Iterable[os.PathLike[str] | str],
) -> str:
    """Require *path* to canonicalise inside one of *allowed_roots*."""
    raw = os.fspath(path)
    if ".." in Path(raw).parts:
        raise ProjectPathError("PATH_ESCAPE", "path components may not include '..'")
    target = canonical_path(raw)
    roots = [canonical_path(root) for root in allowed_roots]
    if not any(contains(root, target) for root in roots):
        raise ProjectPathError("ROOT_NOT_ALLOWED", "path is outside allowed roots")
    return target


def ensure_rooted_path(
    path: os.PathLike[str] | str,
    root: os.PathLike[str] | str,
) -> str:
    """Require *path* to canonicalise inside *root*, rejecting ``..`` input."""
    raw = os.fspath(path)
    if ".." in Path(raw).parts:
        raise ProjectPathError("PATH_ESCAPE", "path components may not include '..'")
    target = canonical_path(raw)
    if not contains(root, target):
        raise ProjectPathError("PATH_ESCAPE", "path escapes its containing directory")
    return target


def ensure_parent_directory(
    path: os.PathLike[str] | str,
    root: Optional[os.PathLike[str] | str] = None,
) -> str:
    """Validate the parent of a target path and ensure it is a real directory."""
    raw = os.fspath(path)
    if ".." in Path(raw).parts:
        raise ProjectPathError("PATH_ESCAPE", "path components may not include '..'")
    parent = canonical_path(os.path.dirname(os.path.abspath(raw)) or ".")
    if not os.path.isdir(parent):
        raise ProjectPathError("BAD_REQUEST", "parent directory does not exist")
    if root is not None and not contains(root, parent):
        raise ProjectPathError("PATH_ESCAPE", "path escapes its containing directory")
    return parent
