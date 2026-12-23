import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import UUID


class WorkflowStore:
    """SQLite persistence for workflow snapshots and execution history."""

    def __init__(self, database_path: str):
        self.database_path = database_path
        self._memory_connection = None
        if database_path == ":memory:":
            self._memory_connection = sqlite3.connect(":memory:", check_same_thread=False)
        else:
            Path(database_path).parent.mkdir(parents=True, exist_ok=True)
        self._initialize()

    @contextmanager
    def _session(self):
        """Commit on success, roll back on error, and always close file connections.

        Closing matters on Windows, where an open handle keeps buildwise.db locked.
        """
        connection = self._memory_connection or sqlite3.connect(self.database_path, timeout=10)
        try:
            with connection:
                yield connection
        finally:
            if self._memory_connection is None:
                connection.close()

    def _initialize(self):
        with self._session() as connection:
            connection.execute(
                """CREATE TABLE IF NOT EXISTS workflows (
                    workflow_id TEXT PRIMARY KEY,
                    status TEXT NOT NULL,
                    result_json TEXT NOT NULL,
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                )"""
            )
            connection.execute(
                """CREATE TABLE IF NOT EXISTS locations (
                    id TEXT PRIMARY KEY,
                    result_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                )"""
            )
            columns = {row[1] for row in connection.execute("PRAGMA table_info(workflows)")}
            if "updated_at" not in columns:
                connection.execute("ALTER TABLE workflows ADD COLUMN updated_at TEXT")
                connection.execute("UPDATE workflows SET updated_at = created_at WHERE updated_at IS NULL")

    def save(self, workflow_id: UUID, status: str, result: dict[str, Any]) -> None:
        with self._session() as connection:
            connection.execute(
                """INSERT INTO workflows (workflow_id, status, result_json, updated_at)
                   VALUES (?, ?, ?, ?)
                   ON CONFLICT(workflow_id) DO UPDATE SET
                     status=excluded.status,
                     result_json=excluded.result_json,
                     updated_at=excluded.updated_at""",
                # Microsecond precision, so "most recent" is correct within the same second.
                (str(workflow_id), status, json.dumps(result, default=str),
                 datetime.now(timezone.utc).isoformat()),
            )

    def get(self, workflow_id: UUID) -> dict[str, Any] | None:
        with self._session() as connection:
            row = connection.execute(
                "SELECT result_json FROM workflows WHERE workflow_id = ?",
                (str(workflow_id),),
            ).fetchone()
        return json.loads(row[0]) if row else None

    def list_recent(self, limit: int = 20) -> list[dict[str, Any]]:
        safe_limit = max(1, min(int(limit), 100))
        with self._session() as connection:
            rows = connection.execute(
                "SELECT result_json FROM workflows ORDER BY updated_at DESC, rowid DESC LIMIT ?",
                (safe_limit,),
            ).fetchall()
        return [json.loads(row[0]) for row in rows]

    # ---- saved location analyses ----
    def save_location(self, location_id: str, result: dict[str, Any]) -> None:
        with self._session() as connection:
            connection.execute(
                "INSERT OR REPLACE INTO locations (id, result_json, created_at) VALUES (?, ?, ?)",
                (location_id, json.dumps(result, default=str), datetime.now(timezone.utc).isoformat()),
            )

    def get_location(self, location_id: str) -> dict[str, Any] | None:
        with self._session() as connection:
            row = connection.execute("SELECT result_json FROM locations WHERE id = ?",
                                     (location_id,)).fetchone()
        return json.loads(row[0]) if row else None

    def list_locations(self, limit: int = 20) -> list[dict[str, Any]]:
        """Short summaries, newest first (the full result comes from get_location)."""
        safe_limit = max(1, min(int(limit), 100))
        with self._session() as connection:
            rows = connection.execute(
                "SELECT id, result_json, created_at FROM locations ORDER BY created_at DESC, rowid DESC LIMIT ?",
                (safe_limit,),
            ).fetchall()
        summaries = []
        for location_id, raw, created_at in rows:
            data = json.loads(raw)
            loc, score = data.get("location", {}), data.get("score") or {}
            summaries.append({"id": location_id, "created_at": created_at,
                              "lat": loc.get("lat"), "lng": loc.get("lng"),
                              "area_name": loc.get("area_name"), "address": loc.get("address"),
                              "score": score.get("value"), "band": score.get("band"),
                              "coverage": (data.get("services") or {}).get("coverage")})
        return summaries
