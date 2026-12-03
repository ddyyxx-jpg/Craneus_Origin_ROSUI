"""Bootstrap alias for agent test discovery from the tests/ directory."""

from __future__ import annotations

try:
    from _bootstrap import install
except ImportError:  # pragma: no cover - directory-level discovery only
    from tests._bootstrap import install

install()
