"""M2 S1 tests: strict single-key YAML preview and atomic writeback."""

from __future__ import annotations

import math
import os
import re
import stat
import tempfile
import unittest
from pathlib import Path
from unittest import mock

try:
    from _bootstrap import install  # noqa: E402
except ImportError:  # pragma: no cover - root-level discovery only
    from tests._bootstrap import install  # type: ignore[no-redef]

install()

import yaml  # noqa: E402

from rosui_agent.param_index import index_yaml_file  # noqa: E402
from rosui_agent.param_write import (  # noqa: E402
    preview_yaml_key_rewrite,
    rewrite_yaml_key,
)
from rosui_agent.security import AgentError  # noqa: E402
from rosui_agent.sidecar.atomic import atomic_write_bytes  # noqa: E402


BASIC_YAML = (
    "controller_server:\n"
    "  ros__parameters:\n"
    "    follow_path: 0.65\n"
    "    enabled: true\n"
    "    names: ['a', 'b']\n"
)


class RewriteFixture:
    def __init__(self, root: str, text: str = BASIC_YAML) -> None:
        self.root = root
        self.path = os.path.join(root, "params.yaml")
        Path(self.path).write_text(text, encoding="utf-8")
        _, self.refs, _ = index_yaml_file(root, self.path)
        self.by_key = {ref.keyPath: ref for ref in self.refs}
        self.backup_dir = os.path.join(root, ".rosui", "backups")

    def ref(self, key_path: str):
        return self.by_key[key_path]


