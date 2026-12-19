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

---

## Feedback round after Milestone 1

### No emojis in the interface
**What:** Every emoji and symbol icon became a plain text label ("Close book", "Settings", "Delete", "Previous", "Next"). Theme configs no longer have an `emoji` field. The SVG cover emblems and falling petals stay, because they are artwork, not icons.
**Why:** Text alone looks cleaner and more like a real notebook.

### Bigger book
**What:** The toolbar moved onto one row, and the spread takes the height that's left (`(100dvh − 200px) × 1.4667`, up to 1400px wide). Pages grew from about 440×600 to about 513×700 on a 1440×900 screen. The closed cover grew as well.

### Always two facing pages
**What:** New diaries start with two pages, and the button is now "Add two pages" (`POST /books/{id}/pages?count=2`). A diary with an odd number of pages, such as one from before this change, gets one page added when opened.
**Why:** A single page next to a blank half looked unfinished.

### Name your diary
**What:** "Name your diary" sits in the new-diary form and in "Diary settings" inside the book. Renaming also works while a diary is locked, because the title shows on the shelf anyway.

### Lock code per diary
**What:** An optional code of 4 to 12 characters. The server keeps only a bcrypt hash. `POST /books/{id}/unlock` checks the code and returns a 6-hour **unlock token** (a JWT tied to that user and that book). Every request that reads or changes a locked diary's pages needs it in the `X-Book-Unlock` header; without it the server answers **423 Locked**.
**Why server-side:** Hiding pages only in the browser would not be a lock. Anyone with the login token could still fetch the text.
- The title and cover stay visible on the shelf, marked "Locked".
- Closing the book or leaving it forgets the unlock token and the page text in memory, so the code is needed again. The token lives in `sessionStorage`, so a reload in the same tab stays open, but a new tab asks again.
- Five wrong codes in a row means a 60-second wait (kept in memory; it moves to Redis with the other rate limits in Milestone 6).
- Changing or removing a code needs the current code, **or your account password** if you forgot it, so a forgotten code never loses a diary.
- Deleting a locked diary needs it unlocked first, because deleting destroys what's inside.
**Note for Milestone 4:** this lock is an access check, not encryption. End-to-end encryption will lock the content itself.

### Small dev migration
**What:** `add_missing_columns()` adds new nullable columns (like `books.lock_hash`) to an existing database on startup.
**Why:** `create_all` never alters existing tables, so diaries made before this change would crash the server. This is still a stopgap until Alembic.

## Feedback round 2: full-window pages, fixed-size pages, dustbin

### The open diary fills the window
**What:** Opening the book zooms the spread smoothly (about 0.7 s) into a full-window view, with a slim bar on top (close, title, writing style, theme, settings) and one at the bottom (page turning, "Add two pages", the dustbin). Closing zooms back to the cover. The spread is sized to the space that's left, so the pages always fill it whatever the window size. This replaces "Bigger book" above. Below 720px wide it shows one page at a time.
**Why:** The pages were still too small to write much on.

### Pages hold a fixed amount, like paper
**What:** A page no longer scrolls. When the writing reaches the bottom it carries on at the top of the next page, and the page turns by itself when needed. At the end of the diary, two new pages are added. A word that doesn't fit moves over whole. A long paste is split across as many pages as it needs. Typing in the middle of a full page is refused, and the page shows "This page is full".
**How:** After each change the editor checks whether the page overflows. If it does, it undoes that change and passes the extra text (`lib/pageFit.ts`, which uses a hidden copy of the page to measure how much fits) on to the next page. Keys typed while the page is turning, or while new pages are being created, are held and added in order, so nothing is lost even when typing fast. Remote changes from Yjs and IME composition are left alone.
**Why:** Endless scrolling inside a small page didn't feel like a diary.

### Dustbin
**What:** A small bin sits outside the book, at the bottom right. Clicking it asks which of the two open pages to throw away. The chosen page crumples into a ball and flies in an arc into the bin, whose lid opens and bumps shut. The page is then deleted, and a blank page is added if needed to keep facing pages even. Calm mode skips the animation.
**Why no undo:** Asking which page to throw away is already a deliberate step. An undo bin can come later if it's missed.
