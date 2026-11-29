"""Read-only workspace scanner (stdlib, no user-file writes)."""

from .workspace import scan_workspace

__all__ = ["scan_workspace"]
