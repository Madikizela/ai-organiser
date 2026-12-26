"""
AI interactions via Groq (free tier, no credit card).
The API key is read from the environment (GROQ_API_KEY).

Groq's API is OpenAI-compatible so we use the openai SDK
pointed at Groq's base URL.
"""

import os
import json
from openai import OpenAI

_client: OpenAI | None = None
MODEL = "openai/gpt-oss-120b"


def get_client() -> OpenAI:
    global _client
    if _client is None:
        api_key = os.getenv("GROQ_API_KEY")
        if not api_key:
            raise EnvironmentError(
                "GROQ_API_KEY is not set. "
                "Add it to your .env file and restart the server."
            )
        _client = OpenAI(
            api_key=api_key,
            base_url="https://api.groq.com/openai/v1",
        )
    return _client


# ── Note processing ───────────────────────────────────────────────────────────

NOTES_SYSTEM_PROMPT = """
You are a personal organiser assistant.
Given raw notes (meeting notes, voice transcripts, to-do dumps or any messy text),
return a JSON object with three keys:

1. "summary" – a concise 2-to-4 sentence summary of the notes.

2. "tags" – a comma-separated string of 1-3 short category labels for the whole note,
   chosen from: client work, personal, study, health, finance, admin, project, meeting, other.
   Example: "client work, meeting"

3. "action_items" – a list of extracted tasks. Each item is an object with:
   - "task"                : string   – clear, actionable description.
   - "owner"               : string | null – who is responsible, if mentioned.
   - "due_date"            : string | null – ISO-8601 (YYYY-MM-DD) or null.
                             Resolve relative references using today's date in the message.
   - "priority"            : integer  – 1 (high), 2 (medium), 3 (low).
   - "project"             : string | null – short project/category label.
   - "confidence_owner"    : integer  – 0-100. How confident you are the owner is correct.
                             100 = explicitly named. 50 = implied. 0 = no signal, set null.
   - "confidence_date"     : integer  – 0-100. How confident you are the due date is correct.
                             100 = explicit date. 70 = clear relative reference. 30 = vague.
                             0 = no date signal, set null.
   - "confidence_priority" : integer  – 0-100. How confident you are in the priority level.
                             100 = explicitly stated. 60 = strong urgency words. 30 = inferred.

Rules:
- Return only valid JSON. No markdown fences, no extra text.
- If there are no action items, return an empty list.
- Do not invent tasks not implied by the notes.
- When an owner is ambiguous (e.g. "we should"), set owner to null and confidence_owner to 0.
- Today's date is provided in the user message.
""".strip()


def process_notes(raw_text: str, today: str) -> dict:
    """
    Summarise notes, tag them, and extract action items with confidence scores.
    Returns a dict with keys: summary, tags, action_items.
    """
    client = get_client()
    user_message = f"Today's date: {today}\n\nNotes:\n{raw_text}"

    response = client.chat.completions.create(
        model=MODEL,
        messages=[
            {"role": "system", "content": NOTES_SYSTEM_PROMPT},
            {"role": "user", "content": user_message},
        ],
        temperature=0.2,
        response_format={"type": "json_object"},
    )

    raw = response.choices[0].message.content
    try:
        result = json.loads(raw)
    except json.JSONDecodeError as e:
        raise ValueError(f"Model returned non-JSON output: {raw}") from e

    if "summary" not in result or "action_items" not in result:
        raise ValueError(f"Unexpected response shape: {result}")

    return result


# ── Duplicate detection ───────────────────────────────────────────────────────

def find_duplicates(new_items: list[dict], existing_items: list[dict]) -> list[dict]:
    """
    Simple similarity check: flag a new item as a potential duplicate if its
    task text shares more than 60% of words with an existing open task.
    Returns a list of {new_task, existing_id, existing_task} dicts.
    """
    duplicates = []
    for new in new_items:
        new_words = set(new["task"].lower().split())
        for ex in existing_items:
            if ex["done"]:
                continue
            ex_words = set(ex["task"].lower().split())
            if not new_words or not ex_words:
                continue
            overlap = len(new_words & ex_words) / max(len(new_words), len(ex_words))
            if overlap > 0.6:
                duplicates.append({
                    "new_task": new["task"],
                    "existing_id": ex["id"],
                    "existing_task": ex["task"],
                    "similarity": round(overlap * 100),
                })
                break
    return duplicates


