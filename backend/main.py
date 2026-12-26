"""
AI Organiser – FastAPI backend
Run with: uvicorn main:app --reload  (from the backend/ directory)
"""

import csv
import io
import logging
import traceback
from datetime import datetime
from pathlib import Path

logger = logging.getLogger("uvicorn.error")

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

import ai
import storage
from models import (
    ActionItem,
    BulkDeleteRequest,
    BulkUpdateRequest,
    ChatRequest,
    ChatResponse,
    DigestResponse,
    ProcessRequest,
    ProcessResponse,
    UpdateItemRequest,
)

# ── Bootstrap ──────────────────────────────────────────────────────────────────

load_dotenv(Path(__file__).parent.parent / ".env")
storage.init_db()

app = FastAPI(title="AI Organiser", version="3.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

FRONTEND_DIR = Path(__file__).parent.parent / "frontend"


# ── Health ─────────────────────────────────────────────────────────────────────

@app.get("/api/health")
def health():
    return {"status": "ok"}


# ── Stats ──────────────────────────────────────────────────────────────────────

@app.get("/api/stats")
def stats():
    counts = storage.get_completion_stats()
    counts["today_open"] = storage.get_open_tasks_count()
    return counts


# ── Notes ──────────────────────────────────────────────────────────────────────

@app.post("/api/notes", response_model=ProcessResponse)
def process_note(req: ProcessRequest):
    if not req.text.strip():
        raise HTTPException(status_code=400, detail="Note text cannot be empty.")

    today = datetime.utcnow().date().isoformat()

    try:
        result = ai.process_notes(req.text, today)
    except EnvironmentError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=502, detail=str(e))

    note_id = storage.save_note(req.text, result["summary"], result.get("tags"))
    saved_items = storage.save_action_items(result["action_items"], note_id)

    # Duplicate detection against existing open items
    existing = storage.get_all_action_items()
    duplicates = ai.find_duplicates(result["action_items"], existing)

    return ProcessResponse(
        note_id=note_id,
        summary=result["summary"],
        tags=result.get("tags"),
        action_items=[ActionItem(**item) for item in saved_items],
        duplicates=duplicates,
    )


@app.get("/api/notes")
def list_notes():
    return storage.get_all_notes()


@app.get("/api/notes/{note_id}")
def get_note(note_id: int):
    note = storage.get_note(note_id)
    if not note:
        raise HTTPException(status_code=404, detail="Note not found.")
    return note


@app.delete("/api/notes/{note_id}")
def delete_note(note_id: int):
    deleted = storage.delete_note(note_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Note not found.")
    return {"deleted": note_id}


# ── Action items ───────────────────────────────────────────────────────────────

@app.get("/api/items")
def list_items(search: str = ""):
    if search:
        return storage.search_action_items(search)
    return storage.get_all_action_items()


@app.get("/api/items/today")
def todays_plan():
    return storage.get_todays_plan()


@app.patch("/api/items/{item_id}")
def update_item(item_id: int, req: UpdateItemRequest):
    updated = storage.update_action_item(item_id, req.model_dump(exclude_none=True))
    if not updated:
        raise HTTPException(status_code=404, detail="Item not found.")
    return updated


@app.post("/api/items/{item_id}/complete")
def complete_item(item_id: int):
    """Mark done. If recurring, returns the new next occurrence."""
    next_item = storage.complete_and_recur(item_id)
    return {"next_item": next_item}


@app.delete("/api/items/{item_id}")
def delete_item(item_id: int):
    deleted = storage.delete_action_item(item_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Item not found.")
    return {"deleted": item_id}


# ── Bulk ───────────────────────────────────────────────────────────────────────

@app.post("/api/items/bulk-update")
def bulk_update(req: BulkUpdateRequest):
    if req.done is None:
        raise HTTPException(status_code=400, detail="No update fields provided.")
    count = storage.bulk_update_done(req.ids, req.done)
    return {"updated": count}


@app.post("/api/items/bulk-delete")
def bulk_delete(req: BulkDeleteRequest):
    count = storage.bulk_delete(req.ids)
    return {"deleted": count}


# ── Reorder ────────────────────────────────────────────────────────────────────

@app.post("/api/items/reorder")
def reorder_items(ordered_ids: list[int]):
    storage.update_sort_orders(ordered_ids)
    return {"ok": True}


# ── Chat ───────────────────────────────────────────────────────────────────────

@app.post("/api/chat", response_model=ChatResponse)
def chat(req: ChatRequest):
    if not req.question.strip():
        raise HTTPException(status_code=400, detail="Question cannot be empty.")
    today = datetime.utcnow().date().isoformat()
    notes = storage.get_all_notes()
    items = storage.get_all_action_items()
    try:
        answer = ai.chat_with_notes(req.question, notes, items, today)
    except EnvironmentError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        logger.error("Chat error: %s\n%s", e, traceback.format_exc())
        raise HTTPException(status_code=500, detail=f"Chat failed: {str(e)}")
    return ChatResponse(answer=answer)


# ── Weekly digest ──────────────────────────────────────────────────────────────

@app.get("/api/digest", response_model=DigestResponse)
def digest():
    today = datetime.utcnow().date().isoformat()
    notes = storage.get_all_notes()
    items = storage.get_all_action_items()
    try:
        text = ai.generate_digest(notes, items, today)
    except EnvironmentError as e:
        raise HTTPException(status_code=503, detail=str(e))
    return DigestResponse(digest=text)


# ── Export ─────────────────────────────────────────────────────────────────────

@app.get("/api/export/csv")
def export_csv():
    items = storage.get_all_action_items()
    output = io.StringIO()
    writer = csv.DictWriter(
        output,
        fieldnames=["id", "task", "owner", "due_date", "priority", "done",
                    "project", "tags", "confidence_owner", "confidence_date",
                    "confidence_priority", "is_recurring", "recur_interval"],
        extrasaction="ignore",
    )
    writer.writeheader()
    for item in items:
        item["done"] = "yes" if item["done"] else "no"
        item["is_recurring"] = "yes" if item["is_recurring"] else "no"
        item["priority"] = {1: "High", 2: "Medium", 3: "Low"}.get(item["priority"], item["priority"])
        writer.writerow(item)
    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=tasks.csv"},
    )


# ── Frontend ───────────────────────────────────────────────────────────────────

app.mount("/static", StaticFiles(directory=FRONTEND_DIR), name="static")


@app.get("/{full_path:path}", include_in_schema=False)
def serve_frontend(full_path: str):
    return FileResponse(FRONTEND_DIR / "index.html")
