"""Creation/loading of ``.rosui`` directory projects."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Optional

from ..sidecar.atomic import atomic_write_json, backup_path_for, read_json
from ..sidecar.workspaces import utc_now
from .paths import canonical_path
from .model import (
    ProjectValidationError,
    graph_ir_document,
    make_export_manifest,
    make_project_json,
    validate_export_manifest,
    validate_graph_ir,
    validate_project_json,
)
from .paths import PROJECT_NAME_RE, ProjectPathError, contains, ensure_rooted_path

KNOWN_PROJECT_ENTRIES = frozenset(
    {"project.json", "graph.json", "export-manifest.json", "sources", "backups"}
)
GITKEEP = ".gitkeep"


class RosuiProjectError(ValueError):
    """Project operation failure carrying a contract ErrorCode."""

    def __init__(self, code: str, message: str, detail: Any = None) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.detail = detail


def _rollback_scaffold(created: list[str]) -> None:
    """Remove only this attempt's new paths, in reverse creation order."""
    if not created:
        return
    root = Path(created[0]).resolve()
    for raw in reversed(created[1:]):
        candidate = Path(raw)
        resolved = candidate.resolve()
        if not contains(str(root), str(resolved)):
            continue
        try:
            if resolved.is_dir() and not resolved.is_symlink():
                resolved.rmdir()
            elif resolved.exists() or resolved.is_symlink():
                resolved.unlink()
        except OSError:
            pass
    try:
        if root.is_dir() and not root.is_symlink():
            root.rmdir()
    except OSError:
        pass


@dataclass
class ProjectResult:
    """Public result of create/open/validate operations."""

    path: str
    name: str
    project: dict[str, Any]
    graph: dict[str, Any]
    manifest: dict[str, Any]
    warning: Optional[str] = None

    def to_json(self) -> dict[str, Any]:
        return {
            "path": self.path,
            "name": self.name,
            "project": self.project,
            "graph": self.graph,
            "manifest": self.manifest,
        }


