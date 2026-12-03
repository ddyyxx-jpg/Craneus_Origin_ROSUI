"""M2 S2 tests: protocol 2 param write envelopes and write guards."""

from __future__ import annotations

import math
import os
import tempfile
import unittest
from pathlib import Path

try:
    from _bootstrap import install  # noqa: E402
except ImportError:  # pragma: no cover - root-level discovery only
    from tests._bootstrap import install  # type: ignore[no-redef]

install()

from rosui_agent.api.param_write_routes import (  # noqa: E402
    PARAM_WRITE_ROUTES,
    handle_param_write_request,
)
from rosui_agent.param_index import index_yaml_file  # noqa: E402
from rosui_agent.server import RosuiAgent  # noqa: E402


YAML_TEXT = "node:\n  gain: 1.25\n  names: ['a', 'b']\n"


class RouteFixture:
    def __init__(self, root: str) -> None:
        self.root = root
        self.path = os.path.join(root, "params.yaml")
        Path(self.path).write_text(YAML_TEXT, encoding="utf-8")
        self.options = {
            "allowedRoots": [root],
            "backupDir": os.path.join(root, ".rosui", "backups"),
        }
        refs = index_yaml_file(root, self.path)[1]
        self.gain = next(ref for ref in refs if ref.keyPath == "node.gain")
        self.names = next(ref for ref in refs if ref.keyPath == "node.names")

    def body(self, ref, expected, new, **extra):
        payload = {
            "sourceId": ref.sourceId,
            "filePath": self.path,
            "keyPath": ref.keyPath,
            "expectedValue": expected,
            "newValue": new,
        }
        payload.update(extra)
        return payload


def request(route: str, body, options):
    return handle_param_write_request("POST", route, body, options=options)


class FakeHeaders:
    def __init__(self, values=None):
        self.values = dict(values or {})

    def get(self, name):
        return self.values.get(name)


