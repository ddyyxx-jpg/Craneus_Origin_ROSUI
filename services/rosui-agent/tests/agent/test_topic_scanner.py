"""Pure topic parsing and CLI degradation fixtures (no ROS installation)."""

from __future__ import annotations

import os
import subprocess
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

try:
    from _bootstrap import install  # noqa: E402
except ImportError:  # pragma: no cover - root-level discovery only
    from tests._bootstrap import install  # type: ignore[no-redef]

install()

from rosui_agent.scanner import topic_scanner  # noqa: E402


LIST_TEXT = """/serial/gimbal_status [serial_msgs/msg/GimbalStatus]
/cmd_vel_chassis [geometry_msgs/msg/Twist]
TopoPlanner/connector_debug_markers [visualization_msgs/msg/MarkerArray]
"""

INFO_TEXT = """Type: geometry_msgs/msg/Twist
Publisher count: 1
Subscriber count: 1
Publisher(s):
  Node name: nav_executor
  Namespace: /
  GID: 11
  QoS:
    Reliability: BestEffort
    Durability: Volatile
    History: KeepLast
    Depth: 10
Subscriber(s):
  Node name: chassis_driver
  Namespace: /
  GID: 22
  QoS:
    Reliability: Reliable
    Durability: Volatile
    History: KeepLast
    Depth: 10
"""


class TopicScannerTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = os.path.realpath(self.tmp.name)

    def test_parse_topic_list(self) -> None:
        parsed = topic_scanner.parse_topic_list(LIST_TEXT)
        self.assertEqual(len(parsed["topics"]), 3)
        self.assertEqual(parsed["topics"]["/cmd_vel_chassis"], "geometry_msgs/msg/Twist")

    def test_parse_topic_info_and_qos_warning(self) -> None:
        info = topic_scanner.parse_topic_info_text(INFO_TEXT)
        self.assertEqual(info["publishers"], 1)
        self.assertEqual(info["subscribers"], 1)
        self.assertEqual(info["endpoints"]["publishers"][0]["node"], "nav_executor")
        pub_qos = info["publisherQos"] or info["publishersQos"]
        sub_qos = info["subscriberQos"] or info["subscribersQos"]
        self.assertEqual(pub_qos[0].reliability, "best_effort")
        self.assertEqual(sub_qos[0].reliability, "reliable")
        self.assertEqual(pub_qos[0].durability, "volatile")
        self.assertEqual(pub_qos[0].history, "keep_last")
        self.assertEqual(pub_qos[0].depth, 10)
        self.assertEqual(sub_qos[0].depth, 10)
        compatible, warnings = topic_scanner.qos_compatibility(pub_qos[0], sub_qos[0])
        self.assertFalse(compatible)
        self.assertTrue(any("reliability" in warning for warning in warnings))
        self.assertFalse(any("history" in warning or "depth" in warning for warning in warnings))

    def test_qos_compatibility_checks_history_and_depth(self) -> None:
        base = topic_scanner.QoS("reliable", "volatile", "keep_last", 10)
        history = topic_scanner.QoS("reliable", "volatile", "keep_all", 10)
        depth = topic_scanner.QoS("reliable", "volatile", "keep_last", 20)
        self.assertFalse(topic_scanner.qos_compatibility(base, history)[0])
        self.assertTrue(any("history" in w for w in topic_scanner.qos_compatibility(base, history)[1]))
        self.assertFalse(topic_scanner.qos_compatibility(base, depth)[0])
        self.assertTrue(any("depth" in w for w in topic_scanner.qos_compatibility(base, depth)[1]))

    def test_qos_normalises_transient_local(self) -> None:
        info = topic_scanner.parse_topic_info_text(
            "Publisher(s):\n  Node name: talker\n  GID: 33\n  QoS:\n    Reliability: Reliable\n    Durability: TransientLocal\n    History: KeepAll\n    Depth: 10\n"
        )
        qos = (info["publisherQos"] or info["publishersQos"])[0]
        self.assertEqual(qos.durability, "transient_local")
        self.assertEqual(qos.history, "keep_all")

    def test_scan_topics_unavailable_without_ros2(self) -> None:
        with mock.patch.object(topic_scanner.shutil, "which", return_value=None):
            result = topic_scanner.scan_topics(self.root)
        self.assertEqual(result["source"], "unavailable")
        self.assertEqual(result["topics"], [])
        self.assertTrue(result["warnings"])

    def test_scan_topics_uses_cli_with_timeout(self) -> None:
        calls: list[list[str]] = []
        timeout_seen: list[float] = []

        def fake_run(argv: list[str], **kwargs: object) -> subprocess.CompletedProcess[str]:
            calls.append(argv)
            timeout_seen.append(kwargs["timeout"])  # type: ignore[index]
            stdout = LIST_TEXT if argv[-1] == "-t" else INFO_TEXT
            return subprocess.CompletedProcess(argv, 0, stdout, "")

        with (
            mock.patch.object(topic_scanner.shutil, "which", return_value="/usr/bin/ros2"),
            mock.patch.object(topic_scanner.subprocess, "run", side_effect=fake_run),
        ):
            result = topic_scanner.scan_topics(self.root, ["/cmd_vel_chassis", "/missing"])
        self.assertEqual(result["source"], "ros2-cli")
        self.assertEqual(len(result["topics"]), 1)
        self.assertFalse(result["topics"][0]["compatible"])
        self.assertTrue(any("missing" in warning for warning in result["warnings"]))
        self.assertTrue(all(value <= 5 for value in timeout_seen))
        self.assertEqual(calls[0][1:], ["topic", "list", "-t"])

    def test_scan_topics_does_not_write_files(self) -> None:
        before = sorted(str(path) for path in Path(self.root).rglob("*"))
        with mock.patch.object(topic_scanner.shutil, "which", return_value=None):
            topic_scanner.scan_topics(self.root)
        self.assertEqual(before, sorted(str(path) for path in Path(self.root).rglob("*")))

    def test_topic_info_failure_emits_warning_without_fake_topic(self) -> None:
        def fake_run(argv: list[str], **kwargs: object) -> subprocess.CompletedProcess[str]:
            if argv[-1] == "-t":
                return subprocess.CompletedProcess(argv, 0, LIST_TEXT, "")
            return subprocess.CompletedProcess(argv, 1, "", "boom")

        with (
            mock.patch.object(topic_scanner.shutil, "which", return_value="/usr/bin/ros2"),
            mock.patch.object(topic_scanner.subprocess, "run", side_effect=fake_run),
        ):
            result = topic_scanner.scan_topics(self.root)
        self.assertEqual(result["source"], "ros2-cli")
        self.assertEqual(result["topics"], [])
        self.assertTrue(any("topic info failed" in warning for warning in result["warnings"]))

    def test_topic_count_and_output_caps(self) -> None:
        many = "\n".join(f"/t{i} [std_msgs/msg/Empty]" for i in range(70)) + "\n"
        huge_stdout = "x" * (1024 * 1024 + 10)

        def fake_run(argv: list[str], **kwargs: object) -> subprocess.CompletedProcess[str]:
            stdout = huge_stdout if argv[-1] == "-t" else INFO_TEXT
            stderr = "y" * (1024 * 1024 + 10) if argv[-1] != "-t" else ""
            return subprocess.CompletedProcess(argv, 0, stdout, stderr)

        with (
            mock.patch.object(topic_scanner.shutil, "which", return_value="/usr/bin/ros2"),
            mock.patch.object(topic_scanner.subprocess, "run", side_effect=fake_run),
        ):
            huge = topic_scanner.scan_topics(self.root)
        self.assertTrue(any("stdout exceeds 1MB" in warning for warning in huge["warnings"]))

        def fake_many(argv: list[str], **kwargs: object) -> subprocess.CompletedProcess[str]:
            stdout = many if argv[-1] == "-t" else INFO_TEXT
            return subprocess.CompletedProcess(argv, 0, stdout, "")

        with (
            mock.patch.object(topic_scanner.shutil, "which", return_value="/usr/bin/ros2"),
            mock.patch.object(topic_scanner.subprocess, "run", side_effect=fake_many),
        ):
            capped = topic_scanner.scan_topics(self.root)
        self.assertEqual(len(capped["topics"]), 64)
        self.assertTrue(any("capped at 64" in warning for warning in capped["warnings"]))

        def fake_stderr(argv: list[str], **kwargs: object) -> subprocess.CompletedProcess[str]:
            if argv[-3:] == ["topic", "list", "-t"]:
                return subprocess.CompletedProcess(argv, 0, LIST_TEXT, "")
            return subprocess.CompletedProcess(argv, 1, "", "y" * (1024 * 1024 + 10))

        with (
            mock.patch.object(topic_scanner.shutil, "which", return_value="/usr/bin/ros2"),
            mock.patch.object(topic_scanner.subprocess, "run", side_effect=fake_stderr),
        ):
            stderr_capped = topic_scanner.scan_topics(self.root)
        self.assertTrue(any("stderr exceeds 1MB" in warning for warning in stderr_capped["warnings"]))

    def test_scan_topics_default_budget_keeps_three_topic_output(self) -> None:
        def fake_run(argv: list[str], **kwargs: object) -> subprocess.CompletedProcess[str]:
            stdout = LIST_TEXT if argv[-1] == "-t" else INFO_TEXT
            return subprocess.CompletedProcess(argv, 0, stdout, "")

        with (
            mock.patch.object(topic_scanner.shutil, "which", return_value="/usr/bin/ros2"),
            mock.patch.object(topic_scanner.subprocess, "run", side_effect=fake_run),
        ):
            result = topic_scanner.scan_topics(self.root)
        self.assertEqual(result["source"], "ros2-cli")
        self.assertEqual([topic["name"] for topic in result["topics"]], list(topic_scanner.parse_topic_list(LIST_TEXT)["topics"]))
        self.assertEqual(result["warnings"], [])

    def test_scan_topics_budget_exhausted_returns_partial_results(self) -> None:
        many = "\n".join(f"/t{i} [std_msgs/msg/Empty]" for i in range(64)) + "\n"
        calls: list[list[str]] = []
        clock = [0.0]

        def fake_run(argv: list[str], **kwargs: object) -> subprocess.CompletedProcess[str]:
            calls.append(argv)
            clock[0] += 0.01
            stdout = many if argv[-1] == "-t" else INFO_TEXT
            return subprocess.CompletedProcess(argv, 0, stdout, "")

        with (
            mock.patch.object(topic_scanner.shutil, "which", return_value="/usr/bin/ros2"),
            mock.patch.object(topic_scanner.subprocess, "run", side_effect=fake_run),
        ):
            result = topic_scanner.scan_topics(
                self.root, budget_seconds=0.1, clock=lambda: clock[0]
            )
        self.assertTrue(any("scan budget exhausted after" in w for w in result["warnings"]))
        self.assertLess(len(calls), 64)
        self.assertEqual(len(result["topics"]), len(calls) - 1)

    def test_scan_topics_slow_cli_is_bounded_by_budget(self) -> None:
        many = "\n".join(f"/t{i} [std_msgs/msg/Empty]" for i in range(64)) + "\n"
        seen_timeouts: list[float] = []
        started = time.monotonic()

        def fake_run(argv: list[str], **kwargs: object) -> subprocess.CompletedProcess[str]:
            seen_timeouts.append(kwargs["timeout"])  # type: ignore[index]
            if argv[-1] == "-t":
                return subprocess.CompletedProcess(argv, 0, many, "")
            time.sleep(kwargs["timeout"])  # type: ignore[arg-type]
            raise subprocess.TimeoutExpired(argv, kwargs["timeout"])  # type: ignore[arg-type]

        with (
            mock.patch.object(topic_scanner.shutil, "which", return_value="/usr/bin/ros2"),
            mock.patch.object(topic_scanner.subprocess, "run", side_effect=fake_run),
        ):
            result = topic_scanner.scan_topics(self.root, budget_seconds=0.2)
        elapsed = time.monotonic() - started
        self.assertLess(elapsed, 1.0)
        self.assertEqual(result["source"], "ros2-cli")
        self.assertTrue(any("scan budget exhausted after" in w for w in result["warnings"]))
        self.assertTrue(all(timeout <= 5 for timeout in seen_timeouts))
        self.assertLess(len(seen_timeouts), 64)


if __name__ == "__main__":
    unittest.main()
