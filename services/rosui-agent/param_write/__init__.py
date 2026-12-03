"""M2 single-key YAML writeback helpers (protocol 2)."""

from __future__ import annotations

from .yaml_rewrite import (
    RewritePreview,
    RewriteResult,
    preview_yaml_key_rewrite,
    rewrite_yaml_key,
)

__all__ = [
    "RewritePreview",
    "RewriteResult",
    "preview_yaml_key_rewrite",
    "rewrite_yaml_key",
]
