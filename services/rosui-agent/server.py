"""Loopback-only JSON HTTP server for the read-only workspace agent."""

from __future__ import annotations

import json
import os
import sys
import threading
from argparse import ArgumentParser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Optional

from . import __version__
from .api import project_routes, vscode_routes, workspace_routes
from .security import (
    AgentError,
    check_token,
    error_envelope,
    normalize_roots,
    ok_envelope,
)

HOST = "127.0.0.1"
PORT = 8787
_MAX_BODY = 1024 * 1024


class RosuiAgent:
    """Configuration and route dispatch shared with unit tests."""

    def __init__(
        self,
        allowed_roots: list[str] | tuple[str, ...],
        token: Optional[str] = None,
        *,
        workspaces_path: Optional[str] = None,
        project_base: Optional[str] = None,
        vscode_executable: Optional[str] = None,
    ) -> None:
        if not isinstance(token, str) or not token.strip():
            raise AgentError("UNAUTHORIZED", "agent token is required")
        self.allowed_roots = normalize_roots(allowed_roots)
        self.token = token
        self.options: dict[str, Any] = {
            "allowedRoots": list(self.allowed_roots),
            "workspacesPath": workspaces_path,
            "projectBase": project_base,
            "vscodeExecutable": vscode_executable,
        }

    def dispatch(
        self,
        method: str,
        path: str,
        headers: object,
        body: Optional[dict[str, Any]] = None,
    ) -> tuple[int, dict[str, Any]]:
        try:
            check_token(headers, self.token)
            # Route tables and every handle_* dispatcher key on
            # "METHOD /api/...", not on the bare URL path.
            route = f"{method.upper()} {path}"
            if route == "GET /api/health":
                if body is not None:
                    raise AgentError("BAD_REQUEST", "health takes no body")
                return 200, ok_envelope(
                    workspace_routes.health_data(self.allowed_roots, __version__)
                )
            if route in workspace_routes.WORKSPACE_ROUTES:
                return _status(workspace_routes.handle_workspace_request(
                    method, path, body, options=self.options
                ))
            if route in vscode_routes.VSCODE_ROUTES:
                return _status(vscode_routes.handle_vscode_request(
                    method, path, body, options=self.options
                ))
            if route in project_routes.PROJECT_ROUTES:
                return _status(project_routes.handle_project_request(
                    method, path, body, options=self.options
                ))
            raise AgentError("NOT_FOUND", "unknown API route")
        except AgentError as exc:
            return exc.status, exc.to_envelope()
        except (OSError, ValueError, TypeError) as exc:
            return 400, error_envelope("BAD_REQUEST", "invalid request", str(exc))

    def health(self) -> dict[str, Any]:
        return workspace_routes.health_data(self.allowed_roots, __version__)


class AgentHTTPRequestHandler(BaseHTTPRequestHandler):
    server_version = "RosuiAgent/1"
    protocol_version = "HTTP/1.1"
    agent: RosuiAgent

    def do_GET(self) -> None:
        self._handle_json(None)

    def do_POST(self) -> None:
        try:
            body = self._read_body()
        except AgentError as exc:
            self._send(exc.status, exc.to_envelope())
            return
        self._handle_json(body)

    def log_message(self, fmt: str, *args: Any) -> None:
        return

    def _handle_json(self, body: Optional[dict[str, Any]]) -> None:
        try:
            content_type = self.headers.get("Content-Type", "")
            if body is None:
                if content_type:
                    raise AgentError(
                        "BAD_REQUEST", "GET requests must not carry Content-Type"
                    )
            else:
                if content_type.split(";", 1)[0].strip().lower() != "application/json":
                    raise AgentError("BAD_REQUEST", "Content-Type must be application/json")
            status, envelope = self.agent.dispatch(
                self.command, self.path.split("?", 1)[0], self.headers, body
            )
        except AgentError as exc:
            status, envelope = exc.status, exc.to_envelope()
        except (OSError, ValueError, TypeError) as exc:
            status, envelope = 400, error_envelope("BAD_REQUEST", "invalid request", str(exc))
        self._send(status, envelope)

    def _read_body(self) -> Optional[dict[str, Any]]:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except (TypeError, ValueError) as exc:
            raise AgentError("BAD_REQUEST", "invalid Content-Length") from exc
        if length < 0 or length > _MAX_BODY:
            raise AgentError("BAD_REQUEST", "request body is too large")
        raw = self.rfile.read(length) if length else b""
        if not raw:
            return None
        try:
            value = json.loads(raw.decode("utf-8"))
        except (UnicodeError, ValueError) as exc:
            raise AgentError("BAD_REQUEST", "request body must be valid JSON") from exc
        if not isinstance(value, dict):
            raise AgentError("BAD_REQUEST", "request body must be a JSON object")
        return value

    def _send(self, status: int, envelope: dict[str, Any]) -> None:
        payload = json.dumps(
            envelope, ensure_ascii=False, allow_nan=False, separators=(",", ":")
        ).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)


def create_server(
    agent: RosuiAgent,
    *,
    host: str = HOST,
    port: int = PORT,
) -> ThreadingHTTPServer:
    """Bind a loopback server; tests pass port=0 for an ephemeral socket."""
    if host not in {"127.0.0.1", "localhost", "::1"}:
        raise AgentError("BAD_REQUEST", "agent may only bind loopback")
    handler = type(
        "BoundAgentHTTPRequestHandler",
        (AgentHTTPRequestHandler,),
        {"agent": agent},
    )
    server = ThreadingHTTPServer((host, port), handler)
    server.daemon_threads = True
    return server


def _status(envelope: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    if envelope.get("ok") is True:
        return 200, envelope
    error = envelope.get("error")
    code = error.get("code") if isinstance(error, dict) else "BAD_REQUEST"
    from .security import HTTP_STATUS

    return HTTP_STATUS.get(code, 400) if isinstance(code, str) else 400, envelope


def main(argv: Optional[list[str]] = None) -> int:
    parser = ArgumentParser(description="read-only ROSUI workspace agent")
    parser.add_argument("--allowed-root", action="append", default=[])
    parser.add_argument("--host", default=HOST)
    parser.add_argument("--port", type=int, default=PORT)
    parser.add_argument("--token", default=os.environ.get("ROSUI_AGENT_TOKEN"))
    parser.add_argument("--workspaces-path")
    parser.add_argument("--project-base")
    parser.add_argument("--vscode-executable")
    args = parser.parse_args(argv)
    if not isinstance(args.token, str) or not args.token.strip():
        print(
            "ROSUI agent token is required: pass --token or set ROSUI_AGENT_TOKEN",
            file=sys.stderr,
        )
        return 2
    roots = args.allowed_root or [os.getcwd()]
    agent = RosuiAgent(
        roots,
        args.token,
        workspaces_path=args.workspaces_path,
        project_base=args.project_base,
        vscode_executable=args.vscode_executable,
    )
    server = create_server(agent, host=args.host, port=args.port)
    try:
        server.serve_forever(poll_interval=0.25)
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
