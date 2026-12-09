"""Protocol 3 route contract: envelope, whitelist, file read and dispatch."""

from __future__ import annotations

import errno
import os
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

try:
    from _bootstrap import install  # noqa: E402
except ImportError:  # pragma: no cover - root-level discovery only
    from tests._bootstrap import install  # type: ignore[no-redef]

install()

from rosui_agent.api import v3_routes  # noqa: E402
from rosui_agent.server import RosuiAgent  # noqa: E402


class FakeHeaders:
    def __init__(self, values: dict[str, str]) -> None:
        self.values = values

    def get(self, key: str) -> str | None:
        return self.values.get(key)


class V3RouteTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = os.path.realpath(self.tmp.name)
        self.options: dict[str, object] = {"allowedRoots": [self.root]}

    def _v3(self, suffix: str, body: object) -> dict[str, object]:
        return v3_routes.handle_v3_request(
            "POST", f"/api/v3/{suffix}", body, options=self.options  # type: ignore[arg-type]
        )

    def test_routes_tuple(self) -> None:
        self.assertEqual(
            v3_routes.V3_ROUTES,
            (
                "POST /api/v3/drivers/scan",
                "POST /api/v3/topics/scan",
                "POST /api/v3/file/read",
            ),
        )

    def test_drivers_scan_protocol_and_root_guard(self) -> None:
        (Path(self.root) / "demo.launch.py").write_text(
            "Node(package='pkg', executable='exe', name='driver')\n", encoding="utf-8"
        )
        response = self._v3("drivers/scan", {"root": self.root})
        self.assertTrue(response["ok"])
        self.assertEqual(response["data"]["protocol"], 3)
        self.assertEqual(response["data"]["drivers"][0]["name"], "driver")
        outside = self._v3("drivers/scan", {"root": "/etc"})
        self.assertEqual(outside["error"]["code"], "ROOT_NOT_ALLOWED")
        bad = self._v3("drivers/scan", {"root": self.root, "extra": 1})
        self.assertEqual(bad["error"]["code"], "BAD_REQUEST")

    def test_topics_scan_uses_scanner_and_protocol(self) -> None:
        fake = {
            "source": "ros2-cli",
            "topics": [{"name": "/t"}],
            "warnings": [],
        }
        with mock.patch.object(v3_routes, "scan_topics", return_value=fake) as scan:
            response = self._v3("topics/scan", {"root": self.root, "topics": ["/t"]})
        self.assertTrue(response["ok"])
        self.assertEqual(response["data"]["protocol"], 3)
        self.assertEqual(response["data"]["source"], "ros2-cli")
        scan.assert_called_once_with(self.root, ["/t"], budget_seconds=None)

        self.options["scanBudgetSeconds"] = 0.25
        with mock.patch.object(v3_routes, "scan_topics", return_value=fake) as scan:
            self._v3("topics/scan", {"root": self.root})
        scan.assert_called_once_with(self.root, None, budget_seconds=0.25)

    def test_scan_budget_seconds_clamp_and_default(self) -> None:
        fake = {"source": "ros2-cli", "topics": [], "warnings": []}
        cases = {
            "abc": 10.0,
            -1: 10.0,
            0: 10.0,
            True: 10.0,
            float("inf"): 10.0,
            9999: 300.0,
            2.5: 2.5,
        }
        for value, expected in cases.items():
            with self.subTest(value=value):
                self.options["scanBudgetSeconds"] = value
                with mock.patch.object(v3_routes, "scan_topics", return_value=fake) as scan:
                    response = self._v3("topics/scan", {"root": self.root})
                self.assertTrue(response["ok"])
                scan.assert_called_once_with(self.root, None, budget_seconds=expected)
        self.options.pop("scanBudgetSeconds")
        with mock.patch.object(v3_routes, "scan_topics", return_value=fake) as scan:
            self._v3("topics/scan", {"root": self.root})
        scan.assert_called_once_with(self.root, None, budget_seconds=None)

    def test_file_read_lines_truncation_and_bounds(self) -> None:
        target = Path(self.root) / "code.txt"
        target.write_text("a\nb\nc\n", encoding="utf-8")
        response = self._v3("file/read", {"path": str(target), "startLine": 2, "maxLines": 1})
        self.assertTrue(response["ok"])
        data = response["data"]
        self.assertEqual(data["protocol"], 3)
        self.assertEqual(data["totalLines"], 3)
        self.assertEqual(data["lines"], [{"number": 2, "text": "b"}])
        self.assertTrue(data["truncated"])
        truncated = self._v3("file/read", {"path": str(target), "startLine": 4})
        self.assertEqual(truncated["data"]["lines"], [])
        self.assertFalse(truncated["data"]["truncated"])
        self.assertEqual(
            self._v3("file/read", {"path": str(target), "maxLines": 2001})["error"]["code"],
            "BAD_REQUEST",
        )
        at_limit = self._v3("file/read", {"path": str(target), "maxLines": 2000})
        self.assertTrue(at_limit["ok"])
        self.assertEqual(at_limit["data"]["lines"], [{"number": 1, "text": "a"}, {"number": 2, "text": "b"}, {"number": 3, "text": "c"}])
        self.assertEqual(
            self._v3("file/read", {"path": str(target), "startLine": 0})["error"]["code"],
            "BAD_REQUEST",
        )

    def test_file_read_escape_and_binary(self) -> None:
        outside = Path(tempfile.gettempdir()) / "v3-outside.txt"
        outside.write_text("secret", encoding="utf-8")
        self.addCleanup(outside.unlink, missing_ok=True)
        self.assertEqual(
            self._v3("file/read", {"path": str(outside)})["error"]["code"],
            "ROOT_NOT_ALLOWED",
        )
        binary = Path(self.root) / "bin.dat"
        binary.write_bytes(b"\x00\x01\x02")
        self.assertEqual(
            self._v3("file/read", {"path": str(binary)})["error"]["code"],
            "BAD_REQUEST",
        )
        link = Path(self.root) / "link.txt"
        try:
            link.symlink_to(outside)
            # 软链 canonicalize 到越界目标后，在 allowedRoots 检查阶段拒绝。
            self.assertEqual(
                self._v3("file/read", {"path": str(link)})["error"]["code"],
                "ROOT_NOT_ALLOWED",
            )
        except (OSError, NotImplementedError):  # pragma: no cover - exotic FS
            pass

    def test_file_read_size_limit_and_non_utf8(self) -> None:
        oversized = Path(self.root) / "oversized.txt"
        oversized.write_bytes(b"x" * (1024 * 1024 + 1))
        self.assertEqual(
            self._v3("file/read", {"path": str(oversized)})["error"]["code"],
            "BAD_REQUEST",
        )
        non_utf8 = Path(self.root) / "latin.txt"
        non_utf8.write_bytes(b"caf\xe9\n")
        self.assertEqual(
            self._v3("file/read", {"path": str(non_utf8)})["error"]["code"],
            "BAD_REQUEST",
        )

    def test_file_read_rejects_directory_device_and_symlink_loop(self) -> None:
        self.assertEqual(
            self._v3("file/read", {"path": self.root})["error"]["code"],
            "NOT_FOUND",
        )
        # /dev/null is a device file inside an allowed root, not a symlink.
        if os.path.exists("/dev/null"):
            options = {"allowedRoots": [self.root, "/dev"]}
            response = v3_routes.handle_v3_request(
                "POST", "/api/v3/file/read", {"path": "/dev/null"}, options=options
            )
            self.assertEqual(response["error"]["code"], "NOT_FOUND")
        first = Path(self.root) / "loop-a"
        second = Path(self.root) / "loop-b"
        try:
            first.symlink_to(second)
            second.symlink_to(first)
        except (OSError, NotImplementedError):  # pragma: no cover - exotic FS
            return
        self.assertEqual(
            self._v3("file/read", {"path": str(first)})["error"]["code"],
            "PATH_ESCAPE",
        )

    def test_file_read_in_root_symlink_is_path_escape(self) -> None:
        target = Path(self.root) / "target.txt"
        target.write_text("hello\n", encoding="utf-8")
        link = Path(self.root) / "in-root-link.txt"
        try:
            link.symlink_to(target)
        except (OSError, NotImplementedError):  # pragma: no cover - exotic FS
            self.skipTest("symlinks not supported")
        self.assertEqual(
            self._v3("file/read", {"path": str(link)})["error"]["code"],
            "PATH_ESCAPE",
        )
        self.assertEqual(
            self._v3("file/read", {"path": str(target)})["data"]["lines"],
            [{"number": 1, "text": "hello"}],
        )

    def test_file_read_fifo_fails_fast_without_blocking(self) -> None:
        fifo = Path(self.root) / "pipe.fifo"
        try:
            os.mkfifo(fifo)
        except (OSError, NotImplementedError):  # pragma: no cover - exotic FS
            self.skipTest("mkfifo not supported")
        done: list[dict[str, object]] = []

        def call() -> None:
            done.append(self._v3("file/read", {"path": str(fifo)}))

        thread = threading.Thread(target=call, daemon=True)
        started = time.monotonic()
        thread.start()
        thread.join(timeout=1.0)
        elapsed = time.monotonic() - started
        self.assertFalse(thread.is_alive(), "FIFO read blocked instead of failing fast")
        self.assertLess(elapsed, 1.0)
        self.assertEqual(done[0]["error"]["code"], "NOT_FOUND")

    def test_lstat_loop_error_still_reports_path_escape(self) -> None:
        binary = Path(self.root) / "lstat-loop-target.txt"
        binary.write_bytes(b"x")
        with mock.patch.object(
            v3_routes.os,
            "lstat",
            side_effect=OSError(errno.ELOOP, "too many levels of symbolic links"),
        ):
            self.assertEqual(
                self._v3("file/read", {"path": str(binary)})["error"]["code"],
                "PATH_ESCAPE",
            )

    def test_dispatch_missing_token_and_protocol(self) -> None:
        (Path(self.root) / "demo.launch.xml").write_text(
            "<launch><node pkg='p' exec='e' name='n'/></launch>", encoding="utf-8"
        )
        agent = RosuiAgent([self.root], "secret-token")
        body = {"root": self.root}
        status, envelope = agent.dispatch(
            "POST", "/api/v3/drivers/scan", FakeHeaders({}), body
        )
        self.assertEqual(status, 401)
        self.assertEqual(envelope["error"]["code"], "UNAUTHORIZED")
        status, envelope = agent.dispatch(
            "POST",
            "/api/v3/drivers/scan",
            FakeHeaders({"X-Rosui-Token": "secret-token"}),
            body,
        )
        self.assertEqual(status, 200)
        self.assertTrue(envelope["ok"])
        self.assertEqual(envelope["data"]["protocol"], 3)
        self.assertEqual(set(envelope), {"ok", "data"})


if __name__ == "__main__":
    unittest.main()
