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
