# API and Database Reference

## API routes

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/health` | Server health check |
| `GET` | `/api/stats` | Count of urgent/overdue open tasks (used by nav badge) |
| `POST` | `/api/notes` | Process raw text — returns summary, tags, action items, duplicate warnings |
| `GET` | `/api/notes` | List all stored notes |
| `GET` | `/api/notes/{id}` | Get one note with its raw text |
| `DELETE` | `/api/notes/{id}` | Delete a note (action items from it remain) |
| `GET` | `/api/items` | List all action items (optional `?search=` for text search) |
| `GET` | `/api/items/today` | Open items where `due_date <= today` or `priority = 1` |
| `PATCH` | `/api/items/{id}` | Update task text, owner, due date, priority, project, done, recurring settings |
| `POST` | `/api/items/{id}/complete` | Mark done; if recurring, creates the next occurrence and returns it |
| `DELETE` | `/api/items/{id}` | Delete one action item |
| `POST` | `/api/items/bulk-update` | Mark multiple items done or open |
| `POST` | `/api/items/bulk-delete` | Delete multiple items |
| `POST` | `/api/items/reorder` | Persist drag-and-drop sort order for Today's Plan |
| `POST` | `/api/chat` | Ask a question — passes last 5 note summaries and up to 35 open tasks to the model |
| `GET` | `/api/digest` | Generate a weekly plain-English digest of done and open tasks |
| `GET` | `/api/export/csv` | Download all tasks as a CSV file |

---

## Database schema

### `notes`

| Column | Type | Description |
|---|---|---|
| `id` | INTEGER PK | Auto-increment |
| `raw_text` | TEXT | The original pasted text |
| `summary` | TEXT | AI-generated 2–4 sentence summary |
| `tags` | TEXT | Comma-separated auto-tags (e.g. "client work, meeting") |
| `created_at` | TEXT | UTC timestamp (ISO-8601) |

### `action_items`

| Column | Type | Description |
|---|---|---|
| `id` | INTEGER PK | Auto-increment |
| `task` | TEXT | Action item description |
| `owner` | TEXT \| NULL | Person responsible |
| `due_date` | TEXT \| NULL | ISO-8601 date string |
| `priority` | INTEGER | 1 = high, 2 = medium, 3 = low |
| `done` | INTEGER | 0 = open, 1 = done |
| `project` | TEXT \| NULL | Project or category label |
| `tags` | TEXT \| NULL | Tags inherited from the source note |
| `confidence_owner` | INTEGER \| NULL | Model's self-reported confidence in the owner (0–100) |
| `confidence_date` | INTEGER \| NULL | Model's self-reported confidence in the due date (0–100) |
| `confidence_priority` | INTEGER \| NULL | Model's self-reported confidence in the priority (0–100) |
| `is_recurring` | INTEGER | 0 = one-off, 1 = recurring |
| `recur_interval` | TEXT \| NULL | "daily", "weekly", or "monthly" |
| `sort_order` | INTEGER | Controls drag-and-drop order in Today's Plan |
| `source_note_id` | INTEGER \| NULL | FK → `notes.id` (SET NULL on note delete) |
