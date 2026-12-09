"""Process registry with starttime-guarded process-group reclamation.

Every child is launched with ``start_new_session=True`` so its PGID equals its
PID.  A stop is performed only after the current ``/proc/<pid>/stat`` starttime
matches the value captured at launch; this prevents an unrelated process that
reused the PID from being killed.
"""

from __future__ import annotations

import os
import signal
import subprocess
import uuid
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone
from threading import Lock, Thread
from typing import Any, Callable, Optional

from ..security import AgentError, canonical_path

PopenFactory = Callable[..., subprocess.Popen[bytes]]

# Explicit inheritance allowlist plus ROS workspace prefixes.  Anything not
# matched here (notably LD_PRELOAD, PYTHONPATH and PYTHONHOME) never reaches a
# child process unless supplied explicitly by the execution plan's env.
CHILD_ENV_ALLOWLIST = (
    "PATH",
    "HOME",
    "LANG",
    "LC_ALL",
    "LC_CTYPE",
    "TERM",
    "ROS_LOG_DIR",
    "ROS_DOMAIN_ID",
    "ROS_LOCALHOST_ONLY",
    "RMW_IMPLEMENTATION",
)
CHILD_ENV_PREFIXES = ("ROS_", "AMENT_", "COLCON_", "RMW_", "GAZEBO_")
CHILD_ENV_DENYLIST = ("LD_PRELOAD", "PYTHONPATH", "PYTHONHOME")
DEFAULT_MAX_RUNNING = 8
LOG_BUFFER_LIMIT = 2000
MAX_LOG_LINE_BYTES = 8192
LOG_READ_CHUNK_BYTES = 8192
MAX_REGISTRY_RECORDS = 128
_LOG_TRUNCATION_MARKER = "...[truncated]"


def _child_environment(plan_env: dict[str, str]) -> dict[str, str]:
    """Inherit explicitly allowed variables, then apply plan overrides."""
    inherited: dict[str, str] = {}
    for name, value in os.environ.items():
        if name in CHILD_ENV_DENYLIST:
            continue
        if name in CHILD_ENV_ALLOWLIST or name.startswith(CHILD_ENV_PREFIXES):
            inherited[name] = value
    inherited.update(plan_env)
    return inherited


def read_starttime(pid: int) -> Optional[int]:
    """Return field 22 (starttime) from ``/proc/<pid>/stat``, or ``None``."""
    try:
        with open(f"/proc/{pid}/stat", "r", encoding="utf-8") as handle:
            stat = handle.read()
    except (OSError, ValueError):
        return None
    # ``comm`` is parenthesised and may itself contain spaces/parentheses;
    # the last ')' is the reliable separator before numeric fields.
    close = stat.rfind(")")
    if close < 0:
        return None
    fields = stat[close + 2 :].split()
    # After ')' the first token is state (field 3); starttime is field 22.
    if len(fields) < 20:
        return None
    try:
        return int(fields[19])
    except ValueError:
        return None


def _started_at() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _truncate_log_line(text: str) -> tuple[str, bool]:
    """Cap one log line at MAX_LOG_LINE_BYTES (UTF-8), marking truncation."""
    encoded = text.encode("utf-8", errors="replace")
    if len(encoded) <= MAX_LOG_LINE_BYTES:
        return text, False
    marker = _LOG_TRUNCATION_MARKER.encode("utf-8")
    keep = max(0, MAX_LOG_LINE_BYTES - len(marker))
    # Decode with errors="ignore" so a multibyte character is never cut in half.
    trimmed = encoded[:keep].decode("utf-8", errors="ignore")
    return trimmed + _LOG_TRUNCATION_MARKER, True


@dataclass
class ProcessRecord:
    processId: str
    templateId: str
    argv: list[str]
    cwd: str
    pid: int
    starttime: Optional[int]
    startedAt: str
    popen: subprocess.Popen[bytes]
    logs: deque[dict[str, Any]] = field(default_factory=lambda: deque(maxlen=LOG_BUFFER_LIMIT))
    nextSeq: int = 1
    truncated: bool = False
    exitCode: Optional[int] = None
    _lock: Lock = field(default_factory=Lock, repr=False)

    def append_log(self, stream: str, text: str, at: str, *, truncated: bool = False) -> None:
        text, line_truncated = _truncate_log_line(text)
        with self._lock:
            if len(self.logs) == self.logs.maxlen or line_truncated or truncated:
                self.truncated = True
            self.logs.append({"seq": self.nextSeq, "stream": stream, "text": text, "at": at})
            self.nextSeq += 1

    def log_snapshot(self, after: int) -> dict[str, Any]:
        with self._lock:
            lines = [line for line in self.logs if line["seq"] > after]
            next_seq = self.nextSeq
            truncated = self.truncated
        code = self.popen.poll()
        if code is not None:
            self.exitCode = code
        return {
            "lines": lines,
            "nextSeq": next_seq,
            "running": code is None,
            "exitCode": code,
            "truncated": truncated,
        }

    def to_dto(self) -> dict[str, Any]:
        code = self.popen.poll()
        if code is not None:
            self.exitCode = code
        return {
            "processId": self.processId,
            "templateId": self.templateId,
            "argv": list(self.argv),
            "cwd": self.cwd,
            "pid": self.pid,
            "startedAt": self.startedAt,
            "running": code is None,
            "exitCode": code,
        }


