"""Scanner and YAML param-index tests with tempfile fixtures only."""

from __future__ import annotations

import json
import os
import tempfile
import unittest
from pathlib import Path

try:
    from _bootstrap import install  # noqa: E402
except ImportError:  # pragma: no cover - root-level discovery only
    from tests._bootstrap import install  # type: ignore[no-redef]

install()

from rosui_agent.param_index import index_yaml_file  # noqa: E402
from rosui_agent.security import AgentError  # noqa: E402
from rosui_agent.scanner import scan_workspace  # noqa: E402


class FixtureWorkspace:
    def __init__(self, root: str) -> None:
        self.root = root
        package = Path(root) / "src" / "demo_pkg"
        (package / "launch").mkdir(parents=True)
        (package / "config").mkdir(parents=True)
        (package / "package.xml").write_text(
            '<?xml version="1.0"?>\n<package format="3">'
            "<name>demo_pkg</name><version>2.1.0</version>"
            "<buildtool_depend>ament_cmake</buildtool_depend>"
            "</package>\n",
            encoding="utf-8",
        )
        (package / "launch" / "demo.launch.py").write_text(
            "from launch import LaunchDescription\n\n"
            "def generate_launch_description():\n    return LaunchDescription()\n",
            encoding="utf-8",
        )
        (package / "launch" / "disabled.launch.py").write_text(
            "# all commented\n# Node(...)\n", encoding="utf-8"
        )
        (package / "config" / "params.yaml").write_text(
            "controller_server:\n"
            "  ros__parameters:\n"
            "    follow_path: 0.65\n"
            "    enabled: true\n"
            "    names: ['a', 'b']\n",
            encoding="utf-8",
        )
        (package / "COLCON_IGNORE").write_text("", encoding="utf-8")


class ScannerTest(unittest.TestCase):
    def test_workspace_snapshot_dto_and_ids(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            FixtureWorkspace(tmp)
            snapshot, indexed = scan_workspace(tmp)
            self.assertEqual(snapshot["root"], os.path.realpath(tmp))
            self.assertEqual(len(snapshot["workspaceId"]), 16)
            self.assertEqual(len(snapshot["packages"]), 1)
            package = snapshot["packages"][0]
            self.assertEqual(package["name"], "demo_pkg")
            self.assertEqual(package["buildType"], "ament_cmake")
            self.assertEqual(package["version"], "2.1.0")
            self.assertTrue(package["ignored"])
            self.assertEqual(len(package["launchFiles"]), 2)
            self.assertEqual(len(package["parameterFiles"]), 1)
            self.assertEqual(indexed, 4)
            self.assertEqual(
                {item["relativePath"] for item in snapshot["launchFiles"]},
                {item["relativePath"] for item in package["launchFiles"]},
            )
            self.assertEqual(
                {item["id"] for item in snapshot["parameterFiles"]},
                {item["id"] for item in package["parameterFiles"]},
            )
            self.assertTrue(any(item["enabled"] is False for item in snapshot["launchFiles"]))
            json.dumps(snapshot, allow_nan=False)

    def test_yaml_key_line_column_and_types(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            FixtureWorkspace(tmp)
            path = os.path.join(tmp, "src", "demo_pkg", "config", "params.yaml")
            info, refs, diagnostics = index_yaml_file(tmp, path, package_name="demo_pkg")
            self.assertEqual(info.parseStatus, "ok")
            self.assertEqual(info.paramCount, len(refs))
            self.assertEqual(diagnostics, [])
            by_key = {ref.keyPath: ref for ref in refs}
            follow = by_key["controller_server.ros__parameters.follow_path"]
            self.assertEqual((follow.line, follow.column), (3, 5))
            self.assertEqual(follow.valueType, "double")
            self.assertEqual(follow.value, 0.65)
            enabled = by_key["controller_server.ros__parameters.enabled"]
            self.assertEqual(enabled.valueType, "boolean")
            self.assertEqual(enabled.value, True)
            names = by_key["controller_server.ros__parameters.names"]
            self.assertEqual(names.valueType, "string_array")
            self.assertEqual(names.value, ["a", "b"])
            self.assertTrue(all(ref.line >= 1 and ref.column >= 1 for ref in refs))
            self.assertTrue(all(ref.filePath.startswith(os.path.realpath(tmp)) for ref in refs))

    def test_yaml_alias_bomb_is_bounded_and_reported(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            package = Path(tmp) / "src" / "bomb_pkg"
            (package / "config").mkdir(parents=True)
            path = package / "config" / "bomb.yaml"
            # 275-byte alias bomb: ten nested aliases per level expand to
            # 111111 nodes, far beyond the 100000-node budget.
            payload = "a: &a " + ("9" * 78) + "\n"
            previous = "a"
            for name in "bcdef":
                payload += f"{name}: &{name} [" + (f"*{previous}," * 9) + f"*{previous}]\n"
                previous = name
            path.write_text(payload, encoding="utf-8")
            self.assertEqual(len(payload.encode("utf-8")), 275)

            with self.assertRaises(AgentError) as ctx:
                index_yaml_file(tmp, str(path), package_name="bomb_pkg")
            self.assertEqual(ctx.exception.code, "BAD_REQUEST")
            self.assertIn("alias", ctx.exception.message.lower())

            information, refs, diagnostics = index_yaml_file(
                tmp, str(path), package_name="bomb_pkg", parse_yaml=False
            )
            self.assertEqual(information.parseStatus, "ok")
            self.assertGreaterEqual(len(refs), 1)
            self.assertEqual(diagnostics, [])

            snapshot, indexed = scan_workspace(tmp)
            self.assertGreaterEqual(indexed, 1)
            notes = [item for item in snapshot["diagnostics"] if item["rule"] == "yaml.parse"]
            self.assertTrue(notes)
            self.assertIn("alias", notes[0]["message"].lower())
            self.assertNotIn(tmp, notes[0]["message"])
            info = next(
                item for item in snapshot["parameterFiles"]
                if item["relativePath"] == "src/bomb_pkg/config/bomb.yaml"
            )
            self.assertEqual(info["parseStatus"], "partial")
            self.assertGreaterEqual(info["paramCount"], 1)
            key_paths = {item["keyPath"] for item in snapshot["paramSources"]}
            self.assertIn("a", key_paths)

    def test_oversized_yaml_scanner_falls_back_to_partial_index(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            package = Path(tmp) / "src" / "large_pkg"
            (package / "config").mkdir(parents=True)
            path = package / "config" / "large.yaml"
            path.write_text("node:\n  gain: 1\n" + ("# padding\n" * 20_001), encoding="utf-8")

            snapshot, _ = scan_workspace(tmp)
            info = next(
                item for item in snapshot["parameterFiles"]
                if item["relativePath"] == "src/large_pkg/config/large.yaml"
            )
            self.assertEqual(info["parseStatus"], "partial")
            self.assertEqual(info["paramCount"], 2)
            notes = [item for item in snapshot["diagnostics"] if item["rule"] == "yaml.parse"]
            self.assertTrue(notes)
            self.assertIn("exceeds", notes[0]["message"])
            self.assertNotIn(tmp, notes[0]["message"])
            key_paths = {item["keyPath"] for item in snapshot["paramSources"]}
            self.assertIn("node.gain", key_paths)

    def test_source_id_stable_across_rescan(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            FixtureWorkspace(tmp)
            first, _ = scan_workspace(tmp)
            second, _ = scan_workspace(tmp)
            self.assertEqual(
                [item["sourceId"] for item in first["paramSources"]],
                [item["sourceId"] for item in second["paramSources"]],
            )


if __name__ == "__main__":
    unittest.main()
