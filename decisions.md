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

## Milestone 3: Sharing and writing together

### Who can see what: one `shares` table, checked in one place
**What:** A `shares` row says who (`user_id`) can reach what (`book_id`, plus `page_id`, which is empty for a whole book) and how (`read` or `write`). One person has at most one row per book or page. Every check lives in `app/access.py` (`book_role`, `page_role`, `get_book`, `get_page`), which every router and the WebSocket use.
**Why:** If the rules were spread across routers, one forgotten check would leak a page. A whole-book share covers pages added later, because it points at the book and not at a list of pages.
- People who can't see something get **404**, not 403, so they can't even tell that a book or page exists. 403 only goes to friends who can see a thing but lack the right (for example, writing with read-only access).
- A friend who has only one page shared sees a book with just that page. Page numbers, page counts and the rest of the book are hidden.
- The **lock code only applies to the owner**. A friend was given the pages on purpose, and asking them for the owner's code would mean sharing the code too.

### Invite links: single use, expiring, the key in the `#fragment`
**What:** The owner picks whole diary or one page, read or read + write, and 1, 3 or 7 days. That makes `/invite/<token>#k=<secret>`. Accepting it creates or raises the share (it never lowers existing access), marks the invite used, and deletes the wrapped key from the server. Pending links are listed and can be cancelled.
**Why:** There's no friend search or email yet, so a link is the simplest way to reach someone. Single use means a forwarded link is worthless once it has been used. The secret after `#` is never sent to the server (see Milestone 4), so a leaked database row alone can't open the book.

### The live server is a relay that never reads the writing
**What:** `/api/ws/pages/{id}` keeps one room per page. Each binary update gets the next number in that page's sequence (`pages.last_seq`, raised with `UPDATE … RETURNING` so two servers can't hand out the same number). It is stored in `page_updates (page_id, seq)`, acknowledged to the sender, and passed to everyone else. Cursors (Yjs awareness) are only passed on, never stored.
**Why:** The build plan asked for a relay so encryption could slot in later. The server never decodes Yjs: it only reads a small plain header (see "envelope" below), so it worked unchanged once updates became ciphertext.
- **Permissions are checked on every update, not just on joining.** The role is read again from the database before each write, so a read-only friend's update is refused (`read-only`) even with a hand-written WebSocket client.
- **Reconnecting sends only what was missed.** The browser remembers the last sequence number it has without gaps (`since`). The server sends the updates after it, or a snapshot first if those updates were already folded into one. Unacknowledged local updates are kept and resent.
- **One send queue per connection** with a single writer task, so a slow phone can't hold up the room.

### Redis pub/sub between servers
**What:** `Hub` sends each room message through a broker. With `OMOIDE_REDIS_URL` set it is Redis (`omoide:room:<page>` and `omoide:control` channels). Without it, everything stays in one process. Tests use an in-memory broker that links two hubs, to show that two "servers" see each other's updates.
**Why:** Friends may land on different API servers. Redis was already in Docker Compose. Messages carry the sending server's id, so a server ignores its own echo.

### Removing a friend kicks them out instantly
**What:** Removing or changing a share publishes an `access` control event. Every server rechecks its open connections for that book. Anyone who has lost access is closed with code 4403, and anyone whose access changed gets the new role on the spot. Deleting a page or book closes its rooms with 4404.
**Why:** Waiting for the friend's next reconnect would let them keep reading, or writing, after removal.

### Cursors, names and "who wrote this"
**What:** Live cursors use TipTap's collaboration caret with Yjs awareness, and a small "Rahul is here" bubble shows who else is on the open pages. Text you type gets an `author` mark (id and name), added by a small plugin on local changes only. Once a page has more than one writer, each person's text is underlined in their colour, with a small legend of names under the page. Colours are worked out from the user id, so they're the same on every screen (hex, because the caret extension doesn't accept HSL).
**Why marks and not Yjs's own attribution:** Marks live inside the document, so they survive snapshots, compaction and encryption with no extra server work.
- **Undo only undoes your own changes**: TipTap's own history is turned off, and Yjs's UndoManager only tracks changes from this browser.

