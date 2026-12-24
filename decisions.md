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
**What:** A page no longer scrolls. When the writing reaches the bottom it carries on at the top of the next page, and the page turns by itself when needed. At the end of the diary, two new pages are added. A long paste is split across as many pages as it needs. Writing in the middle of a full page pushes the last lines onto the next page, in front of what's there. "This page is full" only shows when there's nowhere to go (say, a friend with just that page). Arrow keys walk from one page to the next.
**How:** After each change the editor checks whether the page overflows. If it does, `lib/pageFit.ts` finds the first line that doesn't fit, and `lib/pageFlow.ts` moves everything from there to the start of the next page, with its styling. Writing leaves a page only in the step that puts it on the next one, so it's never lost if a page can't be added (offline, say). These moves aren't in the undo history. Pages off screen can't be measured, so they're sorted out when you turn to them. Keys typed while the page is turning are held and added in order. Remote changes from Yjs and IME composition are left alone.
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

### Your own picture as a cover
**What:** Decorate → Cover ends with "Your picture". Unlike the background, it's stored on the server (`book_covers`), encrypted in the browser, so it shows on all your devices and to friends who have the whole diary. Someone with only some pages, or looking at an invite, sees the theme's cover.
**How:** The picture is shrunk (1400px, JPEG, no location data) and sealed with its own random key. That key is kept twice: locked with the book key, and with the owner's public key. After a friend is removed and the book key changes, the owner's browser locks the picture's key again with the new one (`ownerUpkeep`).
**Why not local only:** A cover is part of the diary. It would look different on each device, and friends would never see it.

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

## Milestone 5: Mood and smart search

### Everything runs in your browser
**What:** Two small open models run with Transformers.js (ONNX Runtime on WebAssembly) inside a **Web Worker**, so typing never waits for them:
- **Mood:** `Cohee/distilbert-base-uncased-go-emotions-onnx` (MIT, 8-bit, about 68 MB). It scores 28 feelings (the GoEmotions set).
- **Search:** `Xenova/all-MiniLM-L6-v2` (Apache-2.0, 8-bit, about 23 MB). It turns text into a vector of meaning.

**Why:** diaries are end-to-end encrypted, so the server can't read them and shouldn't. Running the models in the browser keeps that promise: diary text only goes into the worker and back. Transformers.js is Apache-2.0 and needs no server.
**Downloaded only if you ask:** "Mood & smart search" in Settings is off by default and says how big the download is (about 91 MB, once). The models come from Hugging Face and are then kept in the browser's cache. The WebAssembly runtime is served by the app itself, not a CDN, and the service worker keeps it after first use, so it works offline. It isn't precached, because most people may never switch this on. Moving the model files to our own server is a Milestone 6 job (one setting).
**Switching off** stops the worker and deletes everything the AI read. Signing out does the same.

### From 28 feelings to 6 moods
The model's feelings are added up into six moods a diary can show: **loved, happy, calm, sad, angry, anxious**. For example, joy, amusement, excitement, pride and relief count as happy, and fear, nervousness and embarrassment count as anxious (the full table is in `src/lib/ai/moods.ts`). "Neutral" counts as calm. When no feeling scores above 0.12, the page counts as calm too: those pages are usually plain, everyday writing.
A long page is cut into pieces of about 60 words (whole sentences), each piece is read, and the results are averaged by length.

### How well it works (measured)
`frontend/ai-eval/` holds 100 diary-style entries with the mood a person would give them (about 17 per mood), and a script that runs the real models over them: `node ai-eval/mood-eval.ts [file.jsonl]`.

| Model | Exact mood | Bright vs heavy right | Size |
|---|---|---|---|
| DistilBERT GoEmotions (chosen) | **71%** | **92%** | 68 MB |
| Same, without the "calm below 0.12" rule | 67% | 94% | 68 MB |
| RoBERTa-base GoEmotions | 72% | 89% | 125 MB |

**Why DistilBERT:** RoBERTa was 1 point better at the exact mood, worse at bright vs heavy, almost twice the download and about 4× slower. The mistakes are mostly between neighbours (calm vs happy, anxious vs sad), and the badge says "a guess, made on this device".
**Be careful with these numbers:** the 100 entries were written and labelled by us (Claude), not by real diary writers, and the 0.12 threshold was tuned on the same set, so real accuracy is probably a little lower. Labelling 100 of your own real entries and running the script on them is the honest check. The script takes any `.jsonl` file of `{"text": ..., "mood": ...}`.