# ── Chat / Q&A ────────────────────────────────────────────────────────────────

CHAT_SYSTEM_PROMPT = """
You are a helpful assistant for a personal organiser app.
You are given all stored notes (summaries) and action items.
Answer the user's question conversationally and concisely using only the data provided.
If the answer is not in the data, say so honestly — do not invent information.
Today's date is provided in the user message.
""".strip()


def chat_with_notes(question: str, notes: list[dict], items: list[dict], today: str) -> str:
    client = get_client()

    # Keep context under token limit: use last 5 notes and cap items at 40
    recent_notes = notes[:5]
    # Prioritise open items, then fill with done items up to 40 total
    open_items = [i for i in items if not i["done"]][:35]
    done_items  = [i for i in items if i["done"]][:5]
    context_items = open_items + done_items

    notes_text = "\n\n".join(
        f"Note {n['id']} ({n['created_at'][:10]}):\n  Summary: {n['summary']}"
        f"{chr(10) + '  Tags: ' + n['tags'] if n.get('tags') else ''}"
        for n in recent_notes
    ) or "No notes stored yet."

    items_text = "\n".join(
        f"- [{'done' if i['done'] else 'open'}] {i['task']}"
        f"{' | owner: ' + i['owner'] if i['owner'] else ''}"
        f"{' | due: ' + i['due_date'] if i['due_date'] else ''}"
        f"{' | project: ' + i['project'] if i['project'] else ''}"
        f" (priority {i['priority']})"
        for i in context_items
    ) or "No action items stored yet."

    total_items = len(items)
    shown_items = len(context_items)
    footer = f"\n\n(Showing {shown_items} of {total_items} total tasks)" if total_items > shown_items else ""

    context = f"TODAY: {today}\n\n--- RECENT NOTES (last 5) ---\n{notes_text}\n\n--- ACTION ITEMS ---\n{items_text}{footer}"

    response = client.chat.completions.create(
        model=MODEL,
        messages=[
            {"role": "system", "content": CHAT_SYSTEM_PROMPT},
            {"role": "user", "content": f"{context}\n\nQuestion: {question}"},
        ],
        temperature=0.3,
    )
    return response.choices[0].message.content.strip()


# ── Weekly digest ─────────────────────────────────────────────────────────────

DIGEST_SYSTEM_PROMPT = """
You are a personal assistant writing a weekly digest for the user.
You are given all their stored notes and action items.
Write a friendly, plain-English summary covering:
1. What was completed this week (done tasks).
2. What is overdue or high priority and still open.
3. What is coming up in the next 7 days.
4. One encouraging closing sentence.
Keep it concise — no more than 200 words. No markdown headers, just flowing paragraphs.
Today's date is provided in the message.
""".strip()


def generate_digest(notes: list[dict], items: list[dict], today: str) -> str:
    client = get_client()

    # Cap to avoid token limit
    done_items = [i for i in items if i["done"]][:20]
    open_items = [i for i in items if not i["done"]][:30]

    done_text = "\n".join(f"- {i['task']}" for i in done_items) or "None."
    open_text = "\n".join(
        f"- {i['task']} (due: {i['due_date'] or 'no date'}, priority: {i['priority']})"
        for i in open_items
    ) or "None."

    total_open = len([i for i in items if not i["done"]])
    shown_open = len(open_items)
    note = f"\n(Note: showing {shown_open} of {total_open} open tasks)" if total_open > shown_open else ""

    context = (
        f"TODAY: {today}\n\n"
        f"COMPLETED TASKS:\n{done_text}\n\n"
        f"OPEN TASKS:\n{open_text}{note}"
    )

    response = client.chat.completions.create(
        model=MODEL,
        messages=[
            {"role": "system", "content": DIGEST_SYSTEM_PROMPT},
            {"role": "user", "content": context},
        ],
        temperature=0.4,
    )
    return response.choices[0].message.content.strip()
