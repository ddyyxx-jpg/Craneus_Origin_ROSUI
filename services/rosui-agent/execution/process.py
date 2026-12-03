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
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Callable, Optional

from ..security import AgentError, canonical_path

PopenFactory = Callable[..., subprocess.Popen[bytes]]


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
    exitCode: Optional[int] = None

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
    ) -> None:
        self._processes: dict[str, ProcessRecord] = {}
        self._popen_factory: PopenFactory = popen_factory or subprocess.Popen
        self._now = now or _started_at

    def start(
        self,
        template_id: str,
        argv: list[str],
        cwd: str,
        env: dict[str, str],
    ) -> dict[str, Any]:
        child_env = dict(os.environ)
        child_env.update(env)
        popen = self._popen_factory(
            list(argv),
            cwd=canonical_path(cwd),
            env=child_env,
            close_fds=True,
            start_new_session=True,
        )
        pid = int(popen.pid)
        record = ProcessRecord(
            processId=uuid.uuid4().hex[:16],
            templateId=template_id,
            argv=list(argv),
            cwd=canonical_path(cwd),
            pid=pid,
            starttime=read_starttime(pid),
            startedAt=self._now(),
            popen=popen,
        )
        self._processes[record.processId] = record
        return {
            "processId": record.processId,
            "templateId": record.templateId,
            "argv": list(record.argv),
            "cwd": record.cwd,
            "pid": record.pid,
            "startedAt": record.startedAt,
        }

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
