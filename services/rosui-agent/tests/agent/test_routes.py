"""HTTP envelope, token, workspace routes, VSCode dry-run and loopback bind."""

from __future__ import annotations

import http.client
import json
import os
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from unittest import mock
from pathlib import Path

try:
    from _bootstrap import install  # noqa: E402
except ImportError:  # pragma: no cover - root-level discovery only
    from tests._bootstrap import install  # type: ignore[no-redef]

install()

from rosui_agent.api import vscode_routes  # noqa: E402
from rosui_agent.api.vscode_routes import handle_vscode_request  # noqa: E402
from rosui_agent.security import AgentError  # noqa: E402
from rosui_agent.api.workspace_routes import (  # noqa: E402
    WORKSPACE_ROUTES,
    handle_workspace_request,
)
from rosui_agent.security import workspace_id_for_root  # noqa: E402
from rosui_agent.server import (  # noqa: E402
    HOST,
    PORT,
    RosuiAgent,
    _SOCKET_TIMEOUT_SECONDS,
    create_server,
)


class FakeHeaders:
    def __init__(self, values: dict[str, str]) -> None:
        self.values = values

    def get(self, key: str) -> str | None:
        return self.values.get(key)


def build_fixture(tmp: str) -> str:
    package = Path(tmp) / "src" / "pkg"
    (package / "config").mkdir(parents=True)
    (package / "package.xml").write_text(
        "<package><name>pkg</name><version>1.0</version></package>", encoding="utf-8"
    )
    (package / "config" / "params.yaml").write_text(
        "node:\n  ros__parameters:\n    gain: 1.25\n", encoding="utf-8"
    )
    return tmp