class ProcessRegistry:
    """In-memory registry; deliberately not persisted across agent restarts."""

    def __init__(
        self,
        *,
        popen_factory: Optional[PopenFactory] = None,
        now: Optional[Callable[[], str]] = None,
        max_running: int = DEFAULT_MAX_RUNNING,
        max_records: int = MAX_REGISTRY_RECORDS,
    ) -> None:
        self._processes: dict[str, ProcessRecord] = {}
        self._popen_factory: PopenFactory = popen_factory or subprocess.Popen
        self._now = now or _started_at
        self._max_running = max_running
        self._max_records = max_records

    def _evict_finished(self) -> None:
        """Drop oldest exited records only; running records are never evicted."""
        if self._max_records <= 0:
            return
        finished = [
            (record.startedAt, process_id)
            for process_id, record in self._processes.items()
            if record.popen.poll() is not None
        ]
        finished.sort(key=lambda item: item[0])
        excess = len(self._processes) - self._max_records
        for _, process_id in finished[:max(0, excess)]:
            self._processes.pop(process_id, None)

    def start(
        self,
        template_id: str,
        argv: list[str],
        cwd: str,
        env: dict[str, str],
    ) -> dict[str, Any]:
        canonical_cwd = canonical_path(cwd)
        argv_list = list(argv)

        # Refuse duplicate launches of the same command in the same directory.
        if any(
            record.popen.poll() is None
            and record.argv == argv_list
            and record.cwd == canonical_cwd
            for record in self._processes.values()
        ):
            raise AgentError(
                "WRITE_DISABLED",
                "a process with the same argv and cwd is already running",
            )

        running = sum(record.popen.poll() is None for record in self._processes.values())
        if running >= self._max_running:
            raise AgentError(
                "WRITE_DISABLED",
                f"running process limit reached ({self._max_running})",
            )

        child_env = _child_environment(env)
        popen = self._popen_factory(
            argv_list,
            cwd=canonical_cwd,
            env=child_env,
            close_fds=True,
            start_new_session=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
        )
        pid = int(popen.pid)
        record = ProcessRecord(
            processId=uuid.uuid4().hex[:16],
            templateId=template_id,
            argv=list(argv_list),
            cwd=canonical_cwd,
            pid=pid,
            starttime=read_starttime(pid),
            startedAt=self._now(),
            popen=popen,
        )
        self._processes[record.processId] = record
        self._evict_finished()
        Thread(
            target=self._collect_logs,
            args=(record,),
            name=f"rosui-logs-{record.processId}",
            daemon=True,
        ).start()
        return {
            "processId": record.processId,
            "templateId": record.templateId,
            "argv": list(record.argv),
            "cwd": record.cwd,
            "pid": record.pid,
            "startedAt": record.startedAt,
        }

    def logs(self, process_id: Any, after: int = 0) -> dict[str, Any]:
        """Return buffered log lines with seq greater than *after*."""
        if not isinstance(process_id, str) or not process_id:
            raise AgentError("BAD_REQUEST", "processId must be a non-empty string")
        if isinstance(after, bool) or not isinstance(after, int) or after < 0:
            raise AgentError("BAD_REQUEST", "after must be a non-negative integer")
        record = self._processes.get(process_id)
        if record is None:
            raise AgentError("NOT_FOUND", "processId was not found")
        return record.log_snapshot(after)

    def _collect_logs(self, record: ProcessRecord) -> None:
        """Drain the child's merged stdout/stderr into its ring buffer."""
        stream = getattr(record.popen, "stdout", None)
        if stream is None:
            return
        # ``BufferedReader.read(size)`` waits for a full chunk or EOF; a live
        # child would therefore have no visible logs. ``read1`` returns as soon
        # as any buffered bytes are available; use ``os.read`` on a raw stream
        # before falling back to ``read`` for stream-like fakes.
        read_chunk = getattr(stream, "read1", None)
        if read_chunk is None:
            file_descriptor = getattr(stream, "fileno", None)
            if callable(file_descriptor):
                try:
                    fd = file_descriptor()
                    os.read(fd, 0)
                    read_chunk = lambda size: os.read(fd, size)
                except (AttributeError, OSError, TypeError, ValueError):
                    read_chunk = getattr(stream, "read", None)
            else:
                read_chunk = getattr(stream, "read", None)
        if read_chunk is None:
            return
        try:
            # Read at most one chunk at a time and split lines here so a single
            # unterminated huge line never accumulates more than one chunk.
            cutoff = MAX_LOG_LINE_BYTES - len(_LOG_TRUNCATION_MARKER.encode("utf-8"))
            partial = bytearray()
            line_too_long = False
            while True:
                chunk = read_chunk(LOG_READ_CHUNK_BYTES)
                if not chunk:
                    break
                if isinstance(chunk, str):
                    chunk = chunk.encode("utf-8", errors="replace")
                start = 0
                while start < len(chunk):
                    newline = chunk.find(b"\n", start)
                    end = len(chunk) if newline < 0 else newline
                    piece = chunk[start:end]
                    if piece:
                        if line_too_long:
                            # Discard the rest of an already truncated line.
                            pass
                        elif len(partial) + len(piece) > MAX_LOG_LINE_BYTES:
                            room = max(0, cutoff - len(partial))
                            partial.extend(piece[:room])
                            del partial[cutoff:]
                            line_too_long = True
                        else:
                            partial.extend(piece)
                    if newline < 0:
                        break
                    if line_too_long:
                        text = (
                            bytes(partial).decode("utf-8", errors="ignore") + _LOG_TRUNCATION_MARKER
                        )
                        record.append_log("stdout", text, self._now(), truncated=True)
                    else:
                        text = bytes(partial).decode("utf-8", errors="replace")
                        record.append_log("stdout", text.rstrip("\r"), self._now())
                    partial.clear()
                    line_too_long = False
                    start = newline + 1
            if partial or line_too_long:
                if line_too_long:
                    text = bytes(partial).decode("utf-8", errors="ignore") + _LOG_TRUNCATION_MARKER
                    record.append_log("stdout", text, self._now(), truncated=True)
                else:
                    text = bytes(partial).decode("utf-8", errors="replace")
                    record.append_log("stdout", text.rstrip("\r"), self._now())
        except (OSError, ValueError):
            pass
        finally:
            try:
                stream.close()
            except (OSError, ValueError):
                pass
        code = record.popen.poll()
        if code is None:
            try:
                code = record.popen.wait()
            except (OSError, ValueError):
                code = None
        if code is not None:
            record.exitCode = code

    def stop(self, process_id: Any) -> dict[str, Any]:
        if not isinstance(process_id, str) or not process_id:
            raise AgentError("BAD_REQUEST", "processId must be a non-empty string")
        record = self._processes.get(process_id)
        if record is None:
            raise AgentError("NOT_FOUND", "processId was not found")

        current = record.popen.poll()
        if current is not None:
            record.exitCode = current
            return {
                "processId": process_id,
                "stopped": True,
                "exitCode": current,
            }

        # Never signal a PID whose identity changed since launch.
        if not self._identity_matches(record):
            record.exitCode = None
            return {
                "processId": process_id,
                "stopped": False,
                "exitCode": -1,
            }

        self._signal_group(record.pid, signal.SIGTERM)
        try:
            code = record.popen.wait(timeout=5)
        except subprocess.TimeoutExpired:
            if self._identity_matches(record):
                self._signal_group(record.pid, signal.SIGKILL)
            try:
                code = record.popen.wait(timeout=5)
            except subprocess.TimeoutExpired:
                code = record.popen.poll()
        record.exitCode = code
        return {
            "processId": process_id,
            "stopped": code is not None,
            "exitCode": code if code is not None else -1,
        }

    def list(self) -> list[dict[str, Any]]:
        return [record.to_dto() for record in self._processes.values()]

    def _identity_matches(self, record: ProcessRecord) -> bool:
        observed = read_starttime(record.pid)
        return observed is not None and observed == record.starttime

    @staticmethod
    def _signal_group(pid: int, sig: int) -> None:
        try:
            os.killpg(pid, sig)
        except (ProcessLookupError, PermissionError):
            pass


default_registry = ProcessRegistry()
