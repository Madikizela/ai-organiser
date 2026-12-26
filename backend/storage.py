"""
SQLite persistence layer.
All database interactions live here so the rest of the app stays clean.
"""

import sqlite3
from datetime import datetime, date, timedelta
from pathlib import Path
from typing import Optional

DB_PATH = Path(__file__).parent / "organiser.db"


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def _add_column_if_missing(conn, table: str, column: str, definition: str):
    try:
        conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")
    except Exception:
        pass


def init_db() -> None:
    with get_conn() as conn:
        conn.executescript("""
            CREATE TABLE IF NOT EXISTS notes (
                id         INTEGER PRIMARY KEY AUTOINCREMENT,
                raw_text   TEXT NOT NULL,
                summary    TEXT,
                tags       TEXT,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS action_items (
                id                   INTEGER PRIMARY KEY AUTOINCREMENT,
                task                 TEXT NOT NULL,
                owner                TEXT,
                due_date             TEXT,
                priority             INTEGER NOT NULL DEFAULT 3,
                done                 INTEGER NOT NULL DEFAULT 0,
                project              TEXT,
                tags                 TEXT,
                confidence_owner     INTEGER,
                confidence_date      INTEGER,
                confidence_priority  INTEGER,
                is_recurring         INTEGER NOT NULL DEFAULT 0,
                recur_interval       TEXT,
                sort_order           INTEGER NOT NULL DEFAULT 0,
                source_note_id       INTEGER REFERENCES notes(id) ON DELETE SET NULL
            );
        """)
        # Migrate existing databases
        for col, defn in [
            ("tags", "TEXT"),
            ("confidence_owner", "INTEGER"),
            ("confidence_date", "INTEGER"),
            ("confidence_priority", "INTEGER"),
            ("is_recurring", "INTEGER NOT NULL DEFAULT 0"),
            ("recur_interval", "TEXT"),
            ("sort_order", "INTEGER NOT NULL DEFAULT 0"),
        ]:
            _add_column_if_missing(conn, "action_items", col, defn)
        _add_column_if_missing(conn, "notes", "tags", "TEXT")


# ── Notes ─────────────────────────────────────────────────────────────────────

def save_note(raw_text: str, summary: str, tags: str = None) -> int:
    with get_conn() as conn:
        cur = conn.execute(
            "INSERT INTO notes (raw_text, summary, tags, created_at) VALUES (?, ?, ?, ?)",
            (raw_text, summary, tags, datetime.utcnow().isoformat()),
        )
        return cur.lastrowid


def get_all_notes() -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM notes ORDER BY created_at DESC"
        ).fetchall()
        return [dict(r) for r in rows]


def get_note(note_id: int) -> Optional[dict]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
        return dict(row) if row else None


def delete_note(note_id: int) -> bool:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM notes WHERE id = ?", (note_id,))
        return cur.rowcount > 0


# ── Action items ──────────────────────────────────────────────────────────────

