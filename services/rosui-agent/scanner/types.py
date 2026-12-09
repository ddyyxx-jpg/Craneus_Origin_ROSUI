"""JSON-serialisable DTOs shared by the scanner and param index."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass
class Diagnostic:
    id: str
    rule: str
    severity: str
    message: str
    file: str | None
    line: int | None
    column: int | None
    hint: str | None

    def to_json(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "rule": self.rule,
            "severity": self.severity,
            "message": self.message,
            "file": self.file,
            "line": self.line,
            "column": self.column,
            "hint": self.hint,
        }


@dataclass
class LaunchInfo:
    id: str
    path: str
    relativePath: str
    packageName: str | None
    kind: str
    size: int
    modifiedAt: str
    enabled: bool

    def to_json(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "path": self.path,
            "relativePath": self.relativePath,
            "packageName": self.packageName,
            "kind": self.kind,
            "size": self.size,
            "modifiedAt": self.modifiedAt,
            "enabled": self.enabled,
        }


@dataclass
class ParamFileInfo:
    id: str
    path: str
    relativePath: str
    packageName: str | None
    size: int
    modifiedAt: str
    parseStatus: str
    paramCount: int
    sourceIds: list[str] = field(default_factory=list)

    def to_json(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "path": self.path,
            "relativePath": self.relativePath,
            "packageName": self.packageName,
            "size": self.size,
            "modifiedAt": self.modifiedAt,
            "parseStatus": self.parseStatus,
            "paramCount": self.paramCount,
            "sourceIds": list(self.sourceIds),
        }


@dataclass
class ParamSourceRef:
    sourceId: str
    filePath: str
    relativePath: str
    line: int
    column: int
    keyPath: str
    group: str | None
    name: str
    valueType: str
    value: Any
    editableInVscode: bool

    def to_json(self) -> dict[str, Any]:
        return {
            "sourceId": self.sourceId,
            "filePath": self.filePath,
            "relativePath": self.relativePath,
            "line": self.line,
            "column": self.column,
            "keyPath": self.keyPath,
            "group": self.group,
            "name": self.name,
            "valueType": self.valueType,
            "value": self.value,
            "editableInVscode": self.editableInVscode,
        }


@dataclass
class DriverInfo:
    """One launch-declared ROS node (M3 / protocol 3)."""

    id: str
    name: str
    packageName: str
    executable: str
    launchFile: str
    enabled: bool
    sourcePath: str
    sourceLine: int
    reason: str | None = None

    def to_json(self) -> dict[str, Any]:
        data: dict[str, Any] = {
            "id": self.id,
            "name": self.name,
            "packageName": self.packageName,
            "executable": self.executable,
            "launchFile": self.launchFile,
            "enabled": self.enabled,
            "sourcePath": self.sourcePath,
            "sourceLine": self.sourceLine,
        }
        if self.reason is not None:
            data["reason"] = self.reason
        return data


@dataclass
class QoS:
    """Display/negotiation QoS tuple shared by topic endpoints."""

    reliability: str = ""
    durability: str = ""
    history: str = ""
    depth: int = 0

    def to_json(self) -> dict[str, Any]:
        return {
            "reliability": self.reliability,
            "durability": self.durability,
            "history": self.history,
            "depth": self.depth,
        }

    def known(self) -> bool:
        return any((self.reliability, self.durability, self.history, self.depth))


# Alternate spelling kept for callers that spell the acronym as a word.
QoSInfo = QoS


@dataclass
class TopicEndpoint:
    """A publisher or subscriber node attached to a topic."""

    node: str
    namespace: str
    gid: str

    def to_json(self) -> dict[str, Any]:
        return {"node": self.node, "namespace": self.namespace, "gid": self.gid}


@dataclass
class TopicInfo:
    """One topic with endpoints, QoS and compatibility warnings."""

    name: str
    messageType: str
    publishers: list[TopicEndpoint] = field(default_factory=list)
    subscribers: list[TopicEndpoint] = field(default_factory=list)
    qos: QoS = field(default_factory=QoS)
    compatible: bool = True
    warnings: list[str] = field(default_factory=list)
    # Parse-time details used to compute compatibility; intentionally omitted
    # from ``to_json`` so the wire DTO stays exactly as frozen in protocol 3.
    publisherCount: int | None = field(default=None, repr=False, compare=False)
    subscriberCount: int | None = field(default=None, repr=False, compare=False)
    publisherQos: list[QoS] = field(
        default_factory=list, repr=False, compare=False
    )
    subscriberQos: list[QoS] = field(
        default_factory=list, repr=False, compare=False
    )

    def to_json(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "messageType": self.messageType,
            "publishers": [endpoint.to_json() for endpoint in self.publishers],
            "subscribers": [endpoint.to_json() for endpoint in self.subscribers],
            "qos": self.qos.to_json(),
            "compatible": self.compatible,
            "warnings": list(self.warnings),
        }