class YamlRewriteTest(unittest.TestCase):
    def test_preview_scalar_and_single_line_array(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            fixture = RewriteFixture(tmp)
            scalar = preview_yaml_key_rewrite(
                fixture.ref("controller_server.ros__parameters.follow_path"),
                0.65,
                0.75,
            )
            self.assertEqual(scalar.protocol, 2)
            self.assertEqual((scalar.line, scalar.column), (3, 5))
            self.assertTrue(scalar.wouldWrite)
            self.assertIn("-    follow_path: 0.65", scalar.unifiedDiff)
            self.assertIn("+    follow_path: 0.75", scalar.unifiedDiff)
            self.assertIn("follow_path: 0.75", scalar.after)

            array = preview_yaml_key_rewrite(
                fixture.ref("controller_server.ros__parameters.names"),
                ["a", "b"],
                ["x", "y z"],
            )
            self.assertIn("names: ['a', 'b']", array.before)
            self.assertIn('["x", "y z"]', array.after)
            self.assertIn("-    names: ['a', 'b']", array.unifiedDiff)
            self.assertEqual(Path(fixture.path).read_text(encoding="utf-8"), BASIC_YAML)
            self.assertFalse(os.path.exists(fixture.backup_dir))

    def test_rewrite_atomic_backup_and_bytes_written(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            fixture = RewriteFixture(tmp)
            ref = fixture.ref("controller_server.ros__parameters.enabled")
            result = rewrite_yaml_key(
                ref,
                True,
                False,
                targetRoot=tmp,
                backupDir=fixture.backup_dir,
            )
            self.assertEqual(result.protocol, 2)
            self.assertEqual(result.sourceId, ref.sourceId)
            self.assertEqual(result.rewrittenPath, os.path.realpath(fixture.path))
            self.assertTrue(result.wouldWrite)
            self.assertGreater(result.bytesWritten, 0)
            self.assertIsNotNone(result.backupPath)
            pattern = re.compile(
                r"params\.yaml\.bak-\d{8}T\d{6}Z-\d+-[0-9a-f]{32}$"
            )
            self.assertRegex(os.path.basename(result.backupPath or ""), pattern)
            self.assertEqual(
                Path(result.backupPath or "").read_bytes(), BASIC_YAML.encode("utf-8")
            )
            self.assertIn("enabled: false", Path(fixture.path).read_text(encoding="utf-8"))
            self.assertEqual(
                next(
                    ref.value
                    for ref in index_yaml_file(tmp, fixture.path)[1]
                    if ref.keyPath == "controller_server.ros__parameters.names"
                ),
                ["a", "b"],
            )

    def test_boolean_rewrite_keeps_yaml_single_document(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            fixture = RewriteFixture(tmp)
            ref = fixture.ref("controller_server.ros__parameters.enabled")
            original_lines = Path(fixture.path).read_text(encoding="utf-8").splitlines()
            result = rewrite_yaml_key(
                ref,
                True,
                False,
                targetRoot=tmp,
                backupDir=fixture.backup_dir,
            )
            self.assertTrue(result.wouldWrite)
            rewritten = Path(fixture.path).read_text(encoding="utf-8")
            self.assertEqual(
                rewritten.splitlines(),
                [
                    "    enabled: false" if line == "    enabled: true" else line
                    for line in original_lines
                ],
            )
            self.assertNotIn("...", rewritten.splitlines())
            documents = list(yaml.safe_load_all(rewritten))
            self.assertEqual(len(documents), 1)
            self.assertIs(documents[0]["controller_server"]["ros__parameters"]["enabled"], False)

    def test_crlf_file_keeps_line_endings_and_rejects_mixed(self) -> None:
        crlf_text = BASIC_YAML.replace("\n", "\r\n")
        with tempfile.TemporaryDirectory() as tmp:
            fixture = RewriteFixture(tmp, crlf_text)
            ref = fixture.ref("controller_server.ros__parameters.follow_path")
            preview = preview_yaml_key_rewrite(ref, 0.65, 0.75)
            self.assertNotIn("\n", preview.after.replace("\r\n", ""))
            self.assertIn("    follow_path: 0.75\r\n", preview.after)
            self.assertTrue(preview.unifiedDiff.endswith("\r\n"))

            result = rewrite_yaml_key(
                ref,
                0.65,
                0.75,
                targetRoot=tmp,
                backupDir=fixture.backup_dir,
            )
            written = Path(fixture.path).read_bytes()
            self.assertEqual(written, preview.after.encode("utf-8"))
            self.assertNotIn(b"\n", written.replace(b"\r\n", b""))
            self.assertTrue(result.wouldWrite)
            self.assertEqual(len(list(yaml.safe_load_all(written.decode("utf-8")))), 1)

        mixed_text = crlf_text.replace("    enabled: true\r\n", "    enabled: true\n")
        legacy_mac_text = BASIC_YAML.replace("\n", "\r")
        for name, text in (("mixed", mixed_text), ("bare_cr", legacy_mac_text)):
            with tempfile.TemporaryDirectory() as tmp, self.subTest(name=name):
                fixture = RewriteFixture(tmp, text)
                ref = fixture.ref("controller_server.ros__parameters.follow_path")
                with self.assertRaises(AgentError) as ctx:
                    preview_yaml_key_rewrite(ref, 0.65, 0.75)
                self.assertEqual(ctx.exception.code, "BAD_REQUEST")
                self.assertEqual(
                    Path(fixture.path).read_bytes(), text.encode("utf-8")
                )

    def test_atomic_write_preserves_existing_mode(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            target = os.path.join(tmp, "params.yaml")
            backup_dir = os.path.join(tmp, "backups")
            os.makedirs(backup_dir, exist_ok=True)
            Path(target).write_bytes(BASIC_YAML.encode("utf-8"))
            os.chmod(target, 0o640)
            atomic_write_bytes(
                target, BASIC_YAML.replace("0.65", "0.75").encode("utf-8"),
                backup_dir=backup_dir,
                allowed_root=tmp,
            )
            self.assertEqual(stat.S_IMODE(os.stat(target).st_mode), 0o640)

    def test_unknown_yaml_tag_is_bad_request_without_write(self) -> None:
        tagged_text = "node:\n  gain: !foo bar\n"
        with tempfile.TemporaryDirectory() as tmp:
            fixture = RewriteFixture(tmp, tagged_text)
            ref = fixture.ref("node.gain")
            with self.assertRaises(AgentError) as ctx:
                rewrite_yaml_key(
                    ref,
                    "bar",
                    "baz",
                    targetRoot=tmp,
                    backupDir=fixture.backup_dir,
                )
            self.assertEqual(ctx.exception.code, "BAD_REQUEST")
            self.assertEqual(
                Path(fixture.path).read_bytes(), tagged_text.encode("utf-8")
            )

    def test_new_value_type_must_match_current_scalar(self) -> None:
        text = (
            "node:\n"
            "  gain: 1\n"
            "  ratio: 1.5\n"
            "  enabled: true\n"
            "  name: 'abc'\n"
            "  values: ['a', 'b']\n"
        )
        with tempfile.TemporaryDirectory() as tmp:
            fixture = RewriteFixture(tmp, text)
            cases = (
                ("node.gain", 1.5),
                ("node.ratio", "2"),
                ("node.enabled", 1),
                ("node.name", 1),
                ("node.values", "x"),
            )
            for key_path, new_value in cases:
                with self.subTest(key_path=key_path), self.assertRaises(AgentError) as ctx:
                    preview_yaml_key_rewrite(
                        fixture.ref(key_path), fixture.ref(key_path).value, new_value
                    )
                self.assertEqual(ctx.exception.code, "BAD_REQUEST")
            preview = preview_yaml_key_rewrite(fixture.ref("node.ratio"), 1.5, 2)
            self.assertIn("ratio: 2", preview.after)
            self.assertEqual(
                Path(fixture.path).read_bytes(), text.encode("utf-8")
            )

    def test_non_finite_float_new_value_is_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            fixture = RewriteFixture(tmp)
            ref = fixture.ref("controller_server.ros__parameters.follow_path")
            for value in (math.inf, -math.inf, math.nan):
                with self.subTest(value=value), self.assertRaises(AgentError) as ctx:
                    preview_yaml_key_rewrite(ref, 0.65, value)
                self.assertEqual(ctx.exception.code, "BAD_REQUEST")
            self.assertEqual(Path(fixture.path).read_text(encoding="utf-8"), BASIC_YAML)

    def test_literal_dotdot_path_component_is_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            fixture = RewriteFixture(tmp)
            ref = fixture.ref("controller_server.ros__parameters.follow_path")
            traversal_path = os.path.join(tmp, "nested", "..", "params.yaml")
            os.makedirs(os.path.dirname(traversal_path), exist_ok=True)
            traversal_ref = type(ref)(
                **{**ref.__dict__, "filePath": traversal_path}
            )
            with self.assertRaises(AgentError) as ctx:
                rewrite_yaml_key(
                    traversal_ref,
                    0.65,
                    0.75,
                    targetRoot=tmp,
                    backupDir=fixture.backup_dir,
                )
            self.assertEqual(ctx.exception.code, "PATH_ESCAPE")

            normal = rewrite_yaml_key(
                ref,
                0.65,
                0.75,
                targetRoot=tmp,
                backupDir=fixture.backup_dir,
            )
            self.assertTrue(normal.wouldWrite)

    def test_expected_value_strict_type_and_value(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            fixture = RewriteFixture(tmp)
            cases = (
                ("controller_server.ros__parameters.follow_path", "0.65"),
                ("controller_server.ros__parameters.follow_path", 0.75),
                ("controller_server.ros__parameters.enabled", 1),
                ("controller_server.ros__parameters.names", ("a", "b")),
                ("controller_server.ros__parameters.names", ["b", "a"]),
            )
            for key_path, expected in cases:
                with self.subTest(key_path=key_path, expected=expected):
                    with self.assertRaises(AgentError) as ctx:
                        preview_yaml_key_rewrite(fixture.ref(key_path), expected, expected)
                    self.assertEqual(ctx.exception.code, "BAD_REQUEST")

    def test_reject_alias_merge_multiline_nested_and_block_sequence(self) -> None:
        cases = {
            "alias": "base: &gain 1\nnode:\n  gain: *gain\n",
            "merge": (
                "defaults: &defaults\n  gain: 1\n"
                "node:\n  <<: *defaults\n"
            ),
            "multiline": "node:\n  note: |\n    first\n    second\n",
            "nested": "node:\n  controller: { gain: 1 }\n",
            "block_array": "node:\n  gains:\n    - 1\n    - 2\n",
        }
        for name, text in cases.items():
            with tempfile.TemporaryDirectory() as tmp, self.subTest(name=name):
                fixture = RewriteFixture(tmp, text)
                ref = fixture.refs[-1]
                with self.assertRaises(AgentError) as ctx:
                    preview_yaml_key_rewrite(ref, ref.value, 2)
                self.assertEqual(ctx.exception.code, "BAD_REQUEST")
                self.assertEqual(
                    Path(fixture.path).read_text(encoding="utf-8"), text
                )

    def test_symlink_and_path_escape_are_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            fixture = RewriteFixture(tmp)
            ref = fixture.ref("controller_server.ros__parameters.follow_path")
            link = os.path.join(tmp, "linked.yaml")
            os.symlink(fixture.path, link)
            linked_ref = type(ref)(
                **{**ref.__dict__, "filePath": link, "relativePath": "linked.yaml"}
            )
            with self.assertRaises(AgentError) as ctx:
                rewrite_yaml_key(
                    linked_ref,
                    0.65,
                    0.75,
                    targetRoot=tmp,
                    backupDir=fixture.backup_dir,
                )
            self.assertEqual(ctx.exception.code, "PATH_ESCAPE")

            outside = os.path.join(tempfile.gettempdir(), "rosui-outside.yaml")
            outside_ref = type(ref)(**{**ref.__dict__, "filePath": outside})
            with self.assertRaises(AgentError) as ctx:
                rewrite_yaml_key(
                    outside_ref,
                    0.65,
                    0.75,
                    targetRoot=tmp,
                    backupDir=fixture.backup_dir,
                )
            self.assertIn(ctx.exception.code, {"ROOT_NOT_ALLOWED", "PATH_ESCAPE"})
            self.assertEqual(Path(fixture.path).read_text(encoding="utf-8"), BASIC_YAML)

    def test_atomic_write_failure_preserves_original_bytes(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            fixture = RewriteFixture(tmp)
            ref = fixture.ref("controller_server.ros__parameters.follow_path")
            original = Path(fixture.path).read_bytes()
            os.chmod(fixture.path, 0o640)
            with mock.patch(
                "rosui_agent.param_write.yaml_rewrite.atomic_write_bytes",
                side_effect=OSError("simulated failure"),
            ):
                with self.assertRaises(OSError):
                    rewrite_yaml_key(
                        ref,
                        0.65,
                        0.75,
                        targetRoot=tmp,
                        backupDir=fixture.backup_dir,
                    )
            self.assertEqual(Path(fixture.path).read_bytes(), original)
            self.assertEqual(stat.S_IMODE(os.stat(fixture.path).st_mode), 0o640)

    def test_key_path_and_position_consistency(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            fixture = RewriteFixture(tmp)
            ref = fixture.ref("controller_server.ros__parameters.follow_path")
            wrong_position = type(ref)(**{**ref.__dict__, "line": 4, "column": 5})
            with self.assertRaises(AgentError) as ctx:
                preview_yaml_key_rewrite(wrong_position, 0.65, 0.75)
            self.assertIn(ctx.exception.code, {"NOT_FOUND", "BAD_REQUEST"})

            wrong_path = type(ref)(
                **{**ref.__dict__, "keyPath": "controller_server.ros__parameters.enabled"}
            )
            with self.assertRaises(AgentError) as ctx:
                preview_yaml_key_rewrite(wrong_path, 0.65, 0.75)
            self.assertEqual(ctx.exception.code, "BAD_REQUEST")


if __name__ == "__main__":
    unittest.main()