def save_action_items(items: list[dict], source_note_id: int) -> list[dict]:
    saved = []
    with get_conn() as conn:
        row = conn.execute("SELECT COALESCE(MAX(sort_order), 0) FROM action_items").fetchone()
        base_order = row[0]
        for idx, item in enumerate(items):
            cur = conn.execute(
                """INSERT INTO action_items
                   (task, owner, due_date, priority, done, project, tags,
                    confidence_owner, confidence_date, confidence_priority,
                    is_recurring, recur_interval, sort_order, source_note_id)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    item.get("task"),
                    item.get("owner"),
                    item.get("due_date"),
                    item.get("priority", 3),
                    0,
                    item.get("project"),
                    item.get("tags"),
                    item.get("confidence_owner"),
                    item.get("confidence_date"),
                    item.get("confidence_priority"),
                    0,
                    None,
                    base_order + idx + 1,
                    source_note_id,
                ),
            )
            item["id"] = cur.lastrowid
            item["done"] = False
            item["is_recurring"] = False
            item["source_note_id"] = source_note_id
            item["sort_order"] = base_order + idx + 1
            saved.append(item)
    return saved


def get_all_action_items() -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM action_items ORDER BY priority ASC, due_date ASC NULLS LAST"
        ).fetchall()
        return [dict(r) for r in rows]


def get_todays_plan() -> list[dict]:
    today = datetime.utcnow().date().isoformat()
    with get_conn() as conn:
        rows = conn.execute(
            """SELECT * FROM action_items
               WHERE done = 0 AND (priority = 1 OR due_date <= ?)
               ORDER BY sort_order ASC""",
            (today,),
        ).fetchall()
        return [dict(r) for r in rows]


def update_action_item(item_id: int, fields: dict) -> Optional[dict]:
    allowed = {"done", "priority", "due_date", "owner", "project", "task",
               "is_recurring", "recur_interval"}
    updates = {k: v for k, v in fields.items() if k in allowed and v is not None}
    if not updates:
        return None
    set_clause = ", ".join(f"{k} = ?" for k in updates)
    values = list(updates.values()) + [item_id]
    with get_conn() as conn:
        conn.execute(f"UPDATE action_items SET {set_clause} WHERE id = ?", values)
        row = conn.execute("SELECT * FROM action_items WHERE id = ?", (item_id,)).fetchone()
        return dict(row) if row else None


def complete_and_recur(item_id: int) -> Optional[dict]:
    """
    Mark an item done. If it is recurring, create the next occurrence
    and return it; otherwise return None.
    """
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM action_items WHERE id = ?", (item_id,)).fetchone()
        if not row:
            return None
        item = dict(row)
        conn.execute("UPDATE action_items SET done = 1 WHERE id = ?", (item_id,))

        if not item["is_recurring"] or not item["recur_interval"]:
            return None

        # Calculate next due date
        interval = item["recur_interval"]
        base = date.fromisoformat(item["due_date"]) if item["due_date"] else date.today()
        if interval == "daily":
            next_due = base + timedelta(days=1)
        elif interval == "weekly":
            next_due = base + timedelta(weeks=1)
        elif interval == "monthly":
            month = base.month + 1 if base.month < 12 else 1
            year = base.year + (1 if base.month == 12 else 0)
            next_due = base.replace(year=year, month=month)
        else:
            return None

        row2 = conn.execute("SELECT COALESCE(MAX(sort_order), 0) FROM action_items").fetchone()
        cur = conn.execute(
            """INSERT INTO action_items
               (task, owner, due_date, priority, done, project, tags,
                confidence_owner, confidence_date, confidence_priority,
                is_recurring, recur_interval, sort_order, source_note_id)
               VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 1, ?, ?, ?)""",
            (
                item["task"], item["owner"], next_due.isoformat(),
                item["priority"], item["project"], item["tags"],
                item["confidence_owner"], item["confidence_date"], item["confidence_priority"],
                interval, row2[0] + 1, item["source_note_id"],
            ),
        )
        new_row = conn.execute("SELECT * FROM action_items WHERE id = ?", (cur.lastrowid,)).fetchone()
        return dict(new_row)


def update_sort_orders(ordered_ids: list[int]) -> None:
    with get_conn() as conn:
        for idx, item_id in enumerate(ordered_ids):
            conn.execute("UPDATE action_items SET sort_order = ? WHERE id = ?", (idx, item_id))


def bulk_update_done(ids: list[int], done: bool) -> int:
    with get_conn() as conn:
        placeholders = ",".join("?" * len(ids))
        cur = conn.execute(
            f"UPDATE action_items SET done = ? WHERE id IN ({placeholders})",
            [int(done)] + ids,
        )
        return cur.rowcount


def bulk_delete(ids: list[int]) -> int:
    with get_conn() as conn:
        placeholders = ",".join("?" * len(ids))
        cur = conn.execute(
            f"DELETE FROM action_items WHERE id IN ({placeholders})", ids
        )
        return cur.rowcount


def delete_action_item(item_id: int) -> bool:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM action_items WHERE id = ?", (item_id,))
        return cur.rowcount > 0


def search_action_items(query: str) -> list[dict]:
    pattern = f"%{query}%"
    with get_conn() as conn:
        rows = conn.execute(
            """SELECT * FROM action_items
               WHERE task LIKE ? OR owner LIKE ? OR project LIKE ? OR tags LIKE ?
               ORDER BY priority ASC, due_date ASC NULLS LAST""",
            (pattern, pattern, pattern, pattern),
        ).fetchall()
        return [dict(r) for r in rows]


def get_open_tasks_count() -> int:
    today = datetime.utcnow().date().isoformat()
    with get_conn() as conn:
        row = conn.execute(
            "SELECT COUNT(*) FROM action_items WHERE done = 0 AND (priority = 1 OR due_date <= ?)",
            (today,),
        ).fetchone()
        return row[0]


def get_completion_stats() -> dict:
    """Return task counts for the progress dashboard card."""
    with get_conn() as conn:
        total = conn.execute("SELECT COUNT(*) FROM action_items").fetchone()[0]
        done  = conn.execute("SELECT COUNT(*) FROM action_items WHERE done = 1").fetchone()[0]
        return {"total": total, "done": done, "open": total - done}
