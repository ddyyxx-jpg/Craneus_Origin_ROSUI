"""Static driver scanning fixtures (XML, Python, commented/disabled)."""

from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

try:
    from _bootstrap import install  # noqa: E402
except ImportError:  # pragma: no cover - root-level discovery only
    from tests._bootstrap import install  # type: ignore[no-redef]

install()

from rosui_agent.scanner import driver_scanner as ds  # noqa: E402
from rosui_agent.scanner.driver_scanner import scan_drivers  # noqa: E402


class DriverScannerTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = os.path.realpath(self.tmp.name)

    def test_scan_xml_and_python_launch_nodes(self) -> None:
        launch = Path(self.root) / "launch"
        launch.mkdir()
        (launch / "robot.launch.xml").write_text(
            """<launch>
  <node pkg="demo_pkg" exec="talker" name="talker_node"/>
  <!-- <node pkg="demo_pkg" exec="listener" name="listener_node"/> -->
  <node pkg="demo_pkg" exec="disabled" name="old_node" if="false"/>
</launch>
""",
            encoding="utf-8",
        )
        (launch / "nav.launch.py").write_text(
            """from launch_ros.actions import Node

def generate_launch_description():
    return [
        Node(package='nav_pkg', executable='nav_node', name='navigator'),
        # Node(package="nav_pkg", executable="old_nav", name="legacy_nav"),
    ]
""",
            encoding="utf-8",
        )
        result = scan_drivers(self.root)
        self.assertEqual(result["warnings"], [])
        drivers = {(item["name"], item["sourcePath"]): item for item in result["drivers"]}
        self.assertEqual(
            set(drivers),
            {
                ("talker_node", "launch/robot.launch.xml"),
                ("listener_node", "launch/robot.launch.xml"),
                ("old_node", "launch/robot.launch.xml"),
                ("navigator", "launch/nav.launch.py"),
                ("legacy_nav", "launch/nav.launch.py"),
            },
        )
        navigator = drivers[("navigator", "launch/nav.launch.py")]
        self.assertTrue(navigator["enabled"])
        self.assertEqual(navigator["packageName"], "nav_pkg")
        self.assertEqual(navigator["sourceLine"], 5)
        self.assertNotIn("reason", navigator)
        legacy = drivers[("legacy_nav", "launch/nav.launch.py")]
        self.assertFalse(legacy["enabled"])
        self.assertIn("注释", legacy["reason"])
        listener = drivers[("listener_node", "launch/robot.launch.xml")]
        self.assertFalse(listener["enabled"])
        self.assertIn("注释", listener["reason"])
        self.assertFalse(drivers[("old_node", "launch/robot.launch.xml")]["enabled"])

    def test_parse_failure_is_warning(self) -> None:
        launch = Path(self.root) / "launch"
        launch.mkdir()
        (launch / "broken.launch.xml").write_text(
            "<launch><node pkg='p' exec='e' name='n'>", encoding="utf-8"
        )
        result = scan_drivers(self.root)
        self.assertTrue(result["warnings"])
        self.assertIsInstance(result["drivers"], list)

    def test_multiple_nodes_in_same_launch(self) -> None:
        launch = Path(self.root) / "multi.launch.py"
        launch.write_text(
            "Node(package='p', executable='one', name='a')\n"
            "Node(package='p', executable='two', name='b')\n",
            encoding="utf-8",
        )
        drivers = scan_drivers(self.root)["drivers"]
        self.assertEqual([item["name"] for item in drivers], ["a", "b"])

    def test_oversized_launch_is_warned_and_skipped(self) -> None:
        launch = Path(self.root) / "huge.launch.py"
        launch.write_text(
            "# padding\n" * (1024 * 1024 // 10) + "Node(package='p', executable='e', name='n')\n",
            encoding="utf-8",
        )
        result = scan_drivers(self.root)
        self.assertEqual(result["drivers"], [])
        self.assertTrue(any("exceeds 1MB" in warning for warning in result["warnings"]))

    def test_xxe_entities_degrade_to_warning(self) -> None:
        launch = Path(self.root) / "xxe.launch.xml"
        launch.write_text(
            """<?xml version="1.0"?>
<!DOCTYPE launch [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>
<launch><node pkg="p" exec="e" name="&xxe;"/></launch>
""",
            encoding="utf-8",
        )
        result = scan_drivers(self.root)
        self.assertTrue(any("invalid XML" in warning for warning in result["warnings"]))
        self.assertEqual(result["drivers"], [])

    def test_unmatched_xml_node_uses_zero_source_line_with_warning(self) -> None:
        launch = Path(self.root) / "virtual.launch.xml"
        launch.write_text(
            "<launch>\n</launch>\n",
            encoding="utf-8",
        )
        with mock.patch.object(
            ds.ET, "fromstring", return_value=mock.Mock(iter=lambda tag: [mock.Mock(attrib={"pkg": "p", "exec": "e", "name": "n"})])
        ):
            result = scan_drivers(self.root)
        self.assertEqual(len(result["drivers"]), 1)
        self.assertEqual(result["drivers"][0]["sourceLine"], 0)
        self.assertTrue(any("sourceLine is 0" in warning for warning in result["warnings"]))


if __name__ == "__main__":
    unittest.main()
