# omoide · 思い出

A diary that looks and feels like a real book: themes with falling petals, handwriting fonts and page turning. Later milestones add sharing pages with friends and writing together live.

**Status:** Milestone 0 (setup) and Milestone 1 (the diary) are done. See [`build plan.md`](build%20plan.md).

## What works

- Sign up and log in. Each new account gets a first diary.
- A shelf with many diaries. Create, **name / rename**, delete, and pick a theme per diary.
- An optional **lock code** per diary. The server refuses its pages until the code is entered, and your account password can reset a forgotten code.
- A book cover that opens and closes. The diary always shows **two facing pages** (one at a time on phones), and "Add two pages" adds a whole spread.
- Opening a diary **zooms it to fill the window**. Pages hold a **fixed amount** like real paper: writing carries on onto the next page, turning the page and adding new ones when needed.
- A little **dustbin** beside the book: pick a page and watch it crumple and fly into the bin.
- **Sakura** (falling petals) and **Autumn** (falling maple leaves) themes, each with a **night mode**.
- **Calm mode** turns off all motion. It also switches on automatically when the OS is set to reduce motion.
- Handwriting fonts: Caveat, Dancing Script, Homemade Apple and Indie Flower. Hover a font to preview it on your page.
- Ink colors (black, blue, brown, pink) and paper (lined, plain, dotted), per page.
- A date and time bar on every page.
- The writing editor (TipTap). Each page is a **Yjs document** and **autosaves** with no Save button.
- A daily quote reminder at a time you choose.

## Run it

### Option A: with Docker (everything, including PostgreSQL and Redis)

```bash
docker compose up --build
# open http://localhost:8080
```

### Option B: without Docker (SQLite, two terminals)

```bash
# 1) API on :8000
cd backend
python -m venv .venv
.venv/Scripts/activate        # Windows  (macOS/Linux: source .venv/bin/activate)
pip install -r requirements-dev.txt
uvicorn app.main:app --reload

# 2) Web app on :5173 (proxies /api to :8000)
cd frontend
npm install
npm run dev
# open http://localhost:5173
```

API docs: http://localhost:8000/docs

## Tests

```bash
cd backend  && pytest -q && ruff check app tests
cd frontend && npm run typecheck && npm test && npm run build
```

CI runs all of these on every push (`.github/workflows/ci.yml`).

## Layout

```
backend/            FastAPI
  app/main.py       app, CORS, startup (tables + quote seed)
  app/models.py     users, settings, books, pages, quotes
  app/access.py     who can see or edit a book or page (sharing plugs in here)
  app/routers/      auth, books, pages (+ Yjs snapshot), quotes
  tests/            pytest
frontend/           React + Vite + TypeScript + Tailwind
  src/themes/       one file per theme (colors, cover, particles)
  src/lib/pageDocs.ts   Yjs doc per page + autosave
  src/components/   FlipBook, DiaryPage, PageEditor, StylePanel, FallingParticles, ...
  src/routes/       AuthRoute, Library (shelf), BookRoute
docker-compose.yml  db (Postgres), redis, backend, frontend (nginx)
decisions.md        what we chose and why
```

## Before a real deploy

- Set a strong `OMOIDE_JWT_SECRET`.
- Switch from `create_all` to Alembic migrations (see `decisions.md`).