### Playwright end-to-end tests
**What:** `npm run e2e` starts the API on a temporary SQLite file and Vite, then opens two separate browsers (Aiko and Mei, later Rahul). The tests cover live typing both ways, the presence bubble, author marks, read-only friends (the editor is not editable *and* a forced WebSocket write is refused), stored updates being ciphertext only, removal and key rotation, a one-page share, offline writing, recovery keys and linking a device.
**Why:** Sharing bugs only show up with more than one person, and unit tests can't check two real browsers.

## Milestone 4: Privacy and offline

### Offline first: y-indexeddb, a saved query cache, a PWA
**What:** Each page's Yjs doc is also kept in IndexedDB (`omoide-page-<id>`), so it opens instantly and can be written offline. Changes made offline wait in the relay's queue and are sent on reconnect. The list of books and pages is saved in localStorage (TanStack Query persister), so the shelf opens with no network. `vite-plugin-pwa` makes the app installable and caches the app shell. `/api` is never cached by the service worker, because data comes from IndexedDB, not from HTTP caches.
- **Locked diaries are not stored on the device.** A lock code that could be skipped by reading IndexedDB would be pointless.
- **Signing out wipes** keys, local pages and the saved cache from this browser.
- **Only nearby pages stay connected.** The open spread and its neighbours keep a live WebSocket, and other pages close theirs, so a 200-page diary doesn't open 200 sockets.
- The browser's `offline` event closes the socket at once, and retrying waits for `online`. Browsers often leave a dead socket open for a long time.

### End-to-end encryption: the key layers
**What:** Everything uses the Web Crypto API in the browser.
- **Each user** has an RSA-OAEP-3072 key pair. The public key is on the server. The private key stays in IndexedDB as a CryptoKey.
- **Each book** has an AES-256-GCM key. It is stored locked with the owner's public key (`owner_key`), and once per whole-book friend with that friend's public key (`shares.shared_key`).
- **Each page** has its own AES key, locked with the book key (`page_key`). A one-page share locks only that page key for the friend.
- **Every Yjs update and snapshot is encrypted before it leaves the browser.**
**Why per page and per book:** Sharing a single page must not open the rest of the book. Rotating one page's key shouldn't mean re-encrypting the whole book.
**What stays plain:** titles, themes, page styles, dates and who has access. The shelf, sharing and lock code need these, and hiding them would mean a much bigger rewrite. This is written here so nobody assumes otherwise.

### The envelope: a small plain header the server can check
**What:** Every stored blob starts with one byte: `0xE0` = plain (only during the move to encryption), or `0xE1` + key version (4 bytes) + IV (12 bytes) + AES-GCM ciphertext. The header is the AES "additional data", so it can't be changed without breaking decryption. Snapshots from Milestone 1 with no header are still accepted until the page gets its first key.
**Why:** The relay must refuse updates locked with an old key (`stale-key`) after a key change, and it can do that without reading any content.

### Read-only is still enforced by the server
**What:** A read-only friend needs the page key in order to read, and that same key could encrypt. So the server's role check per update (Milestone 3) is what stops them writing. Updates are not signed.
**Why:** Signing every Yjs update would add a lot of code and slow every keystroke. The server can't read anything, but it does decide who may write. That trade-off is fine for a diary.

### Removing a friend rotates the keys
**What:** Removing a share marks the book (or page) `needs_rekey`. The owner's browser notices the next time the book is open (`ownerUpkeep`).
1. It makes new keys.
2. It rebuilds each page from the server (snapshot + `/updates`, checked for gaps) and encrypts it with the new key.
3. It locks the new keys for the remaining friends, and sends everything in one request.
The server refuses (409) unless the new snapshot covers the latest update (`covers_seq == last_seq`). It then deletes the old updates and any unused invites, raises `key_version`, and tells open rooms to reload.
**Why the owner's browser:** Only browsers hold keys. A removed friend may still have the old key, but nothing written after the change uses it.
- If the owner is offline, or a write sneaks in between, the 409 makes the browser try again later. Nothing is half-applied.
- The upkeep loop always starts from freshly fetched data, and runs once more if new data arrives during a run. The first version used what was on screen and missed a removal that landed mid-run; the e2e test caught it.
- The same upkeep gives first keys to books and pages made before encryption.

