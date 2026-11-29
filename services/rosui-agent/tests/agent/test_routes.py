"""HTTP envelope, token, workspace routes, VSCode dry-run and loopback bind."""

from __future__ import annotations

import json
import os
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

from _bootstrap import install

install()

from rosui_agent.api.vscode_routes import handle_vscode_request  # noqa: E402
from rosui_agent.api.workspace_routes import (  # noqa: E402
    WORKSPACE_ROUTES,
    handle_workspace_request,
)
from rosui_agent.security import workspace_id_for_root  # noqa: E402
from rosui_agent.server import HOST, PORT, RosuiAgent, create_server  # noqa: E402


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