class ProjectManager:
    """Scaffold and open ``<name>.rosui`` projects under a chosen base."""

    def __init__(self, base_dir: Optional[str] = None) -> None:
        self.base_dir = canonical_path(base_dir or self.default_base_dir())

    @staticmethod
    def default_base_dir() -> str:
        return canonical_path(os.path.join(os.path.expanduser("~"), "ROSProjects"))

    def project_path(self, name: str) -> str:
        if not isinstance(name, str) or not PROJECT_NAME_RE.fullmatch(name):
            raise RosuiProjectError("PROJECT_INVALID", "invalid project name")
        return canonical_path(os.path.join(self.base_dir, f"{name}.rosui"))

    def create(
        self,
        name: str,
        workspace_root: str,
        *,
        ui: Optional[dict[str, Any]] = None,
    ) -> ProjectResult:
        """Create a new directory project with empty sources/backups."""
        target = self.project_path(name)
        if not ensure_rooted_path(target, self.base_dir).startswith(
            self.base_dir.rstrip("/") + "/"
        ):
            raise RosuiProjectError("PROJECT_INVALID", "project must live under base dir")
        if os.path.lexists(target):
            raise RosuiProjectError("PROJECT_INVALID", "project already exists")
        parent = os.path.dirname(target)
        if not os.path.isdir(parent):
            raise RosuiProjectError("PROJECT_INVALID", "project base directory does not exist")
        root = canonical_path(workspace_root)
        if not os.path.isdir(root):
            raise RosuiProjectError("PROJECT_INVALID", "workspaceRoot is not a directory")

        stamp = utc_now()
        os.mkdir(target, 0o755)
        created = [target]
        try:
            sources_dir = os.path.join(target, "sources")
            os.mkdir(sources_dir, 0o755)
            created.append(sources_dir)
            backups_dir = os.path.join(target, "backups")
            os.mkdir(backups_dir, 0o755)
            created.append(backups_dir)
            sources_keep = os.path.join(sources_dir, GITKEEP)
            created.append(sources_keep)
            with open(sources_keep, "w", encoding="utf-8"):
                pass
            backups_keep = os.path.join(backups_dir, GITKEEP)
            created.append(backups_keep)
            with open(backups_keep, "w", encoding="utf-8"):
                pass
            project = make_project_json(name, root, created_at=stamp, ui=ui)
            graph = graph_ir_document()
            manifest = make_export_manifest(root, created_at=stamp)
            project_json = os.path.join(target, "project.json")
            created.append(project_json)
            atomic_write_json(project_json, project, allowed_root=target)
            graph_json = os.path.join(target, "graph.json")
            created.append(graph_json)
            atomic_write_json(graph_json, graph, allowed_root=target)
            manifest_json = os.path.join(target, "export-manifest.json")
            created.append(manifest_json)
            atomic_write_json(manifest_json, manifest, allowed_root=target)
        except Exception as exc:
            _rollback_scaffold(created)
            raise RosuiProjectError(
                "PROJECT_INVALID", f"failed to scaffold project: {exc}"
            ) from exc
        return ProjectResult(target, name, project, graph, manifest)

    def open(
        self,
        path: str,
        *,
        project_root: Optional[str] = None,
        project_roots: Optional[list[str]] = None,
    ) -> ProjectResult:
        """Open and validate an existing directory project; no writes.

        When *project_root*/*project_roots* are supplied the project path must
        canonicalise inside one of them; this closes the bypass where an
        arbitrary absolute path was accepted as its own root.
        """
        target = self.project_path_from_path(
            path, root=project_root, roots=project_roots
        )
        if not os.path.isdir(target) or os.path.islink(target):
            raise RosuiProjectError("NOT_FOUND", "project directory not found")
        for entry in os.listdir(target):
            if entry not in KNOWN_PROJECT_ENTRIES:
                raise RosuiProjectError(
                    "PROJECT_INVALID", f"unknown project entry: {entry}"
                )
        for subdir in ("sources", "backups"):
            sub = os.path.join(target, subdir)
            if not os.path.isdir(sub) or os.path.islink(sub):
                raise RosuiProjectError("PROJECT_INVALID", f"missing {subdir}/ directory")
            for entry in os.listdir(sub):
                if entry != GITKEEP:
                    raise RosuiProjectError(
                        "PROJECT_INVALID", f"{subdir}/ must be empty in M1"
                    )

        project, warning = read_json(os.path.join(target, "project.json"))
        if warning:
            raise RosuiProjectError("PROJECT_INVALID", warning)
        graph, warning = read_json(os.path.join(target, "graph.json"))
        if warning:
            raise RosuiProjectError("PROJECT_INVALID", warning)
        manifest, warning = read_json(os.path.join(target, "export-manifest.json"))
        if warning:
            raise RosuiProjectError("PROJECT_INVALID", warning)
        try:
            validate_project_json(project)
            validate_graph_ir(graph)
            validate_export_manifest(manifest)
        except ProjectValidationError as exc:
            raise RosuiProjectError("PROJECT_INVALID", str(exc)) from exc
        name = project["name"]
        return ProjectResult(target, name, project, graph, manifest, warning)

    def project_path_from_path(
        self,
        path: str,
        *,
        root: Optional[str] = None,
        roots: Optional[list[str]] = None,
    ) -> str:
        if not isinstance(path, str) or not path:
            raise RosuiProjectError("BAD_REQUEST", "project path is required")
        if ".." in Path(path).parts:
            raise RosuiProjectError("PATH_ESCAPE", "path components may not include '..'")
        candidates = roots if roots is not None else [root or self.base_dir]
        target = canonical_path(path)
        if not any(contains(candidate, target) for candidate in candidates):
            raise RosuiProjectError(
                "ROOT_NOT_ALLOWED", "project path is outside allowed project roots"
            )
        return target

    def backup_name(
        self, project_path: str, basename: str, taken: Optional[set[str]] = None
    ) -> str:
        """Expose the M1 backup naming rule for sidecar/project writes."""
        try:
            project = self.open(project_path)
            backups = os.path.join(project.path, "backups")
        except RosuiProjectError as exc:
            raise RosuiProjectError(exc.code, exc.message) from exc
        return backup_path_for(os.path.join(project.path, basename), backups, taken=taken)