class ParamWriteRouteTest(unittest.TestCase):
    def test_route_constants_and_preview_envelope(self) -> None:
        self.assertEqual(
            PARAM_WRITE_ROUTES,
            ("POST /api/param/write/preview", "POST /api/param/write"),
        )
        with tempfile.TemporaryDirectory() as tmp:
            fixture = RouteFixture(tmp)
            before = Path(fixture.path).read_bytes()
            response = request(
                "/api/param/write/preview",
                fixture.body(fixture.gain, 1.25, 2.5),
                fixture.options,
            )
            self.assertTrue(response["ok"])
            self.assertNotIn("error", response)
            data = response["data"]
            self.assertEqual(data["protocol"], 2)
            self.assertEqual(data["sourceId"], fixture.gain.sourceId)
            self.assertEqual(data["keyPath"], "node.gain")
            self.assertEqual((data["line"], data["column"]), (2, 3))
            self.assertIn("gain: 1.25", data["before"])
            self.assertIn("gain: 2.5", data["after"])
            self.assertIn("-  gain: 1.25", data["unifiedDiff"])
            self.assertTrue(data["wouldWrite"])
            self.assertEqual(Path(fixture.path).read_bytes(), before)
            self.assertFalse(os.path.exists(fixture.options["backupDir"]))

    def test_default_dry_run_does_not_write_or_backup(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            fixture = RouteFixture(tmp)
            before = Path(fixture.path).read_bytes()
            response = request(
                "/api/param/write",
                fixture.body(fixture.gain, 1.25, 2.5),
                fixture.options,
            )
            self.assertTrue(response["ok"])
            data = response["data"]
            self.assertEqual(data["protocol"], 2)
            self.assertEqual(data["rewrittenPath"], os.path.realpath(fixture.path))
            self.assertIsNone(data["backupPath"])
            self.assertEqual(data["bytesWritten"], 0)
            self.assertTrue(data["wouldWrite"])
            self.assertEqual(Path(fixture.path).read_bytes(), before)
            self.assertFalse(os.path.exists(fixture.options["backupDir"]))

    def test_explicit_dry_run_true_with_allow_write_is_read_only(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            fixture = RouteFixture(tmp)
            before = Path(fixture.path).read_bytes()
            response = request(
                "/api/param/write",
                fixture.body(fixture.gain, 1.25, 2.5, dryRun=True, allowWrite=True),
                fixture.options,
            )
            self.assertTrue(response["ok"])
            self.assertIsNone(response["data"]["backupPath"])
            self.assertEqual(Path(fixture.path).read_bytes(), before)

    def test_dry_run_validates_expected_and_new_value(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            fixture = RouteFixture(tmp)
            before = Path(fixture.path).read_bytes()
            for expected, new in ((1, 2.5), (1.25, math.nan), (1.25, math.inf)):
                with self.subTest(expected=expected, new=new):
                    response = request(
                        "/api/param/write",
                        fixture.body(fixture.gain, expected, new),
                        fixture.options,
                    )
                    self.assertFalse(response["ok"])
                    self.assertEqual(response["error"]["code"], "BAD_REQUEST")
                    self.assertNotIn("data", response)
            self.assertEqual(Path(fixture.path).read_bytes(), before)

    def test_dispatch_requires_token_and_returns_protocol_two(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            fixture = RouteFixture(tmp)
            agent = RosuiAgent([tmp], token="t")
            body = fixture.body(fixture.gain, 1.25, 2.5)
            path = "/api/param/write/preview"

            status, envelope = agent.dispatch("POST", path, FakeHeaders({}), body)
            self.assertEqual(status, 401)
            self.assertEqual(envelope["error"]["code"], "UNAUTHORIZED")
            self.assertNotIn("data", envelope)

            status, envelope = agent.dispatch(
                "POST", path, FakeHeaders({"X-Rosui-Token": "t"}), body
            )
            self.assertEqual(status, 200)
            self.assertTrue(envelope["ok"])
            self.assertEqual(envelope["data"]["protocol"], 2)

    def test_write_disabled_without_allow_write(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            fixture = RouteFixture(tmp)
            before = Path(fixture.path).read_bytes()
            response = request(
                "/api/param/write",
                fixture.body(fixture.gain, 1.25, 2.5, dryRun=False),
                fixture.options,
            )
            self.assertFalse(response["ok"])
            self.assertEqual(response["error"]["code"], "WRITE_DISABLED")
            self.assertNotIn("data", response)
            self.assertEqual(Path(fixture.path).read_bytes(), before)

    def test_real_write_with_backup_and_protocol_two(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            fixture = RouteFixture(tmp)
            response = request(
                "/api/param/write",
                fixture.body(
                    fixture.names, ["a", "b"], ["left", "right"],
                    dryRun=False, allowWrite=True,
                ),
                fixture.options,
            )
            self.assertTrue(response["ok"])
            data = response["data"]
            self.assertEqual(data["protocol"], 2)
            self.assertEqual(data["sourceId"], fixture.names.sourceId)
            self.assertEqual(data["rewrittenPath"], os.path.realpath(fixture.path))
            self.assertGreater(data["bytesWritten"], 0)
            self.assertTrue(data["wouldWrite"])
            self.assertIsNotNone(data["backupPath"])
            self.assertEqual(
                Path(data["backupPath"]).read_bytes(), YAML_TEXT.encode("utf-8")
            )
            self.assertIn('["left", "right"]', Path(fixture.path).read_text(encoding="utf-8"))

    def test_expected_mismatch_symlink_and_unknown_fields(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            fixture = RouteFixture(tmp)
            before = Path(fixture.path).read_bytes()
            mismatch = request(
                "/api/param/write/preview",
                fixture.body(fixture.gain, 1, 2.5),
                fixture.options,
            )
            self.assertEqual(mismatch["error"]["code"], "BAD_REQUEST")

            unknown = request(
                "/api/param/write/preview",
                fixture.body(fixture.gain, 1.25, 2.5, surprise=True),
                fixture.options,
            )
            self.assertEqual(unknown["error"]["code"], "BAD_REQUEST")

            link = os.path.join(tmp, "linked.yaml")
            os.symlink(fixture.path, link)
            linked = request(
                "/api/param/write/preview",
                fixture.body(fixture.gain, 1.25, 2.5, filePath=link),
                fixture.options,
            )
            self.assertEqual(linked["error"]["code"], "PATH_ESCAPE")
            self.assertEqual(Path(fixture.path).read_bytes(), before)

    def test_path_outside_allowed_root_is_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            fixture = RouteFixture(tmp)
            with tempfile.TemporaryDirectory() as outside:
                other = os.path.join(outside, "other.yaml")
                Path(other).write_text(YAML_TEXT, encoding="utf-8")
                response = request(
                    "/api/param/write/preview",
                    fixture.body(fixture.gain, 1.25, 2.5, filePath=other),
                    fixture.options,
                )
                self.assertIn(
                    response["error"]["code"], {"ROOT_NOT_ALLOWED", "PATH_ESCAPE"}
                )

    def test_unknown_route_returns_not_found(self) -> None:
        envelope = handle_param_write_request(
            "POST", "/api/param/write/unknown", {}, options={}
        )
        self.assertEqual(envelope["error"]["code"], "NOT_FOUND")


if __name__ == "__main__":
    unittest.main()