### Browsers make the snapshots
**What:** After about 100 updates, a browser with write access folds the page into one encrypted snapshot and uploads it with `covers_seq`. The server swaps it in and deletes older updates.
**Why:** The server can't read or merge the data, so compaction has to happen where the keys are.

### Recovery key, not a password-derived key
**What:** At sign-up the browser shows a recovery key: 20 random bytes written as 8 groups of 4 letters. HKDF turns it into two separate keys. One encrypts a backup of the private key (`key_backup`). The other is a proof whose hash the server stores (`recovery_check`). "Forgot your password?" takes the email and recovery key and sets a new password. The browser then opens the backup itself.
**Why not derive keys from the password:** Changing or resetting the password would then lock you out of your own diary, and a weak password would mean weak encryption. The two keys from HKDF mean the server can check you have the recovery key without ever being able to decrypt the backup.

### Linking a new device with a QR code
**What:** The new device makes a one-time ECDH P-256 key pair and shows a QR code (`/link#id=…&k=<public key>`, with a paste option too). The old device scans it, agrees a shared AES key, and uploads the private key encrypted with it. The new device collects it once; reading it deletes it from the server, and links expire after 10 minutes. Both screens show the same short code to compare before you confirm.
**Why:** The server only relays ciphertext. The matching code stops a swapped QR from sending your key to someone else's device.

### Passkeys open locked diaries
**What:** Passkeys (WebAuthn, using `py_webauthn` on the server) can be registered in "Account & security". A locked diary then offers "Use fingerprint or face", which returns the same unlock token as the code. User verification is required. The challenge travels in a short-lived signed token instead of server-side storage.
**Why:** It's a smoother lock that doesn't need typing. A stateless challenge keeps it working across several API servers with no shared store.
- A passkey is a second way through the lock, not a key to the content. The content is protected by the encryption above.

### Smaller choices
- **Only the owner rekeys,** and new pages get keys from the moment they're created, so there is no plaintext window.
- **QR code libraries load lazily** (`qrcode`, `jsqr`). The main bundle went from 627 KB back to 454 KB.
- **Keys can only be set once per account** (`PUT /me/keys` is refused if keys exist). Replacing them would silently lock you out of every book.

## Extra: laser pen

### A pointer that fades, sent like a cursor
**What:** A "Laser" switch at the bottom left, with a colour menu: six preset colours plus "Any colour" (a colour picker). The colour is remembered on this device. While the pen is out, pressing and dragging on a page draws a glowing line that fades over about a second. Esc puts the pen away. Friends on the same page see the line live, in your colour.
**How:** A see-through canvas sits over each page and only catches the pointer while the pen is out, so writing works normally the rest of the time. Your recent points (0 to 1 across the page, so they land in the same place on any screen size) travel in Yjs awareness as `laser`, at most 25 times a second. Each message repeats the last 24 points with a running number, so the receiver skips points it has seen, and a lost message only loses a sliver of the line.
**Why awareness and not the document:** A laser line is gone a second later, so it must never be saved, synced to IndexedDB or kept in the page history. Awareness is already encrypted, relayed and never stored (Milestone 3), so the server needed no change.
- **Read-only friends can use it too.** Pointing doesn't change the page, and "look here" is most useful to someone who can't write.
- **Friends' messages are checked** (hex colour only, numbers in range, a small number of points) before drawing, since they come from another browser.
- Calm mode draws the line without the glow.
- **Cursor and laser moves no longer re-render the page around the editor.** Before, every awareness message from a friend refreshed the page's status. Now only friends arriving, leaving or renaming do, which matters at 25 messages a second.

## Extra: covers, paper and backgrounds

### Three kinds of decoration, each owned by the right person
**What:**
- **Cover** (`books.cover`): picked by the owner from a collection. Everyone sees it on their shelf.
- **Paper** (`pages.paper_style`): per page, by anyone who can write on it, as before. Five styles were added (grid, handmade, kraft, sakura frame, scrapbook), plus "Use on every page".
- **Background** (`user_settings.backdrop` + `backdrop_soften`): personal. Each person picks what's behind the book while they write, so a friend writing in my diary keeps their own background.
**Why split this way:** A cover is part of the diary, like its title. A background is part of your room, not the book.

