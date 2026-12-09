"""Loopback-only JSON HTTP server for the read-only workspace agent."""

from __future__ import annotations

import importlib.util
import json
import os
import socket
import sys
import threading
import uuid
from argparse import ArgumentParser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Optional

_HERE = os.path.dirname(os.path.abspath(__file__))
if __package__ in (None, ""):
    # Allow `python3 services/rosui-agent/server.py --help` from the repo root
    # without renaming the hyphenated package directory or adding dependencies.
    sys.path.insert(0, os.path.dirname(_HERE))
    _package_name = f"rosui_agent_direct_{uuid.uuid4().hex}"
    _spec = importlib.util.spec_from_file_location(
        _package_name,
        os.path.join(_HERE, "__init__.py"),
        submodule_search_locations=[_HERE],
    )
    if _spec is None or _spec.loader is None:  # pragma: no cover - unexpected
        raise RuntimeError("cannot bootstrap rosui_agent package")
    _package = importlib.util.module_from_spec(_spec)
    sys.modules[_package_name] = _package
    _spec.loader.exec_module(_package)
    sys.modules["rosui_agent"] = _package
    __package__ = _package_name

from . import __version__
from .api import (
    execution_routes,
    param_write_routes,
    project_routes,
    v3_routes,
    vscode_routes,
    workspace_routes,
)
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
_SOCKET_TIMEOUT_SECONDS = 15.0
_BODY_READ_TIMEOUT_SECONDS = 1.0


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
            if route in param_write_routes.PARAM_WRITE_ROUTES:
                return _status(param_write_routes.handle_param_write_request(
                    method, path, body, options=self.options
                ))
            if route in execution_routes.EXECUTION_ROUTES:
                return _status(execution_routes.handle_execution_request(
                    method, path, body, options=self.options
                ))
            if route in v3_routes.V3_ROUTES:
                return _status(v3_routes.handle_v3_request(
                    method, path, body, options=self.options
                ))
            raise AgentError("NOT_FOUND", "unknown API route")
        except AgentError as exc:
            return exc.status, exc.to_envelope()
        except (OSError, ValueError, TypeError) as exc:
            RosuiAgent._log_internal_error(exc)
            return 400, error_envelope("BAD_REQUEST", "invalid request")

    def health(self) -> dict[str, Any]:
        return workspace_routes.health_data(self.allowed_roots, __version__)

    @staticmethod
    def _log_internal_error(exc: BaseException) -> None:
        """Keep internal exception details server-side only."""
        print(f"rosui-agent internal error: {type(exc).__name__}", file=sys.stderr)


class AgentHTTPRequestHandler(BaseHTTPRequestHandler):
    server_version = "RosuiAgent/1"
    protocol_version = "HTTP/1.1"
    agent: RosuiAgent

    def setup(self) -> None:
        super().setup()
        self.connection.settimeout(_SOCKET_TIMEOUT_SECONDS)

    def do_GET(self) -> None:
        if self.headers.get("Transfer-Encoding", "").strip().lower():
            self._send(
                400,
                error_envelope("BAD_REQUEST", "Transfer-Encoding is not supported"),
                close_connection=True,
            )
            return
        self._handle_json(None)

    def do_OPTIONS(self) -> None:
        path = self.path.split("?", 1)[0]
        if path.startswith("/api/"):
            self._send(
                400,
                error_envelope(
                    "BAD_REQUEST",
                    "OPTIONS is not supported; use GET or POST with JSON",
                ),
                close_connection=True,
            )
            return
        self.send_error(404, "Not Found")
        self.close_connection = True

    def do_POST(self) -> None:
        try:
            if self.headers.get("Transfer-Encoding", "").strip().lower():
                raise AgentError(
                    "BAD_REQUEST", "Transfer-Encoding is not supported"
                )
            body = self._read_body()
        except AgentError as exc:
            self._send(exc.status, exc.to_envelope(), close_connection=True)
            return
        except (OSError, socket.timeout) as exc:
            RosuiAgent._log_internal_error(exc)
            self._send(
                400,
                error_envelope("BAD_REQUEST", "invalid request"),
                close_connection=True,
            )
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
        except (OSError, ValueError, TypeError, socket.timeout) as exc:
            RosuiAgent._log_internal_error(exc)
            status, envelope = 400, error_envelope("BAD_REQUEST", "invalid request")
        self._send(status, envelope)

    def _read_body(self) -> Optional[dict[str, Any]]:
        if self.headers.get("Transfer-Encoding", "").strip().lower():
            raise AgentError("BAD_REQUEST", "Transfer-Encoding is not supported")
        raw_length = self.headers.get("Content-Length", "0")
        try:
            length = int(raw_length)
        except (TypeError, ValueError) as exc:
            raise AgentError("BAD_REQUEST", "invalid Content-Length") from exc
        if length < 0 or length > _MAX_BODY:
            raise AgentError("BAD_REQUEST", "request body is too large")
        if length == 0:
            return None
        previous_timeout = self.connection.gettimeout()
        try:
            self.connection.settimeout(_BODY_READ_TIMEOUT_SECONDS)
            raw = self.rfile.read(length)
        except (OSError, socket.timeout) as exc:
            raise AgentError("BAD_REQUEST", "failed to read request body") from exc
        finally:
            self.connection.settimeout(previous_timeout)
        if len(raw) != length:
            raise AgentError("BAD_REQUEST", "incomplete request body")
        try:
            value = json.loads(raw.decode("utf-8"))
        except (UnicodeError, ValueError) as exc:
            raise AgentError("BAD_REQUEST", "request body must be valid JSON") from exc
        if not isinstance(value, dict):
            raise AgentError("BAD_REQUEST", "request body must be a JSON object")
        return value

    def _send(
        self,
        status: int,
        envelope: dict[str, Any],
        *,
        close_connection: bool = False,
    ) -> None:
        payload = json.dumps(
            envelope, ensure_ascii=False, allow_nan=False, separators=(",", ":")
        ).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        if close_connection:
            self.send_header("Connection", "close")
            self.close_connection = True
        self.end_headers()
        try:
            self.wfile.write(payload)
        except (BrokenPipeError, ConnectionResetError, socket.timeout):
            return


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
    raise SystemExit(main())
