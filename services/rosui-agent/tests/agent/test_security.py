"""Security tests: allowlist, canonicalisation, token and envelope."""

from __future__ import annotations

import os
import tempfile
import unittest

try:
    from _bootstrap import install  # noqa: E402
except ImportError:  # pragma: no cover - root-level discovery only
    from tests._bootstrap import install  # type: ignore[no-redef]

install()

from rosui_agent.security import (  # noqa: E402
    AgentError,
    canonical_path,
    check_token,
    ensure_allowed_root,
    ensure_root_child,
    relative_to,
    workspace_id_for_root,
)


class FakeHeaders:
    def __init__(self, values: dict[str, str | list[str]]) -> None:
        self.values = values

    def get(self, key: str) -> str | list[str] | None:
        return self.values.get(key)


class MultiHeaders(FakeHeaders):
    """Header object exposing every value via ``get_all``."""

    def get_all(self, key: str) -> list[str]:
        value = self.values.get(key)
        if value is None:
            return []
        return value if isinstance(value, list) else [value]


class SecurityTest(unittest.TestCase):
    def test_allowed_root_realpath_and_symlink_escape(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            outer = tempfile.mkdtemp(prefix="rosui-agent-outside-")
            try:
                root = os.path.realpath(tmp)
                link = os.path.join(root, "escape")
                os.symlink(outer, link)
                self.assertEqual(ensure_allowed_root(root, [root]), root)
                self.assertEqual(canonical_path(link), outer)
                with self.assertRaises(AgentError) as ctx:
                    ensure_allowed_root(os.path.join(link, "file"), [root])
                self.assertEqual(ctx.exception.code, "ROOT_NOT_ALLOWED")
            finally:
                os.rmdir(outer)

    def test_root_slash_allows_subpaths_but_not_outside_roots(self) -> None:
        self.assertEqual(ensure_allowed_root("/etc", ["/"]), "/etc")
        self.assertEqual(relative_to("/", "/etc/passwd"), "etc/passwd")
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(AgentError) as ctx:
                ensure_allowed_root("/etc", [tmp])
            self.assertEqual(ctx.exception.code, "ROOT_NOT_ALLOWED")

    def test_dotdot_is_path_escape(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = os.path.realpath(tmp)
            with self.assertRaises(AgentError) as ctx:
                ensure_root_child(os.path.join(root, "..", "outside"), root)
            self.assertEqual(ctx.exception.code, "PATH_ESCAPE")

    def test_relative_to_rejects_escape(self) -> None:
        with self.assertRaises(AgentError) as ctx:
            relative_to("/tmp/a", "/tmp/b/file")
        self.assertEqual(ctx.exception.code, "PATH_ESCAPE")

    def test_workspace_id_stable(self) -> None:
        self.assertEqual(workspace_id_for_root("/tmp/x"), workspace_id_for_root("/tmp/x"))
        self.assertEqual(len(workspace_id_for_root("/tmp/x")), 16)

    def test_token_required_and_compared(self) -> None:
        check_token(FakeHeaders({"X-Rosui-Token": "s3cret"}), "s3cret")
        with self.assertRaises(AgentError) as ctx:
            check_token(FakeHeaders({}), "s3cret")
        self.assertEqual(ctx.exception.code, "UNAUTHORIZED")
        with self.assertRaises(AgentError):
            check_token(FakeHeaders({"X-Rosui-Token": "wrong"}), "s3cret")

    def test_duplicate_token_headers_are_rejected(self) -> None:
        for headers in (
            MultiHeaders({"X-Rosui-Token": ["s3cret", "bad"]}),
            MultiHeaders({"X-Rosui-Token": ["bad", "s3cret"]}),
            MultiHeaders({"X-Rosui-Token": ["s3cret", "s3cret"]}),
            FakeHeaders({"X-Rosui-Token": ["s3cret", "bad"]}),
        ):
            with self.subTest(headers=headers.values):
                with self.assertRaises(AgentError) as ctx:
                    check_token(headers, "s3cret")
                self.assertEqual(ctx.exception.code, "UNAUTHORIZED")
        check_token(MultiHeaders({"X-Rosui-Token": ["s3cret"]}), "s3cret")

    def test_duplicate_token_headers_over_real_http_message(self) -> None:
        from http.client import HTTPMessage  # noqa: PLC0415

        for values in (["s3cret", "bad"], ["bad", "s3cret"]):
            with self.subTest(values=values):
                headers = HTTPMessage()
                for value in values:
                    headers.add_header("X-Rosui-Token", value)
                with self.assertRaises(AgentError) as ctx:
                    check_token(headers, "s3cret")
                self.assertEqual(ctx.exception.code, "UNAUTHORIZED")

    def test_token_missing_configuration_fails_closed(self) -> None:
        """An unset/empty/blank expected token must never allow requests."""
        for expected in (None, "", "   ", 0, True, [], object()):
            with self.subTest(expected=expected):
                for headers in (
                    FakeHeaders({}),
                    FakeHeaders({"X-Rosui-Token": ""}),
                    FakeHeaders({"X-Rosui-Token": "anything"}),
                ):
                    with self.assertRaises(AgentError) as ctx:
                        check_token(headers, expected)
                    self.assertEqual(ctx.exception.code, "UNAUTHORIZED")

    def test_token_missing_configuration_returns_401_on_dispatch(self) -> None:
        """Every /api/* route, health included, is 401 without a token."""
        from rosui_agent.server import RosuiAgent  # noqa: PLC0415

        with tempfile.TemporaryDirectory() as tmp:
            for token in (None, ""):
                with self.subTest(token=token):
                    with self.assertRaises(AgentError) as ctx:
                        RosuiAgent([tmp], token)
                    self.assertEqual(ctx.exception.code, "UNAUTHORIZED")

    def test_error_envelope_fields(self) -> None:
        envelope = AgentError("PATH_ESCAPE", "bad", {"x": 1}).to_envelope()
        self.assertEqual(set(envelope), {"ok", "error"})
        self.assertEqual(envelope["error"]["code"], "PATH_ESCAPE")
        self.assertEqual(envelope["error"]["detail"], {"x": 1})


if __name__ == "__main__":
    unittest.main()