### The pictures
**What:** The pictures in `images used/` were copied into `frontend/public/art/` with clear names:
- **Covers:** the two kitty images.
- **Backgrounds:** the nine background images, plus the grid notebook page idea.
Several backgrounds double as covers, cropped with a focal point per cover. The sticker inspiration images are kept for Milestone 2.
- Picture covers put the title on a small paper label, so it reads on any picture.
- Pixel art (the cherry tree) uses `image-rendering: pixelated`, so it stays crisp when stretched.
- Pictures aren't precached by the service worker. They are cached the first time they're shown (CacheFirst), so they work offline without making the first visit download everything.

### Paper styles are drawn, not stretched photos
**What:** The sakura frame (flower border + binder rings) and scrapbook (denim star + gold clip) were redrawn from the two page ideas as small SVGs. CSS places them: the border uses `border-image`, and the rings and clip are positioned on the spine or outer edge of each page. Handmade and kraft use an SVG noise texture.
**Why:** The page ideas are about 370px per page. Stretched to a 700px page they'd look blurry, and the dot grid would stop lining up. SVGs are sharp at every size, tiny, and precached. Decorations only add padding, and the "page is full" measuring reads the live page, so it keeps working.

### "Soften" and your own picture
**What:** A slider (0 to 80%) blurs the background and lays the theme colour over it, so the page and buttons stand out. Over a picture, the top and bottom bars get a frosted strip.
"Your own picture" is resized in the browser (at most 2400px, re-encoded as JPEG, which also drops location data). It is stored only in this device's IndexedDB and deleted on sign-out.
**Why local only:** There's no picture storage until Milestone 2, and a personal photo shouldn't go to the server just to be a background. On another device, "own" without a picture simply shows the theme colours.
**Note:** The old-database helper now quotes text defaults (`DEFAULT 'theme'`). Without the quotes, adding the new columns to an existing database would have failed.

## Fix: live writing paused after a key change (CI failures)

**What went wrong:** On GitHub's slower machines, a friend's screen stopped updating for over 15 seconds right after a key change (the first keys for a diary, or new keys after removing a friend). Every "rekey" notice and every update refused for an old key made the browser close its connection and reconnect. A rotation sends several notices in a row (the book and each page), and each reconnect that started before the last one finished doubled the wait (0.5 s → 1 s → 2 s → 4 s → 8 s).
**What:** Browsers now **switch keys on the open connection**:
- A rekey notice fetches the new key and carries on. Later messages wait for it, because they're handled in order.
- An incoming update locked with a newer key fetches that key on the spot, even if the notice hasn't arrived yet.
- The previous key is kept for messages that were already on their way.
- An update refused as `stale-key` is resent with the new key. Sending waits while a key fetch is in progress.
- Reconnecting is a fallback only (refreshing didn't help, or our copy of the page list is behind). Those planned reconnects (code 4000) skip the backoff.
**Why this is safe without reconnecting:** A rekey keeps the page's update numbers, and the new snapshot only re-encrypts what connected browsers already have. So nothing needs downloading again.
**Tests:** The two-browser test now checks that Mei opens **no new connection** during the key change. `E2E_SLOW=2.5` runs the test browsers 2.5× slower, like CI; the whole collab suite passes that way. The longest test is marked `test.slow()`, because three sign-ups each make an RSA key pair, which can take many seconds on a slow machine. Each live-sync check still has its normal 15 s.

## Milestone 2: Drawing and stickers

Built after Milestone 4, so everything here had to fit end-to-end encryption from the start.

### Drawings live in the page's Yjs document
**What:** Each stroke is one entry in the page document's `ink` map: colour, size, highlighter or not, who drew it, and its points as whole numbers (x and y in 1/10000 of the page width, pressure 0–100). Points are thinned with Ramer–Douglas–Peucker before saving (tolerance: a fraction of the line's own width), then drawn with `perfect-freehand` as SVG paths.
**Why:** The text already lives in that document, so drawings get live sync, offline editing, IndexedDB storage and encryption with the page key for free. No server change. Measuring in page widths keeps a drawing's shape when the book is shown bigger or smaller.
**Eraser:** rubs out whole lines (a map delete). Cutting a line in half would turn one entry into two and fight with a friend editing the same line.
**Undo:** a Yjs `UndoManager` over drawings and stickers that only tracks your own changes, like undo for writing. Ctrl+Z undoes drawing when the cursor isn't in the writing.
Each gesture (one line, one eraser swipe, one sticker drag or turn) starts a new undo step (`stopCapturing`). Yjs otherwise merges changes made within 400 ms, so drawing a line and rubbing it out quickly were undone together, and the line didn't come back. CI caught this.
**Limits:** 1500 points per line, 3000 lines and 60 stickers per page, so one page stays well under the 5 MB snapshot limit. Strokes and stickers from other browsers are checked before they're drawn (colour must be `#rrggbb`, numbers in range), since a friend's browser could send anything.

