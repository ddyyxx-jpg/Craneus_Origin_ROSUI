"""Real unittest coverage for .rosui scaffold, sidecar and atomic writes."""

from __future__ import annotations

import json
import os
import sys
import tempfile
import threading
import unittest
from unittest import mock
from datetime import datetime, timedelta, timezone
from typing import Any
from pathlib import Path

TEST_ROOT = Path(__file__).resolve().parents[2]
BOOTSTRAP_ROOT = Path(__file__).resolve().parents[1]
for bootstrap_path in (TEST_ROOT, BOOTSTRAP_ROOT):
    if str(bootstrap_path) not in sys.path:
        sys.path.insert(0, str(bootstrap_path))

import conftest  # noqa: F401,E402  (registers rosui_agent alias)

from rosui_agent.api.project_routes import (  # noqa: E402
    PROJECT_ROUTES,
    handle_project_request,
)
from rosui_agent.project.manager import ProjectManager, RosuiProjectError  # noqa: E402
from rosui_agent.project.model import (  # noqa: E402
    ProjectValidationError,
    graph_ir_document,
    validate_export_manifest,
    validate_graph_ir,
    validate_project_json,
)
from rosui_agent.project.paths import (  # noqa: E402
    ProjectPathError,
    ensure_allowed_path,
    ensure_rooted_path,
)
from rosui_agent.sidecar.atomic import (  # noqa: E402
    atomic_write_json,
    backup_path_for,
    utc_compact,
)
from rosui_agent.sidecar.workspaces import (  # noqa: E402
    WorkspacesStore,
    normalize_recent,
    utc_now,
    workspace_id_for_root,
)


FIXED_NOW = datetime(2026, 11, 29, 5, 30, 16, tzinfo=timezone.utc)


