from pydantic import BaseModel
from typing import Optional


class ActionItem(BaseModel):
    id: Optional[int] = None
    task: str
    owner: Optional[str] = None
    due_date: Optional[str] = None
    priority: int = 3
    done: bool = False
    project: Optional[str] = None
    tags: Optional[str] = None           # comma-separated auto-tags
    confidence_owner: Optional[int] = None   # 0-100
    confidence_date: Optional[int] = None    # 0-100
    confidence_priority: Optional[int] = None  # 0-100
    is_recurring: bool = False
    recur_interval: Optional[str] = None  # daily | weekly | monthly
    source_note_id: Optional[int] = None


class Note(BaseModel):
    id: Optional[int] = None
    raw_text: str
    summary: Optional[str] = None
    tags: Optional[str] = None
    created_at: Optional[str] = None


class ProcessRequest(BaseModel):
    text: str


class ProcessResponse(BaseModel):
    note_id: int
    summary: str
    tags: Optional[str] = None
    action_items: list[ActionItem]
    duplicates: list[dict] = []


class UpdateItemRequest(BaseModel):
    task: Optional[str] = None
    done: Optional[bool] = None
    priority: Optional[int] = None
    due_date: Optional[str] = None
    owner: Optional[str] = None
    project: Optional[str] = None
    is_recurring: Optional[bool] = None
    recur_interval: Optional[str] = None


class BulkUpdateRequest(BaseModel):
    ids: list[int]
    done: Optional[bool] = None


class BulkDeleteRequest(BaseModel):
    ids: list[int]


class ChatRequest(BaseModel):
    question: str


class ChatResponse(BaseModel):
    answer: str


class DigestResponse(BaseModel):
    digest: str