### Layers on a page
Writing at the bottom, then stickers, then drawing, then the laser. You can draw over a sticker, like on paper. The drawing layer only catches the pointer while a drawing tool is in hand, and the pen, the laser and writing are mutually exclusive, so there's never a doubt about what a press does.

### Sticker pictures are encrypted with their own key
**What:** A pasted or chosen picture is decoded in the browser (which is the real file-type check), shrunk to 1024 px, cut out, and saved again as WebP (PNG if the browser can't write WebP). Saving through a canvas keeps only the pixels, so location and camera data are gone. The result is encrypted with a **new random AES key** in the usual `0xE1` envelope and uploaded.
The key goes **into the page document**, next to the sticker's position. Whoever can read the page can see the sticker; the server never can.
**Why not the page key:** the same sticker can be used on many pages and books, and page keys change when a friend is removed. A per-picture key travels with each use.
**Fetching:** `GET /stickers/{id}/image` works for any signed-in person with the id. The server can't tell which pages use a picture (that's inside encrypted pages), so it can't check page access. That's safe because the bytes are ciphertext and the key only exists inside pages you can read. Ids are random UUIDs. After a friend is removed they could still open pictures they had already seen, which is the same as the writing they already read.
**Upload in two steps** (describe → send bytes): the same shape as a presigned upload, so moving the bytes from the database to S3 or similar in Milestone 6 changes only where step two sends them.
**Server checks:** signed in, at most 2 MB, envelope header present, at most 500 stickers per person, and pictures never change once stored (pages point at them).

### "My stickers" and storing a picture once
**What:** Two keys are derived from your private key with HKDF: one locks each picture's key for your tray (`locked_key`), and one makes an HMAC of the picture (`digest`). Adding the same picture again finds the same digest, reuses the stored copy and opens its old key from the tray.
**Why derive instead of a new key:** your private key is already on every device you link, so the tray works everywhere with nothing extra to sync or back up. An HMAC (instead of a plain hash) means the server can't check whether you have a known picture, and two people's identical pictures don't match.
**Removing from the tray** only hides it: pages that use it keep showing it.
Downloaded pictures are cached in IndexedDB **still encrypted** (so they open offline) and deleted on sign-out.

### Background removal without a model
**What:** Automatic removal finds the colour most of the picture's edge has, then fills that colour inwards from the edges and stops at the object. Colours close to the background fade out gradually for a soft edge. If less than 60% of the edge is one colour, it leaves the picture alone and suggests the lasso.
**Why not a machine-learning model:** the usual in-browser background-removal library is AGPL (a problem for this repo), and the models are 40–80 MB to download. Most pictures people turn into stickers sit on a plain background, and the manual tools (lasso, erase, restore, undo) cover the rest. A model can be added later as another "Auto" choice.

### The starter pack
Twelve stickers in the glossy, pastel 3D style of the inspiration pictures (glass heart, jelly star, cherries, strawberry, flower button, heart bubble, love letter, heart and star folders, music CD, latte mug, pushpin). They were **drawn new as SVGs**, not copied: the inspiration pictures are other people's art. They're app files (precached, so they work offline), and a page stores just their name.
