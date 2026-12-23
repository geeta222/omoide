# omoide · 思い出

A diary that looks and feels like a real book: themes with falling petals, handwriting fonts and page turning. Share a page or a whole diary with friends and write together live, end-to-end encrypted, and keep writing offline.

**Status:** Milestones 0 (setup), 1 (the diary), 2 (drawing and stickers), 3 (sharing and writing together), 4 (privacy and offline) and 5 (mood and smart search) are done. Milestone 6 (production-ready) is next. See [`build plan.md`](build%20plan.md).

## What works

- Sign up and log in. Each new account gets a first diary.
- A shelf with many diaries. Create, **name / rename**, delete, and pick a theme per diary.
- An optional **lock code** per diary. The server refuses its pages until the code is entered, and your account password can reset a forgotten code.
- A clean, readable app font (**Inter**, with **Newsreader** for headings). The diary pages keep their handwriting fonts.
- A book cover that opens and closes: the pages **grow out of the cover** when you open it and shrink back onto it when you close it. The diary always shows **two facing pages** (one at a time on phones), and "Add two pages" adds a whole spread.
- Opening a diary **fills the window** with big pages. Pages **turn like paper**. Only the book, a **close** button, **Previous / Next** arrows either side of the book and the **dustbin** stay on screen. Every other tool hangs in a **blind** at the top right: pull its cord and the tools drop down as small icons (point at one to see its name); it stays down while you use the tools and goes back up when you tap the cord again. Pages hold a **fixed amount** like real paper: writing carries on onto the next page, turning the page and adding new ones when needed.
- A little **dustbin** beside the book: pick a page to **tear out**. It asks whether to tear out the whole sheet (the front and back of the same paper) or only that side, then rips the page from the spine and drops it in the bin.
- **Sakura** (falling petals) and **Autumn** (falling maple leaves) themes, each with a **night mode**.
- **Calm mode** turns off all motion. It also switches on automatically when the OS is set to reduce motion.
- Handwriting fonts: Caveat, Dancing Script, Homemade Apple and Indie Flower. Hover a font to preview it on your page.
- **Letter styling**: **bold**, *italic*, underline, bigger / smaller letters, and a colour for any letter, word or line (the page's ink, or any colour from the colour chooser).
- **Eight papers** per page: lined, plain, dotted, grid, handmade, kraft, a **sakura frame** with binder rings, and **scrapbook** with a denim star and a gold clip.
- A **cover collection** (kitties, Starry Night, pixel blossom, pink tiles, meadow, sea, denim, gingham, and more) and a **background picture** of your choice behind the book, with a "Soften" slider. You can also use your own photo, kept on your device only.
- A date and time bar on every page.
- **Drawing** on any page: pen, highlighter and eraser, black or any colour from the colour chooser, and three sizes, with undo. Lines are smoothed as you draw and kept small when saved. The open book is **one surface**: a line, the eraser, the laser pen and stickers all carry on across the middle onto the facing page.
- **Stickers**: a starter pack of glossy pastel stickers, or **your own pictures**. Paste a picture (Ctrl+V) or pick a file: a plain background is removed automatically, and you can cut it out by hand (lasso, erase, restore). Move, resize, turn and peel stickers off. Your pictures are kept in **My stickers** to use again.
- The writing editor (TipTap). Each page is a **Yjs document** and **autosaves** with no Save button.
- A daily quote reminder at a time you choose.

**Sharing and writing together**

- **Share** a whole diary or one page, **read only** or **read + write**, with an invite link that expires (1, 3 or 7 days) and works once. Change access or remove a friend anytime from "Shared with".
- Friends see **only** what was shared. A diary shared with you shows up under "Shared with you".
- **Live writing** over WebSockets: friends' cursors, a "Rahul is here" bubble, and each person's writing underlined in their colour. Undo only undoes your own changes.
- A **laser pen** in red or any colour you choose: drag on a page to draw a glowing line that fades away, and friends on the page see it live. Nothing is saved.
- The server checks every update, so a read-only friend can't write even with a custom client. Removing a friend disconnects them instantly. With Redis, friends on different servers still see each other.

**Privacy and offline**

- **End-to-end encrypted**: pages, drawings and sticker pictures are encrypted in the browser (Web Crypto) before they're sent. The server stores and relays only ciphertext. Removing a friend changes the keys.
- A **recovery key** at sign-up resets a forgotten password without losing the diary. **Link a new device** by scanning a QR code from one you're signed in on.
- Open a locked diary with a **passkey** (fingerprint or face).
- **Offline**: pages are kept in the browser (IndexedDB), writing offline syncs when you're back, and the app is installable as a **PWA**.

**Mood and smart search** (optional, in Settings; runs on your device)

- Each page you write gets a **mood** (loved, happy, calm, sad, angry or anxious) a few seconds after you stop typing, used for the moods page, quotes and prompts.
- A **moods page**: a calendar where each day is filled with its mood's colour, and month-by-month bars (with a table view).
- **Smart search** on the shelf finds pages by meaning ("when was I stressed about exams?") and opens the diary at that page.
- The daily quote follows how your last few days felt, and an empty page's prompt does too.
- **Gentle check-ins**: if your pages have felt heavy for a while, a kind note points to free helplines. It can be dismissed or switched off.
- Two small open models run **in the browser** (in a Web Worker). Your writing never leaves the device for this. The models download once (about 91 MB) when you switch it on. What they read is kept on your device only, and only for your own diaries.

What stays readable by the server: diary titles, themes, page styles, dates and who has access. See `decisions.md`.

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

# End-to-end (two real browsers; starts its own API on :8100 and web app on :5180)
cd frontend && npx playwright install chromium   # once
cd frontend && npm run e2e

# Mood accuracy with the real models (downloads them once, about 91 MB)
cd frontend && node ai-eval/mood-eval.ts                 # the 100 sample entries
cd frontend && node ai-eval/mood-eval.ts my-entries.jsonl  # your own: {"text": ..., "mood": ...} per line
```

Set `E2E_SLOW=2.5` to run the test browsers 2.5× slower, like a busy CI machine. The e2e tests use `backend/.venv` on Windows. Elsewhere, set `E2E_PYTHON` to a Python that has the backend installed.

CI runs all of these on every push (`.github/workflows/ci.yml`).

## Layout

```
backend/            FastAPI
  app/main.py       app, CORS, startup (tables + quote seed)
  app/models.py     users, settings, books, pages, shares, invites, page_updates, passkeys, ...
  app/access.py     who can see or edit a book or page (owner or share)
  app/hub.py        live rooms + Redis pub/sub between servers
  app/envelope.py   the small plain header on every encrypted update
  app/routers/      auth, books, pages, shares, live (WebSocket), keys, passkeys, quotes
  tests/            pytest
frontend/           React + Vite + TypeScript + Tailwind
  src/themes/       one file per theme (colors, cover, particles)
  src/lib/pageDocs.ts   Yjs doc per page + IndexedDB + live relay
  src/lib/relay.ts      WebSocket client: catch-up, resend, encryption at send time
  src/lib/crypto.ts     Web Crypto helpers; keys.ts and sharing.ts use them
  src/components/   FlipBook, DiaryPage, PageEditor, StylePanel, FallingParticles, ...
  src/routes/       AuthRoute, Library (shelf), BookRoute, InviteRoute, LinkRoute
  e2e/              Playwright tests (two browsers)
docker-compose.yml  db (Postgres), redis, backend, frontend (nginx)
decisions.md        what we chose and why
```

## Before a real deploy

- Set a strong `OMOIDE_JWT_SECRET`.
- Switch from `create_all` to Alembic migrations (see `decisions.md`).
- Set `OMOIDE_WEBAUTHN_RP_ID` and `OMOIDE_WEBAUTHN_ORIGINS` to the real domain, and serve over HTTPS (Web Crypto and passkeys need a secure context away from localhost).
- Set `OMOIDE_REDIS_URL` when running more than one API server.
