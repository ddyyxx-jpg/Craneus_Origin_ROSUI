"""Protocol 2 execution planning, guards and process-group reclamation.

All tests use temp directories and fake commands; no colcon/launch/sudo is run.
"""

from __future__ import annotations

import os
import signal
import shutil
import sys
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

from rosui_agent.api.execution_routes import (  # noqa: E402
    EXECUTION_ROUTES,
    handle_execution_request,
)
from rosui_agent.execution import ProcessRegistry  # noqa: E402
from rosui_agent.execution import process as process_module  # noqa: E402


class FakePopen:
    """Stand-in for subprocess.Popen used by ProcessRegistry tests."""

    def __init__(self, pid: int, terminated: bool = False) -> None:
        self.pid = pid
        self.returncode: int | None = None
        self.killed = False
        self.terminated = terminated
        self.calls: list[tuple] = []
        self.stdout = None

    def poll(self) -> int | None:
        return self.returncode

    def wait(self, timeout: float | None = None) -> int:
        if self.returncode is None:
            self.returncode = -15 if self.killed else 0
        return self.returncode


class ExecutionRouteTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = os.path.realpath(self.tmp.name)
        self.options: dict[str, object] = {"allowedRoots": [self.root]}

    def _plan(self, template: str, **extra: object) -> dict[str, object]:
        body: dict[str, object] = {"workspaceRoot": self.root, "templateId": template}
        body.update(extra)
        return handle_execution_request("POST", "/api/execution/plan", body, options=self.options)

    def test_routes_tuple_and_unknown_route(self) -> None:
        self.assertEqual(
            EXECUTION_ROUTES,
            (
                "POST /api/execution/plan",
                "POST /api/execution/start",
                "POST /api/execution/stop",
                "GET /api/execution/processes",
                "POST /api/execution/logs",
            ),
        )
        unknown = handle_execution_request("GET", "/api/execution/nope", None, options=self.options)
        self.assertEqual(unknown["error"]["code"], "NOT_FOUND")

    def test_plan_all_templates(self) -> None:
        cases = {
            "build": {
                "argv": ["colcon", "build", "--base-paths", self.root],
            },
            "launch": {
                "packageName": "demo_pkg",
                "launchFile": "launch/demo.launch.py",
                "argv": ["ros2", "launch", "demo_pkg", "launch/demo.launch.py"],
            },
            "node": {
                "packageName": "demo_pkg",
                "nodeName": "talker_node",
                "argv": ["ros2", "run", "demo_pkg", "talker_node"],
            },
            "visualizer": {
                "visualizer": "rviz",
                "argv": ["rviz2"],
            },
        }
        resolved = {
            "colcon": "/opt/ros/bin/colcon",
            "ros2": "/opt/ros/bin/ros2",
            "rviz2": "/opt/ros/bin/rviz2",
            "gazebo": "/usr/bin/gazebo",
        }
        with mock.patch.object(shutil, "which", side_effect=lambda name: resolved[name]):
            for template, expected in cases.items():
                with self.subTest(template=template):
                    response = self._plan(template, **{k: v for k, v in expected.items() if k != "argv"})
                    self.assertTrue(response["ok"])
                    data = response["data"]
                    expected_argv = list(expected["argv"])
                    expected_argv[0] = resolved[expected_argv[0]]
                    self.assertEqual(data["protocol"], 2)
                    self.assertEqual(data["templateId"], template)
                    self.assertEqual(data["argv"], expected_argv)
                    self.assertEqual(data["cwd"], self.root)
                    self.assertIsInstance(data["env"], dict)
                    self.assertTrue(data["dryRun"])
                    self.assertIsInstance(data["warnings"], list)

            gazebo = self._plan("visualizer", visualizer="gazebo")
            self.assertEqual(gazebo["data"]["argv"][0], resolved["gazebo"])
        self.assertTrue(any("world" in warning for warning in gazebo["data"]["warnings"]))

    def test_plan_resolves_missing_executable_with_warning(self) -> None:
        with mock.patch.object(shutil, "which", return_value=None):
            build = self._plan("build")
            visual = self._plan("visualizer", visualizer="gazebo")
        self.assertEqual(build["data"]["argv"], ["colcon", "build", "--base-paths", self.root])
        self.assertTrue(any("colcon not found on PATH" in w for w in build["data"]["warnings"]))
        self.assertEqual(visual["data"]["argv"], ["gazebo"])
        self.assertTrue(any("gazebo not found on PATH" in w for w in visual["data"]["warnings"]))

    def test_plan_rejects_shell_meta_and_arbitrary_commands(self) -> None:
        bad_launch = self._plan("launch", packageName="demo_pkg", launchFile="a; rm -rf /")
        self.assertEqual(bad_launch["error"]["code"], "BAD_REQUEST")

        absolute = self._plan("launch", packageName="demo_pkg", launchFile="/etc/passwd")
        self.assertEqual(absolute["error"]["code"], "PATH_ESCAPE")

        traversal = self._plan("launch", packageName="demo_pkg", launchFile="../evil.launch.py")
        self.assertEqual(traversal["error"]["code"], "PATH_ESCAPE")

        # A leading dash would become a ros2 launch option (e.g. --help).
        for launch_file in ("--help", "-h", "-launch"):
            with self.subTest(launchFile=launch_file):
                dash = self._plan("launch", packageName="demo_pkg", launchFile=launch_file)
                self.assertEqual(dash["error"]["code"], "BAD_REQUEST")

        bad_template = self._plan("sudo", packageName="demo_pkg")
        self.assertEqual(bad_template["error"]["code"], "BAD_REQUEST")

        unknown_field = self._plan("build", command="rm -rf /")
        self.assertEqual(unknown_field["error"]["code"], "BAD_REQUEST")

        outside = handle_execution_request(
            "POST",
            "/api/execution/plan",
            {"workspaceRoot": "/etc", "templateId": "build"},
            options=self.options,
        )
        self.assertEqual(outside["error"]["code"], "ROOT_NOT_ALLOWED")

    def test_start_default_dry_run_and_write_disabled(self) -> None:
        base: dict[str, object] = {"workspaceRoot": self.root, "templateId": "build"}
        dry = handle_execution_request("POST", "/api/execution/start", base, options=self.options)
        self.assertTrue(dry["ok"])
        self.assertTrue(dry["data"]["dryRun"])
        self.assertEqual(dry["data"]["protocol"], 2)
        self.assertNotIn("pid", dry["data"])

        blocked = handle_execution_request(
            "POST",
            "/api/execution/start",
            {**base, "dryRun": False},
            options=self.options,
        )
        self.assertEqual(blocked["error"]["code"], "WRITE_DISABLED")
        self.assertNotIn("data", blocked)

        blocked_allow = handle_execution_request(
            "POST",
            "/api/execution/start",
            {**base, "dryRun": False, "allowExecute": "yes"},
            options=self.options,
        )
        self.assertEqual(blocked_allow["error"]["code"], "WRITE_DISABLED")

    def test_start_real_execution_uses_popen_with_start_new_session(self) -> None:
        fake = FakePopen(pid=4242)
        calls: list[tuple[tuple, dict]] = []

        def record_popen(*args: object, **kwargs: object) -> FakePopen:
            calls.append((args, kwargs))
            return fake

        registry = ProcessRegistry(popen_factory=record_popen)
        options = {**self.options, "processRegistry": registry}
        injected = {
            "LD_PRELOAD": "/tmp/evil.so",
            "PYTHONPATH": "/tmp/evil",
            "PYTHONHOME": "/tmp/evil-home",
            "ROS_LOG_DIR": "/tmp/inherited-ros-log",
            "PATH": "/usr/bin:/bin",
            "HOME": "/home/test",
            "AMENT_PREFIX_PATH": "/opt/ros/jazzy",
            "COLCON_PREFIX_PATH": "/tmp/ws/install",
            "ROS_PACKAGE_PATH": "/tmp/ws/src",
            "GAZEBO_MODEL_PATH": "/tmp/ws/models",
        }
        with (
            mock.patch.object(shutil, "which", return_value=None),
            mock.patch.dict(os.environ, injected, clear=False),
            mock.patch.object(process_module, "read_starttime", return_value=1234),
        ):
            started = handle_execution_request(
                "POST",
                "/api/execution/start",
                {
                    "workspaceRoot": self.root,
                    "templateId": "build",
                    "dryRun": False,
                    "allowExecute": True,
                },
                options=options,
            )
        self.assertTrue(started["ok"])
        data = started["data"]
        self.assertEqual(data["protocol"], 2)
        self.assertEqual(data["pid"], 4242)
        self.assertEqual(data["argv"], ["colcon", "build", "--base-paths", self.root])
        self.assertEqual(data["cwd"], self.root)
        self.assertFalse(data["dryRun"])
        self.assertIn("startedAt", data)

        self.assertEqual(len(calls), 1)
        args, kwargs = calls[0]
        self.assertEqual(args, (["colcon", "build", "--base-paths", self.root],))
        self.assertTrue(kwargs["start_new_session"])
        self.assertTrue(kwargs["close_fds"])
        self.assertNotIn("shell", kwargs)
        child_env = kwargs["env"]
        self.assertIsInstance(child_env, dict)
        for secret in ("LD_PRELOAD", "PYTHONPATH", "PYTHONHOME"):
            self.assertNotIn(secret, child_env)
        self.assertEqual(child_env["PATH"], injected["PATH"])
        self.assertEqual(child_env["HOME"], injected["HOME"])
        for inherited in (
            "AMENT_PREFIX_PATH",
            "COLCON_PREFIX_PATH",
            "ROS_PACKAGE_PATH",
            "GAZEBO_MODEL_PATH",
        ):
            self.assertEqual(child_env[inherited], injected[inherited])
        self.assertEqual(child_env["ROSUI_WORKSPACE_ROOT"], self.root)
        self.assertEqual(child_env["PYTHONUNBUFFERED"], "1")

        processes = handle_execution_request("GET", "/api/execution/processes", None, options=options)
        self.assertEqual(processes["data"]["protocol"], 2)
        self.assertEqual(len(processes["data"]["processes"]), 1)
        self.assertTrue(processes["data"]["processes"][0]["running"])
        self.assertEqual(processes["data"]["processes"][0]["pid"], 4242)

    def test_child_env_prefixes_allow_plan_env_override(self) -> None:
        inherited = {
            "AMENT_PREFIX_PATH": "/parent/ament",
            "COLCON_PREFIX_PATH": "/parent/colcon",
            "ROS_PACKAGE_PATH": "/parent/ros-packages",
            "GAZEBO_MODEL_PATH": "/parent/gazebo-models",
            "ROS_DOMAIN_ID": "11",
            "LD_PRELOAD": "/parent/evil.so",
            "PYTHONPATH": "/parent/evil",
            "PYTHONHOME": "/parent/evil-home",
        }
        with mock.patch.dict(os.environ, inherited, clear=True):
            child_env = process_module._child_environment(
                {"AMENT_PREFIX_PATH": "/plan/ament", "ROSUI_WORKSPACE_ROOT": self.root}
            )
        self.assertEqual(child_env["AMENT_PREFIX_PATH"], "/plan/ament")
        self.assertEqual(child_env["COLCON_PREFIX_PATH"], "/parent/colcon")
        self.assertEqual(child_env["ROS_PACKAGE_PATH"], "/parent/ros-packages")
        self.assertEqual(child_env["GAZEBO_MODEL_PATH"], "/parent/gazebo-models")
        self.assertEqual(child_env["ROS_DOMAIN_ID"], "11")
        self.assertEqual(child_env["ROSUI_WORKSPACE_ROOT"], self.root)
        for denied in ("LD_PRELOAD", "PYTHONPATH", "PYTHONHOME"):
            self.assertNotIn(denied, child_env)

    @unittest.skipUnless(os.environ.get("ROSUI_ROS_SMOKE") == "1", "ROS smoke test is opt-in")
    def test_ros2_pkg_list_smoke(self) -> None:
        ros2 = shutil.which("ros2")
        if ros2 is None:
            self.skipTest("ros2 not found on PATH")
        registry = ProcessRegistry()
        with tempfile.TemporaryDirectory() as tmp:
            started = registry.start(
                "ros2-smoke",
                [ros2, "pkg", "list"],
                tmp,
                {},
            )
            process = registry._processes[started["processId"]]
            stdout, _ = process.popen.communicate(timeout=30)
            record = next(
                item for item in registry.list() if item["processId"] == started["processId"]
            )
            self.assertEqual(record["exitCode"], 0)
            self.assertTrue(stdout)

    def test_stop_and_starttime_guard(self) -> None:
        fake = FakePopen(pid=4242)
        registry = ProcessRegistry(popen_factory=lambda *a, **k: fake)
        options = {**self.options, "processRegistry": registry}
        with (
            mock.patch.object(shutil, "which", return_value=None),
            mock.patch.object(process_module, "read_starttime", return_value=1234),
        ):
            started = handle_execution_request(
                "POST",
                "/api/execution/start",
                {
                    "workspaceRoot": self.root,
                    "templateId": "build",
                    "dryRun": False,
                    "allowExecute": True,
                },
                options=options,
            )
        process_id = started["data"]["processId"]

        with mock.patch.object(process_module, "read_starttime", return_value=9999), mock.patch.object(
            registry, "_signal_group"
        ) as signal_group:
            reused = handle_execution_request(
                "POST", "/api/execution/stop", {"processId": process_id}, options=options
            )
        self.assertFalse(reused["data"]["stopped"])
        signal_group.assert_not_called()

        def matching_starttime(pid: int) -> int:
            return 1234

        with mock.patch.object(process_module, "read_starttime", side_effect=matching_starttime), mock.patch.object(
            registry, "_signal_group"
        ) as signal_group:
            stopped = handle_execution_request(
                "POST", "/api/execution/stop", {"processId": process_id}, options=options
            )
        self.assertTrue(stopped["data"]["stopped"])
        self.assertEqual(stopped["data"]["protocol"], 2)
        signal_group.assert_called_once_with(4242, signal.SIGTERM)

        missing = handle_execution_request(
            "POST", "/api/execution/stop", {"processId": "missing"}, options=options
        )
        self.assertEqual(missing["error"]["code"], "NOT_FOUND")

    def test_duplicate_and_capacity_start_are_rejected(self) -> None:
        registry = ProcessRegistry(popen_factory=lambda *a, **k: FakePopen(pid=4242), max_running=1)
        options = {**self.options, "processRegistry": registry}
        request = {
            "workspaceRoot": self.root,
            "templateId": "build",
            "dryRun": False,
            "allowExecute": True,
        }
        with (
            mock.patch.object(shutil, "which", return_value=None),
            mock.patch.object(process_module, "read_starttime", return_value=1234),
        ):
            first = handle_execution_request("POST", "/api/execution/start", request, options=options)
            duplicate = handle_execution_request("POST", "/api/execution/start", request, options=options)
            capacity = handle_execution_request(
                "POST",
                "/api/execution/start",
                {**request, "templateId": "visualizer", "visualizer": "rviz"},
                options=options,
            )
        self.assertTrue(first["ok"])
        self.assertEqual(duplicate["error"]["code"], "WRITE_DISABLED")
        self.assertEqual(capacity["error"]["code"], "WRITE_DISABLED")

    def test_logs_buffer_tail_ring_and_exit_code(self) -> None:
        registry = ProcessRegistry()
        options = {**self.options, "processRegistry": registry}
        script = (
            "import sys;"
            "[(print(f'line-{i}', flush=True), print(f'err-{i}', file=sys.stderr, flush=True)) "
            "for i in range(3)]"
        )
        started = registry.start("python", [sys.executable, "-c", script], self.root, {})
        process_id = started["processId"]
        deadline = 10.0
        import time

        start = time.monotonic()
        while time.monotonic() - start < deadline:
            snapshot = registry.logs(process_id)
            if len(snapshot["lines"]) >= 6 and not snapshot["running"]:
                break
            time.sleep(0.02)
        self.assertFalse(snapshot["running"])
        self.assertEqual(snapshot["exitCode"], 0)
        self.assertEqual(len(snapshot["lines"]), 6)
        self.assertEqual([line["seq"] for line in snapshot["lines"]], [1, 2, 3, 4, 5, 6])
        self.assertTrue(all(line["stream"] == "stdout" for line in snapshot["lines"]))
        self.assertTrue(all(line["at"].endswith("Z") for line in snapshot["lines"]))
        texts = [line["text"] for line in snapshot["lines"]]
        self.assertEqual(texts[:2], ["line-0", "err-0"])
        self.assertFalse(snapshot["truncated"])

        tail = registry.logs(process_id, after=4)
        self.assertEqual([line["seq"] for line in tail["lines"]], [5, 6])
        self.assertEqual(tail["nextSeq"], 7)

        response = handle_execution_request(
            "POST", "/api/execution/logs", {"processId": process_id, "after": 4}, options=options
        )
        self.assertTrue(response["ok"])
        self.assertEqual(response["data"]["protocol"], 4)
        self.assertEqual(response["data"]["processId"], process_id)
        self.assertEqual(len(response["data"]["lines"]), 2)
        self.assertFalse(response["data"]["running"])

        for bad in (
            {"processId": "", "after": 0},
            {"processId": 123},
            {"processId": process_id, "after": -1},
            {"processId": process_id, "after": "2"},
            {"processId": process_id, "after": True},
        ):
            result = handle_execution_request("POST", "/api/execution/logs", bad, options=options)
            self.assertEqual(result["error"]["code"], "BAD_REQUEST", bad)
        missing = handle_execution_request(
            "POST", "/api/execution/logs", {"processId": "missing"}, options=options
        )
        self.assertEqual(missing["error"]["code"], "NOT_FOUND")

    def test_logs_ring_buffer_truncates(self) -> None:
        registry = ProcessRegistry(popen_factory=lambda *a, **k: FakePopen(pid=7777))
        with mock.patch.object(process_module, "read_starttime", return_value=1234):
            started = registry.start("fake", ["true"], self.root, {})
        process_id = started["processId"]
        record = registry._processes[process_id]
        for index in range(process_module.LOG_BUFFER_LIMIT + 10):
            record.append_log("stdout", f"line-{index}", "2026-01-01T00:00:00Z")
        snapshot = registry.logs(process_id)
        self.assertTrue(snapshot["truncated"])
        self.assertEqual(len(snapshot["lines"]), process_module.LOG_BUFFER_LIMIT)
        self.assertEqual(snapshot["lines"][0]["seq"], 11)
        self.assertEqual(snapshot["nextSeq"], process_module.LOG_BUFFER_LIMIT + 11)

    def test_single_log_line_byte_cap_and_collect(self) -> None:
        record = process_module.ProcessRecord(
            processId="line-cap",
            templateId="fake",
            argv=["true"],
            cwd=self.root,
            pid=1,
            starttime=None,
            startedAt="2026-01-01T00:00:00Z",
            popen=FakePopen(pid=1),
        )
        huge = "汉" * 1_000_000
        record.append_log("stdout", huge, "2026-01-01T00:00:00Z")
        line = record.logs[0]
        self.assertTrue(record.truncated)
        self.assertLessEqual(len(line["text"].encode("utf-8")), 8192)
        self.assertTrue(line["text"].endswith("...[truncated]"))
        self.assertLess(len(line["text"]), 10_000)
        self.assertEqual(len(record.logs), 1)

        # _collect_logs applies the same cap before the line reaches the ring.
        fake = FakePopen(pid=2)

        class FakeStream:
            def __init__(self, payload: bytes, chunk_size: int = 8192) -> None:
                self.payload = memoryview(payload)
                self.offset = 0
                self.chunk_size = chunk_size
                self.read_sizes: list[int] = []

            def read(self, size: int) -> bytes:
                self.read_sizes.append(size)
                end = min(self.offset + size, len(self.payload))
                data = self.payload[self.offset : end].tobytes()
                self.offset = end
                return data

            def readline(self) -> bytes:  # pragma: no cover - guard against regression
                raise AssertionError("_collect_logs must not use readline()")

            def close(self) -> None:
                return None

        fake.stdout = FakeStream(("x" * 1_000_000 + "\n").encode("utf-8"))  # type: ignore[assignment]
        registry = ProcessRegistry()
        collect_record = process_module.ProcessRecord(
            processId="collect-cap",
            templateId="fake",
            argv=["true"],
            cwd=self.root,
            pid=2,
            starttime=None,
            startedAt="2026-01-01T00:00:00Z",
            popen=fake,
        )
        with mock.patch.object(registry, "_now", return_value="2026-01-01T00:00:00Z"):
            registry._collect_logs(collect_record)
        line = collect_record.logs[0]
        self.assertEqual(len(collect_record.logs), 1)
        self.assertLessEqual(len(line["text"].encode("utf-8")), 8192)
        self.assertTrue(line["text"].endswith("...[truncated]"))
        self.assertTrue(collect_record.truncated)
        self.assertEqual(max(fake.stdout.read_sizes), 8192)  # type: ignore[union-attr]

    def test_collect_logs_chunked_line_handling(self) -> None:
        class FakeStream:
            def __init__(self, payload: bytes, chunk_size: int = 8192) -> None:
                self.payload = memoryview(payload)
                self.offset = 0
                self.chunk_size = chunk_size
                self.closed = False

            def read1(self, size: int) -> bytes:
                end = min(self.offset + self.chunk_size, len(self.payload))
                data = self.payload[self.offset : end].tobytes()
                self.offset = end
                return data

            def readline(self) -> bytes:  # pragma: no cover - guard against regression
                raise AssertionError("_collect_logs must not use readline()")

            def close(self) -> None:
                self.closed = True

        def make_record(popen: FakePopen) -> process_module.ProcessRecord:
            return process_module.ProcessRecord(
                processId=f"chunked-{popen.pid}",
                templateId="fake",
                argv=["true"],
                cwd=self.root,
                pid=popen.pid,
                starttime=None,
                startedAt="2026-01-01T00:00:00Z",
                popen=popen,
            )

        registry = ProcessRegistry()
        fixed_at = "2026-01-01T00:00:00Z"

        # 1 MB with no newline: exactly one truncated line, no further growth.
        huge_stream = FakeStream(b"x" * 1_000_000)
        huge_popen = FakePopen(pid=10)
        huge_popen.stdout = huge_stream  # type: ignore[assignment]
        huge_record = make_record(huge_popen)
        with mock.patch.object(registry, "_now", return_value=fixed_at):
            registry._collect_logs(huge_record)
        self.assertEqual(len(huge_record.logs), 1)
        huge_line = huge_record.logs[0]
        self.assertEqual(huge_line["seq"], 1)
        self.assertEqual(huge_line["stream"], "stdout")
        self.assertEqual(huge_line["at"], fixed_at)
        self.assertTrue(huge_line["text"].endswith("...[truncated]"))
        self.assertLessEqual(len(huge_line["text"].encode("utf-8")), 8192)
        self.assertTrue(huge_record.truncated)
        self.assertEqual(huge_popen.returncode, 0)
        self.assertTrue(huge_stream.closed)

        # 1 MB with a newline: truncated first line, then normal following lines
        # still appear individually with increasing seq values.
        mixed_stream = FakeStream(b"y" * 1_000_000 + b"\nsecond\nthird\n")
        mixed_popen = FakePopen(pid=11)
        mixed_popen.stdout = mixed_stream  # type: ignore[assignment]
        mixed_record = make_record(mixed_popen)
        with mock.patch.object(registry, "_now", return_value=fixed_at):
            registry._collect_logs(mixed_record)
        self.assertEqual([line["seq"] for line in mixed_record.logs], [1, 2, 3])
        first = mixed_record.logs[0]["text"]
        self.assertTrue(first.endswith("...[truncated]"))
        self.assertLessEqual(len(first.encode("utf-8")), 8192)
        self.assertEqual(
            [mixed_record.logs[index]["text"] for index in (1, 2)], ["second", "third"]
        )
        self.assertTrue(mixed_record.truncated)

        # Normal multiline text (CRLF included) keeps one record per line, with
        # trailing text before EOF preserved as a final line.
        normal_stream = FakeStream(b"alpha\r\nbeta\nlast-without-newline")
        normal_popen = FakePopen(pid=12)
        normal_popen.stdout = normal_stream  # type: ignore[assignment]
        normal_record = make_record(normal_popen)
        with mock.patch.object(registry, "_now", return_value=fixed_at):
            registry._collect_logs(normal_record)
        self.assertEqual(
            [line["text"] for line in normal_record.logs],
            ["alpha", "beta", "last-without-newline"],
        )
        self.assertEqual([line["seq"] for line in normal_record.logs], [1, 2, 3])
        self.assertFalse(normal_record.truncated)

        # after=1 tail semantics remain unchanged after chunked collection.
        snapshot = normal_record.log_snapshot(1)
        self.assertEqual([line["seq"] for line in snapshot["lines"]], [2, 3])
        self.assertEqual(snapshot["nextSeq"], 4)
        self.assertEqual(snapshot["exitCode"], 0)
        self.assertFalse(snapshot["truncated"])

    def test_logs_visible_while_process_still_running(self) -> None:
        registry = ProcessRegistry()
        script = (
            "import time; print('first-line', flush=True); time.sleep(3); "
            "print('second-line', flush=True)"
        )
        started = registry.start("python", [sys.executable, "-c", script], self.root, {})
        process_id = started["processId"]
        self.addCleanup(registry.stop, process_id)

        deadline = time.monotonic() + 2.0
        while time.monotonic() < deadline:
            snapshot = registry.logs(process_id)
            if any(line["text"] == "first-line" for line in snapshot["lines"]):
                break
            time.sleep(0.02)
        self.assertTrue(any(line["text"] == "first-line" for line in snapshot["lines"]))
        self.assertTrue(snapshot["running"])

        deadline = time.monotonic() + 10.0
        while time.monotonic() < deadline:
            snapshot = registry.logs(process_id)
            if not snapshot["running"] and any(
                line["text"] == "second-line" for line in snapshot["lines"]
            ):
                break
            time.sleep(0.02)
        self.assertFalse(snapshot["running"])
        self.assertEqual(snapshot["exitCode"], 0)
        self.assertEqual(
            [line["text"] for line in snapshot["lines"]], ["first-line", "second-line"]
        )

    def test_registry_evicts_oldest_finished_only(self) -> None:
        registry = ProcessRegistry(max_records=3)
        counter = iter(range(101, 200))

        def factory(*args: object, **kwargs: object) -> FakePopen:
            return FakePopen(pid=next(counter))

        stamps = iter(
            f"2026-01-01T00:00:{index:02d}Z" for index in range(4)
        )
        with (
            mock.patch.object(process_module, "read_starttime", return_value=1234),
            mock.patch.object(registry, "_popen_factory", factory),
            mock.patch.object(registry, "_now", side_effect=lambda: next(stamps)),
            mock.patch.object(registry, "_collect_logs"),
        ):
            ids = [
                registry.start("fake", ["true", str(i)], self.root, {})["processId"]
                for i in range(4)
            ]
        # First two exit; the last two stay running.
        for process_id in ids[:2]:
            registry._processes[process_id].popen.returncode = 0
        registry._evict_finished()
        self.assertNotIn(ids[0], registry._processes)
        self.assertIn(ids[1], registry._processes)
        self.assertIn(ids[2], registry._processes)
        self.assertIn(ids[3], registry._processes)
        # Running records are never evicted, even when they are the oldest.
        registry._processes[ids[1]].popen.returncode = 0
        registry._evict_finished()
        self.assertEqual(list(registry._processes), [ids[1], ids[2], ids[3]])

        # New starts also evict finished history, never the running records.
        popen = FakePopen(pid=250)
        popen.returncode = 0
        with (
            mock.patch.object(process_module, "read_starttime", return_value=1234),
            mock.patch.object(registry, "_popen_factory", return_value=popen),
            mock.patch.object(registry, "_now", return_value="2026-01-01T00:01:00Z"),
            mock.patch.object(registry, "_collect_logs"),
        ):
            newest = registry.start("fake", ["true", "new"], self.root, {})["processId"]
        self.assertIn(ids[3], registry._processes)
        self.assertIn(newest, registry._processes)
        self.assertEqual(len(registry._processes), 3)

    def test_visualizer_none_plan_and_start_rejected(self) -> None:
        planned = self._plan("visualizer", visualizer="none")
        self.assertTrue(planned["ok"])
        self.assertEqual(planned["data"]["protocol"], 2)
        self.assertEqual(planned["data"]["argv"], [])
        self.assertTrue(any("none" in warning for warning in planned["data"]["warnings"]))

        fake = FakePopen(pid=9999)
        calls: list[tuple] = []
        registry = ProcessRegistry(popen_factory=lambda *a, **k: (calls.append((a, k)), fake)[1])
        options = {**self.options, "processRegistry": registry}
        rejected = handle_execution_request(
            "POST",
            "/api/execution/start",
            {
                "workspaceRoot": self.root,
                "templateId": "visualizer",
                "visualizer": "none",
                "dryRun": False,
                "allowExecute": True,
            },
            options=options,
        )
        self.assertEqual(rejected["error"]["code"], "BAD_REQUEST")
        self.assertEqual(calls, [])

    def test_read_starttime_parses_proc_stat(self) -> None:
        stat = "4242 (demo proc) S 1 1 1 0 -1 0 0 0 0 0 0 1234 10 20 0 0 0 0 7777\n"
        with mock.patch("builtins.open", mock.mock_open(read_data=stat)):
            self.assertEqual(process_module.read_starttime(4242), 7777)
        with mock.patch("builtins.open", side_effect=OSError("missing")):
            self.assertIsNone(process_module.read_starttime(4242))


if __name__ == "__main__":
    unittest.main()