### Speed (measured)
Timed in Chromium with the real models, on a 113-word page:

| | Read one page (mood + search vectors) | One search |
|---|---|---|
| Desktop CPU | about 0.6–0.9 s | about 15–20 ms |
| CPU slowed 4× (a mid-range phone) | about 2.3 s | about 60 ms |
| CPU slowed 6× (an older phone) | about 3.4 s | about 100 ms |

The mood model is about three-quarters of that. The slowed numbers come from running the same models on a throttled main thread, because Chrome's CPU throttling doesn't reach Web Workers. In the app, all of it happens in the worker, **4 seconds after you stop typing**, so typing never waits. First download and start: about 20–30 s on a fast connection.
Pages are read without threads, because multithreaded WebAssembly needs cross-origin isolation (special headers) that would block other things the app loads. Worth trying in Milestone 6 if it's too slow on phones.
"Read all my pages" (for pages written before switching on) shows how far along it is. On a slow phone it can take several minutes for a few hundred pages.

### What gets stored, and where
For each page: its mood, the mood scores, and the text pieces with their search vectors. This stays **on your device only** (IndexedDB), and only for diaries you own: friends' writing in shared diaries is never read. A page is read again only when its text changes (a hash of the text is kept).
**Locked diaries** are read in memory only, never written to IndexedDB, so a lock still protects them on a shared computer. Their moods disappear when the app closes.
Deleting a page or a diary removes its entries.

### Smart search
Your question is turned into a vector in the worker and compared with every piece of every page (cosine similarity). Pages with an exact word from the question get a small nudge, which helps with names and places. Results below a similarity of 0.3 are dropped as noise. Each result shows the date, the diary, the mood, and the matching piece, and opens the diary **at that page**.

### The moods page
- **A month calendar:** each day you wrote shows its mood's emoji, tinted with the mood's colour. The emoji is always there, so colour is never the only signal. Tapping a day opens that page.
- **Month by month:** a stacked bar for each of the last six months, counting the days you wrote by mood, with a "Show as a table" view of the same numbers. Hovering (or focusing) a month shows its breakdown.
- **"Most days felt"** for the month.

The six colours were checked with the dataviz palette validator (colour-blind separation and contrast), with separate colours for night mode. In day mode, loved, happy and calm are lighter than ideal against the paper, so the chart always pairs colour with emoji, labels and the table.

### Mood-based quotes and prompts
- The quote card picks a real quote whose mood matches **your last three days**. More real, attributed quotes were added (Dickinson, Frost, Alcott, Rilke, Montgomery, Austen and others), still never AI-written. `seed_quotes` now adds any missing quote by text, so existing databases get the new ones.
- An empty page's prompt is picked from hand-written lists by your last few days and the time of day. On a heavy stretch, the gentle prompts come first ("What's weighing on you? You can just write it down here.").

