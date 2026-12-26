# AI Organiser

A small AI-powered tool that turns messy notes into structured action items and keeps them in one place.

Paste in meeting notes, a voice-note transcript, a to-do dump — anything messy. The app extracts a summary and a list of action items, each with an owner, due date, priority score and project label, and stores them so you can track what is due, what is done and what needs your attention today.

Built as the mini project for The Innoverse junior developer application. The brief asked for creativity, working software and honest use of AI — this README covers all three.

> This app touches all three layers The Innoverse works on: it automates the extraction of action items from unstructured text (processes), it is a working AI product with a backend API, persistent storage and a polished frontend (products), and it is designed to be practically useful to an individual every day (people). The confidence score feature reflects something The Innoverse explicitly values — giving the user the judgement to know when to trust AI output and when to verify it.

---

## Screenshot

![AI Organiser — Paste Notes view](docs/screenshot.png)

> If the screenshot is not visible, run the app locally and open `http://localhost:8000`.

---

## What it does

**Paste Notes** — paste any raw text and press Analyse, or press `Ctrl+Enter`. The model returns a 2–4 sentence summary, 1–3 auto-tags (e.g. "client work, meeting"), and every action item it found — each with an owner, due date, priority (1 high / 2 medium / 3 low) and project label. Each owner and due date also carries a confidence score so you can see where to verify manually (see [Confidence scores](#confidence-scores) below).

**Today's Plan** — shows all open tasks where `due_date <= today` or `priority = 1`. That means overdue tasks, tasks due today, and high-priority tasks with no date, all in one view. Sections are grouped by Overdue / Due Today / High Priority, or switch to group by project. Drag the ⠿ handle to reorder within a section. A badge on the nav button shows the count at a glance.

**All Tasks** — the full list, searchable by task text, owner, project or tag. Filter by open/done and by priority. Select multiple tasks to mark done or delete in one go. Export everything to CSV.

**Ask AI** — a chat interface where you can ask plain-English questions about your stored notes and tasks. The model receives up to 35 open tasks and the last 5 note summaries as context. Pasted note text and stored data sent to Ask AI are transmitted to Groq's API — see [Privacy](#privacy) below.

**Note History** — every note you have processed, with its summary and tags. View the raw original text or delete notes you no longer need.

**Recurring tasks** — when you edit any task you can mark it as recurring (daily, weekly or monthly). When you tick it done, the next occurrence is created automatically with the next due date.

**Browser reminders** — click the 🔔 bell in the header to enable native browser notifications. The app checks your tasks on a schedule you choose (15 min to 2 hrs) and fires a notification listing any overdue or due-today tasks. Click the notification to jump straight to Today's Plan. Settings persist in `localStorage`.

**Weekly digest** — the 📊 button generates a plain-English paragraph summarising what is done, what is overdue, and what is coming up in the next 7 days.

---

## Privacy

When you process notes or use Ask AI, the following data is sent to [Groq's API](https://groq.com):

- The raw text you pasted (note processing)
- Summaries of your last 5 notes and up to 35 task descriptions (Ask AI)

Nothing is sent to Groq during browsing, filtering or export. Reminder settings and notification logs are stored only in your browser's `localStorage` and never leave your machine. All other data lives in `backend/organiser.db` on your computer.

---

## How to run it

**You need:** Python 3.11+ and a free Groq API key. Get one at [console.groq.com](https://console.groq.com) — no credit card required.

```bash
# 1. Clone the repo
git clone https://github.com/Madikizela/ai-organiser.git
cd ai-organiser

# 2. Create and activate a virtual environment
python -m venv venv
venv\Scripts\activate        # Windows
# source venv/bin/activate   # macOS / Linux

# 3. Install dependencies
pip install -r requirements.txt

# 4. Add your API key
copy .env.example .env       # Windows
# cp .env.example .env       # macOS / Linux
# Open .env and paste your Groq key after GROQ_API_KEY=

# 5. Start the server (from the backend/ folder)
cd backend
uvicorn main:app --reload
```

Open **http://localhost:8000** in your browser. The backend serves the frontend, so one command is all you need.

---

## The decisions I made and why

### One server, no build step

I chose FastAPI serving a plain HTML/CSS/JS frontend rather than a separate React app. This keeps the run instructions to a single command and removes the need for Node.js, npm, or a build step. The trade-off is no component framework, but for a tool at this scale vanilla JS is easier to read, easier to run, and faster to change.

### SQLite for persistence

SQLite requires no setup, runs in-process, and produces a single file (`backend/organiser.db`). For a personal organiser that one person runs locally this is the right fit. The entire database layer is isolated in `storage.py`, so switching to PostgreSQL later would be a contained change.

### Groq as the AI provider

Groq offers a free API tier with no credit card required, which means anyone can clone this repo and run it without spending anything. The model I used (`openai/gpt-oss-120b`) handles structured JSON extraction and conversational Q&A well enough for this scope. Groq's API is OpenAI-compatible, so the integration uses the standard `openai` Python SDK pointed at Groq's base URL — one line of configuration.

### Letting the model infer priority and owners, not keyword rules

I could have written rules like "if the note contains 'urgent' set priority = 1". Instead I let the model assign priority from full context — urgency words, deadline proximity, explicit statements. The same applies to owners: the model understands that "we should sort this out" means no clear owner, while "James will handle the deployment" means owner = James. Rule-based systems break on that kind of variation constantly.

### Confidence scores {#confidence-scores}

The model is asked to return a self-reported confidence score (0–100) alongside each owner and due date. These scores are not externally calibrated — they reflect the model's own assessment of how certain it was:

| Score | Dot colour | Meaning |
|---|---|---|
| 70–100 | 🟢 Green | Explicitly stated in the text |
| 40–69 | 🟡 Yellow | Implied or inferred — worth a glance |
| 0–39 | 🔴 Red | Guessed from weak signals — verify before acting |

Showing these scores on every task card makes the AI's uncertainty visible rather than hiding it. That said, a confident score does not guarantee correctness — it only means the model thought it was right.

### Injecting today's date into the user message

Relative references like "tomorrow" or "next Friday" produced wrong due dates in early testing because the model had no anchor. The fix is in `ai.py`: today's date is passed as the first line of every user message:

```python
user_message = f"Today's date: {today}\n\nNotes:\n{raw_text}"
```

The system prompt refers the model to that date but does not contain it directly. With this in place, relative references resolve correctly against the actual current date on every call.

### Today's Plan as the creative organisational layer

The brief asked for something beyond just storing action items. The Today's Plan view automatically surfaces tasks where `due_date <= today OR priority = 1` — meaning overdue tasks, tasks due today, and high-priority tasks without a date. Tasks are grouped into collapsible sections (Overdue / Due Today / High Priority) and the user can drag to reorder within each section. A project-grouped view is one toggle away.

---

## How I used AI to build it

I used Kiro (an AI coding assistant) to scaffold the initial project structure — the FastAPI routes, the SQLite storage layer, the extraction system prompt, and the frontend layout. Working with it looked like this in practice:

- I described what I wanted each module to do and reviewed every file it generated before accepting it.
- I rewrote the system prompt several times based on what the model actually returned when I tested it against the sample notes.
- I used it to generate the drag-and-drop reorder implementation. The first version got the drop target calculation wrong — when dragging an item downward, it was inserted before the target instead of after. I read through the event handler code, identified that the `dragover` and `drop` listeners were not checking the drag direction, and rewrote those two handlers with a `getBoundingClientRect()` midpoint check to fix it.
- I wrote the three sample note sets myself, deliberately covering different scenarios.

The AI generated boilerplate faster than I could have written it by hand. The parts that required judgement — the system prompt wording, the data model, what the Today's Plan query should actually return — I worked out myself.

---

## A place I didn't give the model enough context, and what I did about it

**The problem:** When I tested against `sample2_voice_note_dump.txt` — a solo voice note with references like "tomorrow" and "end of this month" — the extracted due dates were wrong. A note recorded on a Wednesday was producing a due date of "tomorrow" as a fixed historical date from the model's training data, not the actual next day.

**Root cause:** I hadn't given the model the context it needed. Without knowing the current date, it had no anchor for relative references.

**The fix:** I added today's date as the first line of the user message on every call:

```
Before:
Notes:
okay so this is just me thinking out loud...

After:
Today's date: 2026-12-26

Notes:
okay so this is just me thinking out loud...
```

After this change, "tomorrow" correctly resolved to `2026-12-27` and "end of this month" to `2026-12-31`. I verified by processing all three sample sets and checking every extracted date against what I expected.

---

## What I would improve with more time

**Email digest.** The app already generates a weekly digest on demand. Sending it automatically by email each morning (via something like SendGrid) would make it genuinely ambient — you'd see your tasks before opening the app.

**Undo.** Deleting a task or note is currently permanent. A soft-delete with a brief undo window would prevent accidental data loss.

**Project board view.** A kanban-style view grouping tasks by project, useful when juggling multiple parallel workstreams.

**User accounts and cloud hosting.** The app is single-user and local. Adding auth and a hosted database would make it shareable across devices.

**Semantic search.** The current search is literal string matching. Embedding-based search would let you find tasks by meaning rather than exact words.

---

## Sample notes

Three test sets are in the `samples/` folder. I tested the app against all three before submitting.

| File | Scenario | Key extraction challenges |
|---|---|---|
| `sample1_team_standup.txt` | Team standup with four named attendees and a Wednesday demo deadline | Multiple owners, mixed urgency, implicit due dates ("EOD", "this week") |
| `sample2_voice_note_dump.txt` | Solo voice-note brain-dump with no clear owners and only relative dates | Relative date resolution, no owners to assign, varied priority signals |
| `sample3_client_meeting.txt` | Client meeting with a designer, a launch date and several open threads | Named external client, tasks split across two people, a fixed launch deadline |

---

## Project structure

```
ai-organiser/
├── backend/
│   ├── main.py        FastAPI app — all API routes
│   ├── ai.py          Groq integration — note processing, chat, digest
│   ├── storage.py     SQLite persistence — all database interactions
│   └── models.py      Pydantic request/response schemas
├── frontend/
│   ├── index.html     App shell and layout
│   ├── style.css      All styles, dark and light themes
│   └── app.js         All frontend logic including reminders
├── samples/           Three test note sets
├── docs/              Screenshots and extended reference
├── .env.example       API key template
├── .gitignore
├── requirements.txt
└── README.md
```

---

## Where data is stored

### SQLite database — `backend/organiser.db`

All notes and tasks are stored permanently in a single file on your computer. It has two tables:

| Table | Contents |
|---|---|
| `notes` | Raw text, AI summary, auto-tags, timestamp |
| `action_items` | Task text, owner, due date, priority, project, done status, confidence scores, recurring settings |

The file persists across server restarts and reboots.

### Browser localStorage — reminder settings only

Reminder preferences (on/off, interval, scope, notification log) are stored in your browser under the key `ai-organiser-reminders`. They are not part of the database.

### Backup

Copy `backend/organiser.db`. That one file is a complete backup of all your notes and tasks.

---

## Extended reference

API route listing and database schema details are in [`docs/reference.md`](docs/reference.md).
