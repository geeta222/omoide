# Omoide – Decisions 🧭

> Every time we choose something, we write **what** we chose and **why**.
> Newest at the bottom. These are your interview answers.

---

## Milestone 0 – Setup

### Monorepo with `frontend/` and `backend/`
**What:** One repo, two folders, one `docker-compose.yml`.
**Why:** One place for issues, one CI pipeline, and a page format change (Yjs data) can touch both sides in a single commit.

### SQLite for local dev, PostgreSQL in Docker and production
**What:** `OMOIDE_DATABASE_URL` defaults to SQLite. Docker Compose points it at PostgreSQL.
**Why:** You can run the backend and its tests with zero setup, even without Docker. All models use portable SQLAlchemy types (`Uuid`, `LargeBinary`, a UTC-aware datetime type), so the same code runs on both.
**Gotcha found:** SQLite drops time zones, so the browser showed UTC times as local times. Fixed with a `UTCDateTime` column type and a test (`test_timestamps_are_utc_aware`).

### Tables created on startup (no Alembic yet)
**What:** `Base.metadata.create_all()` runs when the app starts.
**Why:** The schema is still changing every week. **Before the first deploy with real users, switch to Alembic migrations**, because `create_all` never changes a table that already exists.

### Redis is in Compose but unused
**Why:** The build plan needs it in Milestone 3 (pub/sub for live collaboration) and Milestone 6 (ARQ job queue). Starting it now means the local setup won't change later.

### CI on every push
**What:** GitHub Actions runs `ruff`, `pytest`, `tsc`, `vitest` and `vite build`.
**Why:** It catches broken builds before they reach `main`.

---

## Milestone 1 – The Diary

### Own auth in FastAPI (bcrypt + JWT) instead of Supabase Auth, for now
**What:** `/api/auth/signup` and `/api/auth/login` return a signed token. Passwords are hashed with bcrypt.
**Why:** Everything runs locally with no cloud account, and the same server that checks tokens will check permissions on the WebSocket relay in Milestone 3.
**Trade-off:** We now store password hashes ourselves. The tables mirror `schema.sql` (`users` stands in for `auth.users` + `profiles`), so moving to Supabase Auth later only means verifying Supabase's JWT in `security.py`.

### Token in `localStorage` (bearer header), not a cookie
**Why:** The frontend (Cloudflare Pages) and the API (a VPS) live on different domains, and cross-site cookies are fiddly. A bearer token also works the same way for the WebSocket in Milestone 3.
**Trade-off:** An XSS bug could read the token. Mitigate with a strict CSP before launch, or move to an httpOnly cookie on a shared parent domain.

### Pages are stored as Yjs documents from day one
**What:** Each page is one `Y.Doc`. TipTap edits it through the Collaboration extension, and autosave `PUT`s `Y.encodeStateAsUpdate(doc)` as raw bytes to `/api/pages/{id}/snapshot`.
**Why:** Live collaboration (Milestone 3) and offline mode (Milestone 4, `y-indexeddb`) plug straight into a `Y.Doc`, so the editor never has to be rewritten.
**Why raw bytes:** The server stores them and **never decodes them**. That is exactly what the encrypted relay in Milestone 4 needs.

### Page docs live outside React (`lib/pageDocs.ts`)
**Why:** `react-pageflip` moves our page elements into its own wrapper div, so React can't safely add or remove pages inside a running flip book. We remount the book (a `key` built from the page ids) when pages change. Keeping docs and autosave state outside React means a remount just re-binds the editor, with no reload and no lost keystrokes.
**Also:** a page that **fails to load** is never editable, so an empty doc can't overwrite real writing.

### Autosave: debounce 900 ms, save the full state, retry on failure
**Why:** It's simple and correct. A page of text is a few KB. Milestone 3 switches to sending small incremental updates over the WebSocket. Unsaved pages are also flushed when the book closes and when the tab closes (`keepalive` fetch).

### Page turning with buttons and arrow keys, not drag
**What:** `useMouseEvents={false}`.
**Why:** Dragging to flip fights with selecting text and, later, drawing. Buttons and ←/→ (ignored while typing) are predictable.

### No `<StrictMode>`
**Why:** `react-pageflip` creates its PageFlip instance in an effect with no cleanup, and StrictMode's dev-only double mount breaks it.

### A theme is one config file
**What:** `src/themes/sakura.ts` and `autumn.ts` each hold the day and night colors, cover emblem and texture, and particle settings. `applyTheme()` writes the colors as CSS variables, and Tailwind classes read them (`bg-paper`, `text-accent`, ...).
**Why:** Adding Rainy Day or Winter later means one new file, with no component changes.

### Falling petals and leaves on one `<canvas>`
**Why:** Hundreds of DOM nodes would jank on cheap phones. The canvas is capped at 55 particles and 2× DPR, pauses when the tab is hidden, and is off in calm mode or when the OS asks for reduced motion.

### Fonts load only when needed
**What:** Each handwriting font is a dynamic `import('@fontsource/…')`, so it's its own chunk. Caveat is the default, so it loads up front. Opening the font picker loads the others for the live preview. Hovering a font previews it **on your real page** before you commit.
**Also:** the whole book screen (TipTap, Yjs, page-flip) is lazy-loaded, which cut the first download from ~900 KB to ~400 KB.

### Quote reminders inside the app
**What:** You set a time in Settings. The app shows a quote once a day at that time, or the next time you open it after that time. Quotes are real, attributed and seeded in the database.
**Why:** Push notifications need a service worker and a job queue (Milestone 6). This gives the feature now with zero infrastructure.

### Strangers get 404, never 403
**Why:** Same rule as the sharing spec: a friend "can't even tell that your other pages or books exist". All access checks go through `app/access.py` (the same idea as `private.book_role` / `page_role` in `schema.sql`), so Milestone 3 adds shares in **one place**.