### Gentle care
If, in the last 14 days, you wrote on **at least 4 days**, **at least 75%** of them felt heavy, and **the latest one did too**, the shelf shows a short, kind note. It links to [findahelpline.com](https://findahelpline.com), which lists free helplines by country, rather than numbers we can't keep up to date. It also says to call local emergency services if you're in danger.
It's never a diagnosis. "Thanks, not now" hides it for a week, and "Gentle check-ins" in Settings turns it off. Nothing about it leaves the device.

### Checked offline with the real models
On the production build (service worker on), in Chromium:
1. Sign up, switch mood & search on, and write a page. It was read as "Feels sad" 21 s later, including the model download.
2. Go offline and reload. The app opens from the service worker.
3. Write on another page. It was read as "Feels happy" 4.8 s later (most of that is the 4 s pause).
4. Search "when did I feel alone?" The first result was the "sad and lonely" page, with no word in common.

Two offline problems turned up and were fixed:
- **The service worker didn't take charge of the page that installed it** (no `clientsClaim`), so whatever was first used on that visit, like the AI runtime, wasn't cached for offline use until a reload. Now it takes charge straight away.
- **A diary opened with no connection turned into "This diary couldn't be opened" a few seconds later.** This was older than Milestone 5. TanStack Query only learns about "offline" from an event, which never fires if the app starts offline, so it kept retrying and then showed the error over the cached diary.
  Now it starts from `navigator.onLine`, and a failed refresh never hides a diary that's already there (only "deleted or unshared", a 404, does). New test: `collab.spec.ts` › "a diary opened without a connection stays open".

### Tests
- **Unit tests** (`src/lib/ai/ai.test.ts`): feelings to moods, cutting text into pieces, the care rule, search ranking, prompts, and reading text out of a page.
- **End-to-end** (`e2e/moods.spec.ts`): switching on, a page getting its mood, finding it by meaning, opening at that page, the calendar and table, and switching off.
  It uses a small stand-in for the models (`VITE_AI_FAKE`, `src/lib/ai/fakeAi.ts`) so CI doesn't download 91 MB every run. The stand-in isn't in a real build. The real models are checked by `ai-eval/` and the timings above.

## Feedback round 3: navigation, fonts, letter styling, a bigger book, one surface

### Back and forward arrows
**What:** ← and → buttons at the top left of every screen (and in the open book's header). They use the browser's own history, so they match the browser's buttons. ← on the first screen of a visit goes to the shelf.
**Why:** the shelf, a diary and the moods page had no way back except the browser's button, which is hidden in an installed app (PWA).

### App font: Inter and Newsreader
**What:** the app's buttons, labels and text use **Inter**; headings use **Newsreader** (a calm serif). Both are free (SIL Open Font License) and bundled with the app, so they work offline.
**Why:** asked for the look of fable.co. Fable uses Inter for text and Heldane Display (a paid font by Klim) for headings. Newsreader is the closest free match to Heldane. Diary pages and the book cover keep their handwriting fonts, as asked.

### Letter styling
**What:** the page toolbar has **B / I / U**, **A− / A+** (six sizes, from 75% to 150%), and a **letter colour** popover (ten colours, or any colour from a picker). They work on the selected letters, or on what you type next. Shortcuts: Ctrl+B / I / U, Ctrl+Shift+> / <. This replaces the old per-page ink colour.
**How:** bold, italic and underline come with TipTap. Colour and size are attributes on TipTap's `textStyle` mark, added by a small `LetterStyle` extension.
**Safety:** shared pages are written by other people, so values are checked when read and when written. Only the named colours (`var(--ink-…)`) and plain `#rrggbb` colours, and only the six sizes, are allowed. Anything else is dropped, so a crafted page can't inject CSS.
**Colours in night mode:** the named colours have night versions, so blue text stays readable on dark paper. Picked `#hex` colours stay as picked.
**Ruled lines:** bigger letters don't push the line spacing apart (`line-height: 0` on sized text), so writing stays on the paper's lines.

### A bigger book
The open book now fills up to 98.5% of the space left under the toolbars (was a fixed page shape with margins). The page shape adapts between 0.78 and 0.96 width:height to the window. On a 1400×900 window each page grew from 583×712 to 676×704 px.

### Turning pages like paper
Pages turn with page-flip's curl animation (1.4 seconds since feedback round 6, with a deeper shadow), and always from the bottom corner, like a thumb. Each outer bottom corner of the open book shows a small **curled corner**: hover lifts it a little more, clicking turns the page. Calm mode, and the OS "reduce motion" setting, still turn pages instantly.

### Tearing out a page, and the other side of the sheet
**What:** the dustbin asks which page, then, for a page that has a back, "**Tear out both sides?**": the whole sheet (both pages), only this page, or keep it. Page 1 and the last page are glued to the covers, so they're single sides. The page then **rips from the spine** (top first, with a ragged edge, a thin strip staying behind for a moment) and falls into the bin.
**Sheets:** the book opens on pages 1 and 2; turning page 2 shows page 3 on its back. So sheets are 2+3, 4+5, … (`src/lib/sheets.ts`, unit-tested).
**Fix found by the new test:** tearing two pages left the page count briefly odd, and the "always two facing pages" top-up added a page in between. Both sides are now deleted together, and the top-up waits while a tear is running.
**Why not a crumple any more:** asked for "like real tearing".

### The open book is one surface
**What:** a line, the eraser, the laser pen and stickers carry on across the middle of the open book onto the facing page, with no wall at the fold.
**How (drawing):** while drawing, the line is shown on one layer over both pages. When you let go, it is **cut at the fold** into one piece per page, both pieces sharing the exact crossing point so they meet seamlessly. Each piece is saved in its own page's document.
**Why split per page instead of a "spread" drawing:** each page is a separate encrypted document that can be **shared on its own**. A drawing stored on the spread would leak onto a page shared alone, or vanish from it. Splitting keeps sharing and encryption per page.
**Undo:** both halves are linked, so one undo takes back the whole line on both pages.
**Laser:** when the pointer crosses the fold, the line hands over to the facing page's live channel at the fold point, so friends see one continuous line.
**Stickers:** dragging a sticker past the fold moves it to the facing page (a copy goes there and the original is removed, as one undo step). While a sticker overhangs the fold, the overhang shows on the facing page. A read-only facing page stops the sticker at the edge.

### Opening and closing
Opening: the cover swings open, then the pages **grow out of the cover's spot** on the screen to full size (0.7 s). Closing: the pages shrink back onto the cover (0.5 s) and it shuts. The header and toolbars slide away while closing. When there's no cover on screen (a direct link to a page), it uses the old zoom.

### Fix: the cursor was lost when a friend came or went
**Found by** the offline e2e test, which failed now and then. The book's size follows the space under the header, and a book with a new size rebuilds its pages. The "Aiko is here" bubble sat in the header's first row: when it came or went (a friend joined, or you went offline), the header could wrap to a different height, the book resized, the pages were rebuilt, and whatever you were typing went nowhere.
**Fix:** the open book's header is always two rows (title and page toolbar; then Decorate, theme, Share, settings), and the "is here" bubble floats at the right end of the second row, outside the layout, so it never moves anything.

## Feedback round 4: fewer controls, more page

- **No ← → arrows:** removed; the browser's own back/forward and the app's links already do this.
- **Tool bars tuck away:** the open book's top and bottom bars are thin strips with a small pill. Tapping a strip slides its tools out **over** the book; tapping again tucks them away. They start tucked away, so the pages get almost the whole window. They float instead of taking space, so opening them never resizes the book (a resize rebuilds the pages and would lose your cursor).
- **Diary settings in a side drawer:** a tab on the right edge of the screen; tap to slide the settings out, tap again to put them back.
- **No curled page corners:** removed (pages still turn by dragging, or with Previous / Next).
- **Decorate** is only on the closed cover now, not inside the open book.
- **No mood emojis:** pages no longer show a mood emoji. The moods calendar shows each day filled with its mood's colour; the legend names the colours, and each day's label (read aloud by screen readers, and shown on hover) still says the mood. Search results show a small colour dot.
- **One colour plus a colour chooser:** the letter colour, drawing ink and laser each offer one default (page ink, black, red) and a chooser for any colour, instead of rows of swatches. Text that was already coloured keeps its colour.

## Feedback round 5: the tools blind

**What:** the open diary shows only the pages, a close button (top left) and the dustbin (bottom right, outside the book). Every other tool is a small icon in a **blind** hanging at the top right: pull (or tap) its cord and it drops down over the right side of the book; it rolls back up after you pick something or tap the pages. Diary settings is a gear icon in the blind. Pointing at (or holding) any icon shows its name.
**Chosen by the user** from two options (a one-row drawer at the top, or this pull cord).
**"Picking something"** means a button that does something (Bold, a colour, a font, a paper, Draw, a sticker, next page…). Buttons that open a menu (font list, colours, Share, settings) leave the blind down, and forms (Share, Diary settings) stay open while you type; Diary settings rolls everything up a moment after a successful save, so "Saved." is seen first.
**How:** menus opened from the blind open beside it, against the window (the blind uses `transform: none` when down so fixed menus aren't trapped inside it). The page count lives in a hidden live region for screen readers; the blind shows it as decoration. Icons are from lucide-react (ISC licence), bundled, so they work offline.
**Fix found on the way:** the stage's size is now measured inside its padding, so the book leaves room for the close button and the dustbin.
**Not changed:** the shelf and the cover keep their layout; the cover's buttons became icons too (back to shelf, decorate, theme, settings, share).

### Previous / Next beside the book

**What:** Previous and Next left the tools blind. They now sit just outside the open book, half way down: Previous by the left edge, Next by the right. They fade out when there is no page that way.
**Why:** Turning pages is the most common action, so it should not need the cord. Outside the book, the arrows never cover the writing.
**How:** The stage keeps side room for them (2.75rem each side on phones, 3.5rem from `sm` up), so phone pages are slightly narrower.

### "Mail me my key" instead of Download

**What:** The recovery-key card has **Copy** and **Mail me my key**. "Mail me my key" opens the person's own mail, addressed to the email they sign in with, with the key already written: Gmail's compose page for a Gmail address, otherwise their mail app (`mailto:`). They press Send. The card shows the same button at sign-up, on the first-time key screen, and in Settings → New recovery key. That last one is how someone who lost their key, but is still signed in on a device, gets a new one into their inbox.
**Why:** People keep their inbox; downloaded files get lost. The site sends nothing itself, so the server still never sees the key, and no email service or domain is needed.
**Trade-off:** Anyone who gets into that email account can reset the password and read the diaries. Someone who is signed out everywhere and has lost both the password and the key still can't get back in. Only a server-kept copy could fix that, and it would end "only you can read it".
**Forgot key?** Under the recovery key box on "Forgot your password?" there is a **Forgot key?** link. It opens a help screen with the three honest ways back: search your inbox (a "Search my Gmail" button opens Gmail already searching for "My Omoide recovery key"); make a new key on a device that is still signed in; or, if neither works, sign up again with a different email and have friends share their pages again.

### Fix: petals and leaves inside a diary

**What:** Inside a diary (cover or open book), the theme's falling petals or leaves now fall over the background picture and behind the book. Calm mode still turns them off.
**Why it broke:** The petals were drawn on one canvas behind the whole app. Inside a diary the background picture sits in the app's own layer, above that canvas, so it covered them. Now the diary draws its own petal canvas between its background and the book (`ThemeParticles`), and the app-wide one turns off on diary pages, so there is never more than one.

### Formal fonts and a text background

**What:** The font menu now has **Formal** fonts next to the handwriting ones: **Times New Roman** (built into Windows and macOS; elsewhere a look-alike such as Tinos or Liberation Serif) and **Newsreader** (the app's heading serif). With words selected, the menu asks **Selected words** or **Whole page**; "Same as the page" puts picked words back. A new **Text background** tool puts any colour you choose behind the picked words, or removes it. As with the other colour menus, there is one fixed choice (none) and a chooser for any colour.
**How:** The words' font and background ride on the same `textStyle` mark as colour and size, so they sync live and are encrypted with the page. Only our own font ids and a plain `#rrggbb` ever reach a style attribute, because a friend's browser could send anything. Each font has its own size for the ruled lines, so words in another font are scaled by `their size ÷ the page font's` (the page sets `--page-scale`). Times on a Caveat page then sits the same height as the handwriting. The server's list of page fonts gained `times` and `newsreader`.

## Feedback round 6: the blind stays down, and softer page turns

### The tools blind only moves when you tap its cord
**What:** The blind no longer rolls up by itself after a pick, a page tap or a save. It stays down until you tap or pull the cord. Menus inside it (colours, fonts, paper) stay open after a pick too, so trying colours one after another is smooth. Tapping the cord to put the blind away also closes any menu left open inside.
**Why:** Rolling up after every pick made choosing colours jumpy: each try meant pulling the cord again.
**Trade-off:** While the blind is down, it covers the right edge of the book, including the Next arrow. Tap the cord to put it away.

### A page turn like a hand turning paper
**What:** In two-page view the page now turns over 1.4 s. The bottom outer corner lifts slowly, travels across in a soft arc (quicker over the middle) and settles onto the other side, under a deeper shadow (0.65).
**How:** page-flip's own turn moves the corner in a straight line at a constant speed, which looks mechanical. `turnByHand` (`FlipBook.tsx`) drives the library's "user folds the corner" path frame by frame on an ease-in-out curve, then lets the library lay the page down. One-page view (phones) keeps the library's own turn, with the same slower time and deeper shadow. Calm mode still turns instantly.
**Fix found on the way:** On phones, "Previous" never turned the page. page-flip starts that turn at a point outside the page in one-page view, and `disableFlipByClick` silently cancelled it. That setting only matters when the library listens for clicks itself, and ours doesn't (mouse events are off), so it is now off.

## Perfect shapes when drawing

**What:** When you lift the pen, a stroke that is clearly a shape turns into a clean version of it. A wobbly line becomes straight, and it is levelled if it is nearly flat or nearly upright. A rough box becomes a perfect rectangle, or a square if its sides are almost equal. Triangles and other shapes with up to five corners get straight sides. Round loops become a circle or an oval. Snapping is always on.
**Not snapped:** Anything smaller than 6% of the page width, so handwriting such as an "a" or an "o" stays as written. Open curves, zig-zags and scribbles don't snap either. Letters and arrows are left for later.
**How:** `perfectShape` (`src/lib/shapes.ts`) looks at the stroke in page widths. It tries a circle or oval first for closed strokes, then a polygon, and a straight line for open ones. A guess must fit every point closely, or the stroke is kept exactly as drawn. The clean shape is stored as an ordinary stroke, so it syncs, is encrypted, can be undone and can be erased like any other.