class WorkspacePathsTest(unittest.TestCase):
    def test_realpath_allowed_root_and_symlink_escape(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = os.path.realpath(tmp)
            inside = os.path.join(root, "inside")
            os.mkdir(inside)
            outside_dir = os.path.join(root, "outside")
            os.mkdir(outside_dir)
            link = os.path.join(inside, "escape")
            os.symlink(outside_dir, link)

            self.assertEqual(ensure_allowed_path(inside, [root]), inside)
            self.assertEqual(
                ensure_allowed_path(os.path.join(link, "file"), [root]),
                os.path.join(outside_dir, "file"),
            )
            with self.assertRaises(ProjectPathError) as ctx:
                ensure_rooted_path(os.path.join(inside, "..", "outside"), inside)
            self.assertEqual(ctx.exception.code, "PATH_ESCAPE")
            outside_file = os.path.join(outside_dir, "secret.txt")
            with open(outside_file, "w", encoding="utf-8") as handle:
                handle.write("secret")
            file_link = os.path.join(inside, "secret-link")
            os.symlink(outside_file, file_link)
            with self.assertRaises(ProjectPathError) as ctx:
                ensure_allowed_path(file_link, [inside])
            self.assertEqual(ctx.exception.code, "ROOT_NOT_ALLOWED")


class AtomicWriteTest(unittest.TestCase):
    def test_atomic_write_backs_up_and_restores_on_failure(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            target = os.path.join(tmp, "workspaces.json")
            backups = os.path.join(tmp, "backups")
            os.mkdir(backups)
            atomic_write_json(target, {"version": 1, "roots": []}, now=FIXED_NOW)
            backup = atomic_write_json(
                target,
                {"version": 1, "roots": [tmp]},
                backup_dir=backups,
                now=FIXED_NOW,
            )
            self.assertIsNotNone(backup)
            self.assertTrue(os.path.isfile(backup))
            self.assertIn("20261129T053016Z-", backup)
            with open(target, encoding="utf-8") as handle:
                self.assertEqual(json.load(handle)["roots"], [tmp])

            with self.assertRaises(ValueError):
                atomic_write_json(target, {"bad": float("nan")}, backup_dir=backups)
            with open(target, encoding="utf-8") as handle:
                self.assertEqual(json.load(handle)["roots"], [tmp])
            self.assertEqual(
                [name for name in os.listdir(tmp) if name.startswith(".rosui-tmp-")], []
            )
            self.assertEqual(len(os.listdir(backups)), 1)

    def test_backup_names_are_unique_in_the_same_second(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            target = os.path.join(tmp, "graph.json")
            first = backup_path_for(target, tmp, now=FIXED_NOW)
            second = backup_path_for(target, tmp, now=FIXED_NOW)
            self.assertNotEqual(first, second)
            self.assertTrue(
                os.path.basename(first).startswith("graph.json.bak-20261129T053016Z-")
            )
            self.assertTrue(
                os.path.basename(second).startswith("graph.json.bak-20261129T053016Z-")
            )
            self.assertEqual(utc_compact(FIXED_NOW), "20261129T053016Z")
            self.assertEqual(utc_now(FIXED_NOW), "2026-11-29T05:30:16Z")

    def test_symlink_target_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            victim = os.path.join(tmp, "victim.json")
            with open(victim, "w", encoding="utf-8") as handle:
                handle.write('{"safe": true}')
            link = os.path.join(tmp, "project.json")
            os.symlink(victim, link)
            with self.assertRaises(ProjectPathError) as ctx:
                atomic_write_json(link, {"safe": False})
            self.assertEqual(ctx.exception.code, "PATH_ESCAPE")
            with open(victim, encoding="utf-8") as handle:
                self.assertEqual(json.load(handle), {"safe": True})


class SidecarTest(unittest.TestCase):
    def test_recent_roundtrip_and_malformed_file(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = os.path.join(tmp, "workspace")
            os.mkdir(root)
            config_path = os.path.join(tmp, "workspaces.json")
            store = WorkspacesStore(config_path)
            config = store.touch(root, now=FIXED_NOW)

            self.assertEqual(config.active_root, root)
            self.assertEqual(config.roots, [root])
            self.assertEqual(
                workspace_id_for_root(root), config.recent[0]["workspaceId"]
            )
            self.assertEqual(config.recent[0]["lastOpenedAt"], "2026-11-29T05:30:16Z")
            self.assertEqual(store.recent(), config.recent)

            with open(config_path, encoding="utf-8") as handle:
                doc = json.load(handle)
            self.assertEqual(set(doc), {"version", "roots", "activeRoot", "recent"})

            with open(config_path, "w", encoding="utf-8") as handle:
                handle.write("not json")
            recovered = WorkspacesStore(config_path).read()
            self.assertEqual(recovered.recent, [])
            self.assertIsNotNone(recovered.warning)
            self.assertEqual(len(normalize_recent([{"bad": True}])), 0)

    def test_concurrent_touch_does_not_lose_recent_entries(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            roots = [os.path.join(tmp, f"ws{index}") for index in range(12)]
            for root in roots:
                os.mkdir(root)
            config_path = os.path.join(tmp, "workspaces.json")
            store = WorkspacesStore(config_path)
            errors: list[BaseException] = []
            start = threading.Barrier(len(roots))

            def touch(root: str) -> None:
                try:
                    start.wait(timeout=10)
                    store.touch(root)
                except BaseException as exc:  # pragma: no cover - surfaced below
                    errors.append(exc)

            threads = [threading.Thread(target=touch, args=(root,)) for root in roots]
            for thread in threads:
                thread.start()
            for thread in threads:
                thread.join(timeout=10)

            self.assertEqual(errors, [])
            self.assertFalse(any(thread.is_alive() for thread in threads))
            recent = store.recent()
            self.assertEqual(
                {entry["root"] for entry in recent}, set(roots)
            )

    def test_recent_cap_and_ordering(self) -> None:
        base = datetime(2026, 11, 1, tzinfo=timezone.utc)
        entries = [
            {
                "workspaceId": f"{index:016x}",
                "root": f"/tmp/ws{index}",
                "label": f"ws{index}",
                "lastOpenedAt": (base + timedelta(days=index)).strftime(
                    "%Y-%m-%dT%H:%M:%SZ"
                ),
            }
            for index in range(25)
        ]
        result = normalize_recent(entries)
        self.assertEqual(len(result), 20)
        self.assertEqual(result[0]["lastOpenedAt"], "2026-11-25T00:00:00Z")


class ModelTest(unittest.TestCase):
    def test_project_json_closed_and_graph_ir_strict(self) -> None:
        project = {
            "version": 1,
            "name": "demo",
            "workspaceRoot": "/tmp/ws",
            "createdAt": "2026-11-29T05:30:16Z",
            "updatedAt": "2026-11-29T05:30:16Z",
        }
        validate_project_json(project)
        with self.assertRaises(ProjectValidationError):
            validate_project_json({**project, "workspaceSnapshot": {}})
        with self.assertRaises(ProjectValidationError):
            validate_project_json({**project, "ui": {"openTabs": ["/abs"]}})

        graph = graph_ir_document()
        self.assertEqual(graph, {"version": 1, "nodes": [], "edges": []})
        validate_graph_ir(graph)
        with self.assertRaises(ProjectValidationError):
            validate_graph_ir({**graph, "sources": []})
        with self.assertRaises(ProjectValidationError):
            validate_graph_ir(
                {
                    **graph,
                    "nodes": [
                        {
                            "id": "n",
                            "type": "t",
                            "position": {"x": 0, "y": 0},
                            "params": {},
                            "sourceRef": "x",
                        }
                    ],
                }
            )

        manifest = {
            "schemaVersion": 1,
            "status": "not_exported",
            "sourceRoot": "/tmp/ws",
            "createdAt": "2026-11-29T05:30:16Z",
            "updatedAt": "2026-11-29T05:30:16Z",
            "files": [],
            "warnings": [],
        }
        validate_export_manifest(manifest)
        with self.assertRaises(ProjectValidationError):
            validate_export_manifest({**manifest, "files": ["a"]})


class ProjectManagerTest(unittest.TestCase):
    def test_scaffold_open_and_reject_conflict(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            base = os.path.join(tmp, "ROSProjects")
            root = os.path.join(tmp, "ws")
            os.mkdir(base)
            os.mkdir(root)
            manager = ProjectManager(base)
            created = manager.create("demo", root)
            self.assertEqual(created.project["workspaceRoot"], root)
            self.assertEqual(created.project["createdAt"], created.project["updatedAt"])
            self.assertEqual(created.graph, {"version": 1, "nodes": [], "edges": []})
            self.assertEqual(created.manifest["status"], "not_exported")
            for relative in (
                "project.json",
                "graph.json",
                "sources/.gitkeep",
                "backups/.gitkeep",
                "export-manifest.json",
            ):
                self.assertTrue(os.path.isfile(os.path.join(created.path, relative)))

            opened = manager.open(created.path)
            self.assertEqual(opened.project, created.project)
            self.assertEqual(opened.graph, created.graph)

            with self.assertRaises(RosuiProjectError) as ctx:
                manager.create("demo", root)
            self.assertEqual(ctx.exception.code, "PROJECT_INVALID")
            with self.assertRaises(RosuiProjectError) as ctx:
                manager.create("bad/name", root)
            self.assertEqual(ctx.exception.code, "PROJECT_INVALID")

            with open(
                os.path.join(created.path, "graph.json"), "w", encoding="utf-8"
            ) as handle:
                handle.write('{"version":1,"nodes":[],"edges":[],"extra":1}')
            with self.assertRaises(RosuiProjectError) as ctx:
                manager.open(created.path)
            self.assertEqual(ctx.exception.code, "PROJECT_INVALID")

    def test_failed_scaffold_rolls_back_and_can_retry(self) -> None:
        """A mid-write failure must leave no half-built target behind."""
        with tempfile.TemporaryDirectory() as tmp:
            base = os.path.join(tmp, "ROSProjects")
            root = os.path.join(tmp, "ws")
            os.mkdir(base)
            os.mkdir(root)
            manager = ProjectManager(base)
            target = manager.project_path("flaky")
            original = atomic_write_json
            calls = 0

            def flaky_write(*args: Any, **kwargs: Any) -> Any:
                nonlocal calls
                calls += 1
                if calls == 2:
                    raise OSError("simulated second JSON write failure")
                return original(*args, **kwargs)

            with mock.patch(
                "rosui_agent.project.manager.atomic_write_json", side_effect=flaky_write
            ):
                with self.assertRaises(RosuiProjectError) as ctx:
                    manager.create("flaky", root)
            self.assertEqual(ctx.exception.code, "PROJECT_INVALID")
            self.assertIn("simulated second JSON write failure", str(ctx.exception))
            self.assertFalse(os.path.lexists(target))

            restored = manager.create("flaky", root)
            self.assertTrue(os.path.isdir(restored.path))
            for relative in (
                "project.json",
                "graph.json",
                "sources/.gitkeep",
                "backups/.gitkeep",
                "export-manifest.json",
            ):
                self.assertTrue(os.path.isfile(os.path.join(restored.path, relative)))

    def test_conflicting_target_is_never_rolled_back(self) -> None:
        """A pre-existing target must be rejected without deleting its files."""
        with tempfile.TemporaryDirectory() as tmp:
            base = os.path.join(tmp, "ROSProjects")
            root = os.path.join(tmp, "ws")
            os.mkdir(base)
            os.mkdir(root)
            manager = ProjectManager(base)
            target = manager.project_path("existing")
            os.mkdir(target)
            sentinel = os.path.join(target, "keep.txt")
            with open(sentinel, "w", encoding="utf-8") as handle:
                handle.write("keep me")

            with mock.patch(
                "rosui_agent.project.manager.atomic_write_json",
                side_effect=AssertionError("must not write into an existing target"),
            ):
                with self.assertRaises(RosuiProjectError) as ctx:
                    manager.create("existing", root)
            self.assertEqual(ctx.exception.code, "PROJECT_INVALID")
            self.assertTrue(os.path.isdir(target))
            with open(sentinel, encoding="utf-8") as handle:
                self.assertEqual(handle.read(), "keep me")


class ProjectRoutesTest(unittest.TestCase):
    def test_envelope_create_open_recent_and_error_codes(self) -> None:
        self.assertIn("POST /api/project/create", PROJECT_ROUTES)
        with tempfile.TemporaryDirectory() as tmp:
            root = os.path.join(tmp, "ws")
            base = os.path.join(tmp, "ROSProjects")
            os.mkdir(root)
            os.mkdir(base)
            config = os.path.join(tmp, "workspaces.json")
            options = {
                "allowedRoots": [tmp],
                "projectBase": base,
                "workspacesPath": config,
            }

            created = handle_project_request(
                "POST",
                "/api/project/create",
                {"name": "demo", "workspaceRoot": root},
                options=options,
            )
            self.assertTrue(created["ok"])
            self.assertNotIn("error", created)
            self.assertEqual(
                created["data"]["workspaceId"], workspace_id_for_root(root)
            )
            self.assertEqual(
                created["data"]["graph"], {"version": 1, "nodes": [], "edges": []}
            )
            self.assertEqual(len(created["data"]["recent"]), 1)

            opened = handle_project_request(
                "POST",
                "/api/project/open",
                {"path": created["data"]["path"]},
                options=options,
            )
            self.assertTrue(opened["ok"])
            self.assertEqual(opened["data"]["project"], created["data"]["project"])

            recent = handle_project_request(
                "GET", "/api/project/recent", options=options
            )
            self.assertTrue(recent["ok"])
            self.assertEqual(recent["data"]["configPath"], config)
            self.assertEqual(len(recent["data"]["workspaces"]), 1)

            bad = handle_project_request(
                "POST",
                "/api/project/create",
                {"name": "x", "workspaceRoot": os.path.join(tmp, "..", "escape")},
                options=options,
            )
            self.assertFalse(bad["ok"])
            self.assertNotIn("data", bad)
            self.assertIn(
                bad["error"]["code"],
                {"BAD_REQUEST", "ROOT_NOT_ALLOWED", "PATH_ESCAPE"},
            )

            unknown = handle_project_request(
                "GET", "/api/project/nope", options=options
            )
            self.assertFalse(unknown["ok"])
            self.assertEqual(unknown["error"]["code"], "NOT_FOUND")

    def test_project_open_rejects_outside_base_dotdot_and_symlink(self) -> None:
        """project open must not accept arbitrary absolute project paths."""
        with tempfile.TemporaryDirectory() as tmp:
            allowed = os.path.join(tmp, "allowed")
            outside = os.path.join(tmp, "outside")
            base = os.path.join(allowed, "ROSProjects")
            outside_base = os.path.join(outside, "ROSProjects")
            for path in (allowed, outside, base, outside_base):
                os.mkdir(path)
            config = os.path.join(tmp, "workspaces.json")
            options = {
                "allowedRoots": [allowed],
                "projectBase": base,
                "workspacesPath": config,
            }
            manager = ProjectManager(outside_base)
            outside_project = manager.create("rogue", allowed)

            # Arbitrary absolute path outside the allowed project base.
            response = handle_project_request(
                "POST",
                "/api/project/open",
                {"path": outside_project.path},
                options=options,
            )
            self.assertFalse(response["ok"])
            self.assertIn(
                response["error"]["code"], {"ROOT_NOT_ALLOWED", "PATH_ESCAPE"}
            )

            # '..' components are rejected before canonicalisation.
            dotdot = handle_project_request(
                "POST",
                "/api/project/open",
                {"path": os.path.join(base, "..", "outside", "rogue.rosui")},
                options=options,
            )
            self.assertFalse(dotdot["ok"])

            # A symlink pointing outside the base must not bypass containment.
            link = os.path.join(base, "linked.rosui")
            os.symlink(outside_project.path, link)
            symlink_response = handle_project_request(
                "POST", "/api/project/open", {"path": link}, options=options
            )
            self.assertFalse(symlink_response["ok"])

            # No recent entry may be written for rejected opens.
            recent = handle_project_request(
                "GET", "/api/project/recent", options=options
            )
            self.assertEqual(recent["data"]["workspaces"], [])

    def test_project_open_rejects_workspace_root_outside_allowed_roots(self) -> None:
        """A project.json with an out-of-scope workspaceRoot must not be trusted."""
        with tempfile.TemporaryDirectory() as tmp:
            allowed = os.path.join(tmp, "allowed")
            outside = os.path.join(tmp, "outside")
            base = os.path.join(allowed, "ROSProjects")
            for path in (allowed, outside, base):
                os.mkdir(path)
            config = os.path.join(tmp, "workspaces.json")
            options = {
                "allowedRoots": [allowed],
                "projectBase": base,
                "workspacesPath": config,
            }
            manager = ProjectManager(base)
            created = manager.create("rogue-root", allowed)
            with open(
                os.path.join(created.path, "project.json"), "w", encoding="utf-8"
            ) as handle:
                json.dump(
                    {**created.project, "workspaceRoot": outside}, handle
                )

            response = handle_project_request(
                "POST",
                "/api/project/open",
                {"path": created.path},
                options=options,
            )
            self.assertFalse(response["ok"])
            self.assertEqual(response["error"]["code"], "ROOT_NOT_ALLOWED")
            recent = handle_project_request(
                "GET", "/api/project/recent", options=options
            )
            self.assertEqual(recent["data"]["workspaces"], [])


class GraphIRStrictTest(unittest.TestCase):
    """GraphIR validation must reject what TS ``parseGraph().strict()`` rejects."""

    def _binding(self, **overrides: Any) -> dict[str, Any]:
        binding: dict[str, Any] = {
            "node": "gain_node",
            "param": "gain",
            "valueType": "double",
            "mode": "static",
            "widget": "number",
        }
        binding.update(overrides)
        return binding

    def _graph(self, *, params: Any = None, nodes: Any = None) -> dict[str, Any]:
        if nodes is None:
            nodes = [
                {
                    "id": "n1",
                    "type": "gain",
                    "position": {"x": 1, "y": 2},
                    "params": params if params is not None else {"gain": self._binding()},
                }
            ]
        return {"version": 1, "nodes": nodes, "edges": []}

    def test_valid_graph_with_all_binding_fields(self) -> None:
        binding = self._binding(
            value=1.5,
            constraints={
                "min": 0,
                "max": 10,
                "step": 0.5,
                "options": ["a", "b"],
                "unit": "m/s",
            },
        )
        graph = self._graph(params={"gain": binding})
        validate_graph_ir(graph)

        for value in ("abc", True, [1, "x", 2.5]):
            with self.subTest(value=value):
                validate_graph_ir(self._graph(params={"gain": self._binding(value=value)}))

    def test_empty_params_and_empty_graph_are_valid(self) -> None:
        validate_graph_ir(graph_ir_document())
        validate_graph_ir(self._graph(params={}))

    def test_node_shape_and_unknown_fields_rejected(self) -> None:
        for nodes in (
            [{"id": "", "type": "t", "position": {"x": 0, "y": 0}, "params": {}}],
            [{"id": "n", "type": "", "position": {"x": 0, "y": 0}, "params": {}}],
            [{"id": "n", "type": "t", "position": {"x": 0, "y": 0}, "params": {}, "extra": 1}],
            [{"id": "n", "type": "t", "position": {"x": 0, "y": 0, "z": 1}, "params": {}}],
            [{"id": "n", "type": "t", "position": {"x": 0, "y": 0}, "params": []}],
        ):
            with self.subTest(nodes=nodes), self.assertRaises(ProjectValidationError):
                validate_graph_ir(self._graph(nodes=nodes))

    def test_param_binding_fields_and_enums_rejected(self) -> None:
        bad_bindings = (
            self._binding(node=""),
            self._binding(param=""),
            self._binding(valueType="nested"),
            self._binding(valueType=None),
            self._binding(mode="dynamic"),
            self._binding(widget="slider"),
            self._binding(extra_field=1),
            {"node": "n", "param": "p", "valueType": "double", "mode": "static"},
        )
        for binding in bad_bindings:
            with self.subTest(binding=binding), self.assertRaises(ProjectValidationError):
                validate_graph_ir(self._graph(params={"gain": binding}))

    def test_param_binding_value_rejected(self) -> None:
        for value in (float("nan"), float("inf"), float("-inf"), None, {}, [None], [float("nan")]):
            with self.subTest(value=value), self.assertRaises(ProjectValidationError):
                validate_graph_ir(self._graph(params={"gain": self._binding(value=value)}))

    def test_param_constraints_rejected(self) -> None:
        bad_constraints = (
            float("nan"),
            float("inf"),
            {"min": float("inf")},
            {"step": 0},
            {"step": -1},
            {"options": [1, 2]},
            {"unit": 5},
            {"unknown": 1},
        )
        for constraints in bad_constraints:
            with self.subTest(constraints=constraints), self.assertRaises(
                ProjectValidationError
            ):
                validate_graph_ir(
                    self._graph(params={"gain": self._binding(constraints=constraints)})
                )

    def test_position_nonfinite_rejected(self) -> None:
        for x in (float("nan"), float("inf"), True):
            with self.subTest(x=x), self.assertRaises(ProjectValidationError):
                validate_graph_ir(
                    self._graph(
                        nodes=[
                            {
                                "id": "n",
                                "type": "t",
                                "position": {"x": x, "y": 0},
                                "params": {},
                            }
                        ]
                    )
                )

    def test_edge_strict_rejected(self) -> None:
        valid_edge = {
            "id": "e1",
            "source": "n1",
            "sourcePort": "out",
            "target": "n2",
            "targetPort": "in",
        }
        validate_graph_ir({**self._graph(params={}), "edges": [valid_edge]})
        bad_edges = (
            {**valid_edge, "source": ""},
            {**valid_edge, "extra": 1},
            {key: value for key, value in valid_edge.items() if key != "targetPort"},
        )
        for edge in bad_edges:
            with self.subTest(edge=edge), self.assertRaises(ProjectValidationError):
                validate_graph_ir({**self._graph(params={}), "edges": [edge]})

    def test_document_level_rejected(self) -> None:
        graph = self._graph(params={})
        for value in (
            {**graph, "version": 2},
            {**graph, "sources": []},
            {**graph, "nodes": {}},
            {**graph, "edges": {}},
        ):
            with self.subTest(value=value), self.assertRaises(ProjectValidationError):
                validate_graph_ir(value)


if __name__ == "__main__":
    unittest.main()