class RouteTest(unittest.TestCase):
    def test_open_recent_scan_and_errors(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = build_fixture(tmp)
            config = os.path.join(tmp, "workspaces.json")
            options = {"allowedRoots": [root], "workspacesPath": config}
            opened = handle_workspace_request("POST", "/api/workspace/open", {"root": root}, options=options)
            self.assertTrue(opened["ok"])
            self.assertEqual(opened["data"]["root"], os.path.realpath(root))
            self.assertEqual(opened["data"]["workspaceId"], workspace_id_for_root(root))
            self.assertEqual(opened["data"]["sidecarPath"], os.path.realpath(config))
            self.assertEqual(len(opened["data"]["recent"]), 1)
            self.assertTrue(os.path.isfile(config))

            recent = handle_workspace_request("GET", "/api/workspace/recent", None, options=options)
            self.assertEqual(recent["data"]["workspaces"][0]["root"], os.path.realpath(root))
            self.assertEqual(recent["data"]["configPath"], os.path.realpath(config))

            scan = handle_workspace_request(
                "POST",
                "/api/workspace/scan",
                {"workspaceId": workspace_id_for_root(root)},
                options=options,
            )
            self.assertTrue(scan["ok"])
            self.assertEqual(scan["data"]["indexedFiles"], 2)
            self.assertGreaterEqual(scan["data"]["durationMs"], 0)

            mismatch = handle_workspace_request(
                "POST",
                "/api/workspace/scan",
                {"root": root, "workspaceId": "bad-id"},
                options=options,
            )
            self.assertEqual(mismatch["error"]["code"], "BAD_REQUEST")
            missing = handle_workspace_request(
                "POST", "/api/workspace/scan", {"workspaceId": "missing"}, options=options
            )
            self.assertEqual(missing["error"]["code"], "NOT_FOUND")
            invalid_root = handle_workspace_request(
                "POST", "/api/workspace/open", {"root": "/etc"}, options=options
            )
            self.assertEqual(invalid_root["error"]["code"], "ROOT_NOT_ALLOWED")
            self.assertEqual(WORKSPACE_ROUTES, tuple(
                route for route in WORKSPACE_ROUTES
            ))

    def test_vscode_open_default_dry_run(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = build_fixture(tmp)
            target = os.path.join(root, "src", "pkg", "config", "params.yaml")
            options = {"allowedRoots": [root], "vscodeExecutable": "true"}
            response = handle_vscode_request(
                "POST",
                "/api/vscode/open",
                {"path": target, "line": 3},
                options=options,
            )
            self.assertTrue(response["ok"])
            data = response["data"]
            self.assertTrue(data["dryRun"])
            self.assertFalse(data["opened"])
            self.assertEqual(data["line"], 3)
            self.assertEqual(data["column"], 1)
            self.assertEqual(data["command"][1:3], ["-g", f"{os.path.realpath(target)}:3:1"])
            self.assertIn("-g", data["displayCommand"])

            bad = handle_vscode_request(
                "POST",
                "/api/vscode/open",
                {"path": target, "line": 0},
                options=options,
            )
            self.assertEqual(bad["error"]["code"], "BAD_REQUEST")

    def test_vscode_dry_run_never_looks_up_editor(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = build_fixture(tmp)
            target = os.path.join(root, "src", "pkg", "config", "params.yaml")
            with mock.patch.object(
                vscode_routes,
                "_find_editor",
                side_effect=AgentError("VSCODE_NOT_FOUND", "no editor installed"),
            ):
                dry = handle_vscode_request(
                    "POST",
                    "/api/vscode/open",
                    {"path": target, "line": 3},
                    options={"allowedRoots": [root]},
                )
            self.assertTrue(dry["ok"])
            self.assertFalse(dry["data"]["opened"])
            self.assertEqual(dry["data"]["command"][1], "-g")

            with mock.patch.object(
                vscode_routes, "_find_editor", return_value="/usr/bin/code"
            ) as finder, mock.patch.object(vscode_routes.subprocess, "Popen") as popen:
                real = handle_vscode_request(
                    "POST",
                    "/api/vscode/open",
                    {"path": target, "line": 3, "dryRun": False},
                    options={"allowedRoots": [root]},
                )
            self.assertTrue(real["ok"])
            self.assertEqual(real["data"]["command"][0], "/usr/bin/code")
            self.assertTrue(real["data"]["opened"])
            finder.assert_called_once()
            popen.assert_called_once()

    def test_server_token_envelope_and_loopback_bind(self) -> None:
        self.assertEqual((HOST, PORT), ("127.0.0.1", 8787))
        with tempfile.TemporaryDirectory() as tmp:
            root = build_fixture(tmp)
            agent = RosuiAgent([root], "token", workspaces_path=os.path.join(tmp, "ws.json"))
            headers = FakeHeaders({"X-Rosui-Token": "token"})
            status, envelope = agent.dispatch("GET", "/api/health", headers)
            self.assertEqual(status, 200)
            self.assertEqual(set(envelope), {"ok", "data"})
            self.assertEqual(envelope["data"]["protocol"], 1)
            self.assertEqual(envelope["data"]["mode"], "m1")
            self.assertTrue(envelope["data"]["dryRunOnly"])
            self.assertEqual(envelope["data"]["allowedRoots"], [os.path.realpath(root)])

            status, envelope = agent.dispatch("GET", "/api/health", FakeHeaders({}))
            self.assertEqual(status, 401)
            self.assertEqual(envelope["error"]["code"], "UNAUTHORIZED")
            self.assertNotIn("data", envelope)

            server = create_server(agent, host="127.0.0.1", port=0)
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                port = server.server_address[1]
                url = f"http://127.0.0.1:{port}/api/health"
                request = urllib.request.Request(url, headers={"X-Rosui-Token": "token"})
                with urllib.request.urlopen(request, timeout=3) as response:
                    self.assertEqual(response.headers.get_content_type(), "application/json")
                    self.assertEqual(response.status, 200)
                    payload = json.loads(response.read().decode("utf-8"))
                    self.assertTrue(payload["ok"])
                bad_request = urllib.request.Request(url, data=b"[]", method="POST", headers={
                    "X-Rosui-Token": "token",
                    "Content-Type": "application/json",
                })
                with self.assertRaises(urllib.error.HTTPError) as ctx:
                    urllib.request.urlopen(bad_request, timeout=3)
                self.assertEqual(ctx.exception.code, 400)
                self.assertEqual(json.loads(ctx.exception.read().decode("utf-8")), {
                    "ok": False,
                    "error": {
                        "code": "BAD_REQUEST",
                        "message": "request body must be a JSON object",
                    },
                })
            finally:
                server.shutdown()
                server.server_close()
                thread.join(timeout=2)


class HttpFramingTest(unittest.TestCase):
    """Cover HTTP framing hardening on an ephemeral loopback socket only."""

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = build_fixture(self.tmp.name)
        self.agent = RosuiAgent([self.root], "token")
        self.server = create_server(self.agent, port=0)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.addCleanup(self._stop_server)
        self.port = self.server.server_address[1]

    def _stop_server(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=3)

    def _request(
        self,
        body: bytes,
        headers: dict[str, str],
    ) -> tuple[dict[str, Any], bool]:
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=3)
        try:
            connection.request("POST", "/api/workspace/scan", body=body, headers=headers)
            response = connection.getresponse()
            payload = json.loads(response.read().decode("utf-8"))
            return payload, response.will_close
        finally:
            connection.close()

    def _headers(self, length: object) -> dict[str, str]:
        return {
            "X-Rosui-Token": "token",
            "Content-Type": "application/json",
            "Content-Length": str(length),
        }

    def test_invalid_and_short_and_oversize_content_length(self) -> None:
        for length in ("abc", "-1", str(1024 * 1024 + 1)):
            with self.subTest(length=length):
                payload, will_close = self._request(b"{}", self._headers(length))
                self.assertEqual(payload["error"]["code"], "BAD_REQUEST")
                self.assertTrue(will_close)

        payload, will_close = self._request(b"{}", self._headers(10))
        self.assertEqual(payload["error"]["code"], "BAD_REQUEST")
        self.assertIn("body", payload["error"]["message"])
        self.assertTrue(will_close)

    def test_chunked_request_is_rejected_without_poisoning_next_request(self) -> None:
        headers = self._headers(0)
        headers["Transfer-Encoding"] = "chunked"
        payload, will_close = self._request(b"3\r\n{}", headers)
        self.assertEqual(payload["error"]["code"], "BAD_REQUEST")
        self.assertIn("Transfer-Encoding", payload["error"]["message"])
        self.assertTrue(will_close)

    def test_dispatch_does_not_leak_absolute_paths(self) -> None:
        secret_path = os.path.join(self.tmp.name, "secret-root")
        with mock.patch.object(
            RosuiAgent,
            "_log_internal_error",
        ) as log_error:
            with mock.patch(
                "rosui_agent.server.workspace_routes.handle_workspace_request",
                side_effect=ValueError(f"boom at {secret_path}"),
            ):
                payload, _ = self._request(b"{}", self._headers(2))
        self.assertEqual(payload["error"]["code"], "BAD_REQUEST")
        self.assertNotIn("detail", payload["error"])
        self.assertNotIn(secret_path, json.dumps(payload, ensure_ascii=False))
        log_error.assert_called_once()

    def test_short_body_times_out_without_long_listener(self) -> None:
        self.assertEqual(_SOCKET_TIMEOUT_SECONDS, 15.0)
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=3)
        connection.putrequest("POST", "/api/workspace/scan", skip_host=False)
        connection.putheader("Content-Length", "10")
        connection.putheader("X-Rosui-Token", "token")
        connection.putheader("Content-Type", "application/json")
        connection.endheaders(message_body=b"{}")
        try:
            response = connection.getresponse()
            payload = json.loads(response.read().decode("utf-8"))
            self.assertEqual(payload["error"]["code"], "BAD_REQUEST")
            self.assertIn("body", payload["error"]["message"])
            self.assertTrue(response.will_close)
        finally:
            connection.close()


class DispatchRouteTest(unittest.TestCase):
    """Exercise the real RosuiAgent entry point, not individual handle_* calls."""

    def test_dispatch_health_token_fail_closed(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = build_fixture(tmp)
            agent = RosuiAgent([root], "secret")
            status, envelope = agent.dispatch(
                "GET", "/api/health", FakeHeaders({"X-Rosui-Token": "secret"})
            )
            self.assertEqual(status, 200)
            self.assertTrue(envelope["ok"])
            self.assertEqual(envelope["data"]["allowedRoots"], [os.path.realpath(root)])

            status, envelope = agent.dispatch("GET", "/api/health", FakeHeaders({}))
            self.assertEqual((status, envelope["error"]["code"]), (401, "UNAUTHORIZED"))
            status, envelope = agent.dispatch(
                "GET", "/api/health", FakeHeaders({"X-Rosui-Token": "wrong"})
            )
            self.assertEqual((status, envelope["error"]["code"]), (401, "UNAUTHORIZED"))
            # Token validation runs before dispatch for business routes too.
            status, envelope = agent.dispatch(
                "POST", "/api/workspace/scan", FakeHeaders({}), {"root": root}
            )
            self.assertEqual((status, envelope["error"]["code"]), (401, "UNAUTHORIZED"))

    def test_dispatch_business_routes_hit_handlers(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = build_fixture(tmp)
            agent = RosuiAgent(
                [root], "secret", workspaces_path=os.path.join(tmp, "ws.json")
            )
            headers = FakeHeaders({"X-Rosui-Token": "secret"})

            status, envelope = agent.dispatch(
                "POST", "/api/workspace/scan", headers, {"root": root}
            )
            self.assertEqual(status, 200)
            self.assertTrue(envelope["ok"])
            self.assertEqual(envelope["data"]["root"], os.path.realpath(root))
            self.assertEqual(envelope["data"]["indexedFiles"], 2)
            self.assertNotIn("error", envelope)

            # A wrong method on a known path must not be mistaken for a hit.
            status, envelope = agent.dispatch("GET", "/api/workspace/scan", headers)
            self.assertEqual((status, envelope["error"]["code"]), (404, "NOT_FOUND"))

    def test_dispatch_unknown_route_is_not_found(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            agent = RosuiAgent([build_fixture(tmp)], "secret")
            headers = FakeHeaders({"X-Rosui-Token": "secret"})
            status, envelope = agent.dispatch("GET", "/api/does-not-exist", headers)
            self.assertEqual((status, envelope["error"]["code"]), (404, "NOT_FOUND"))
            self.assertFalse(envelope["ok"])


if __name__ == "__main__":
    unittest.main()
