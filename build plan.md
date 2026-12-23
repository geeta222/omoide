# omoide – Build Plan 🛠️

> A step-by-step plan to build Omoide, from an empty folder to a launched app.
> Time needed: about **17 weeks** at **10–12 hours a week**. The weeks are rough guesses.

---

## How to Use This Plan

- Go **milestone by milestone**. Finish one fully before starting the next.
- **Deploy at the end of every milestone**, so you always have a working app online.
- Tick the boxes `[x]` as you finish tasks.
- If exams or placements get busy, **pause after a milestone**, not in the middle of one.

---

## Milestone 0: Setup (Week 0) 🧰

Get everything ready before writing features.

- [x] Create a GitHub repo with two folders: `frontend/` and `backend/`
- [x] Frontend: React + Vite
- [x] Backend: FastAPI
- [x] Docker Compose that runs PostgreSQL and Redis with one command
- [x] A basic GitHub Actions check that runs on every push
- [x] Create a `decisions.md` file. Every time you choose something (a library, a design), write **what** you chose and **why**. These become your interview answers.

**Done when:** `docker compose up` starts everything, and a "Hello Omoide" page loads.

---

## Milestone 1: The Diary 📖 (Weeks 1–3)

The basic diary that looks and feels real.

### Book Look
- [x] Book that opens and closes, with a cover animation
- [x] Page flipping (use `react-pageflip`)
- [x] Date and time bar on every page

### Themes
- [x] Theme system: each theme is **one config file** (colors as CSS variables, cover image, animation type)
- [x] 🌸 Sakura theme with falling petals
- [x] 🍁 Autumn theme with falling maple leaves
- [x] Night mode for every theme
- [x] Calm mode switch that turns off the animations

### Fonts and Paper
- [x] Handwriting fonts (Caveat, Dancing Script, Homemade Apple, Indie Flower), loaded only when picked
- [x] Font picker with live preview
- [x] Ink colors and paper styles (lined, plain, dotted)

### Writing
- [x] Text editor using **TipTap**
- [x] ⚠️ **Important:** save each page as a **Yjs document** from day one, even though there's no sharing yet. Live collaboration and offline mode plug straight into Yjs later, so you won't have to rewrite the editor.
- [x] Autosave (no Save button)

### Accounts and Data
- [x] Sign up and log in
- [x] Database tables: `users`, `books`, `pages`
- [x] Create more than one book, and add pages to a book

### Quotes
- [x] Simple quote reminder inside the app (push notifications come later)

**Done when:** you can sign up, create a book, pick a theme and font, write, flip pages, refresh, and everything is still there. **Deploy it.**

---

## Milestone 2: Drawing and Stickers 🎨 (Weeks 4–5)

### Drawing
- [x] Drawing layer on top of each page (pen, highlighter, eraser, colours, sizes, undo)
- [x] Smooth strokes with `perfect-freehand`
- [x] Smooth the points before saving (Ramer–Douglas–Peucker) to keep data small
- [x] Save drawings inside the page's Yjs document

### Stickers
- [x] Paste an image straight from the clipboard (copy from Pinterest, then Ctrl+V or long-press paste)
- [ ] Upload straight to storage (S3 or Cloudinary) with a presigned URL. *For now:* a two-step upload shaped like a presigned one (describe the sticker, then send the bytes), with the encrypted bytes kept in the database. Moving the bytes to S3 belongs with the deploy work in Milestone 6.
- [x] Convert to WebP to keep files small
- [x] Automatic background removal
- [x] Manual cut-out: trace around the part you want (lasso), or erase and restore with a brush, to fix or replace the automatic cut
- [x] Built-in sticker pack in the glossy 3D pastel style of the "sticker inspo" images: jelly stars, glass hearts, pink folders, cherries, strawberries, a pushpin, a heart speech bubble, a love letter, a flower button, a CD and a mug (drawn new, not copied)
- [x] Move, resize and rotate stickers on the page
- [x] Safety checks: real file type, size limit, remove location data (EXIF)
- [x] Store each image only once (hash check)
- [x] "My stickers" collection to reuse old stickers

**Done when:** you paste a Pinterest image and it shows up as a cut-out sticker, and drawings stay after a refresh. **Deploy it.**

> Built after Milestone 4, so stickers and drawings are end-to-end encrypted like the writing (see `decisions.md`). Done, except the S3 move and the deploy.

---

## Milestone 3: Sharing and Writing Together 👫 (Weeks 6–9)

The most important milestone, because this is what makes Omoide special.

### Sharing
- [x] `shares` table that stores who has access, to what (a page or a book) and which access (read only or read + write)
- [x] Invite links that expire
- [x] Share one page, or a whole book (new pages in the book are shared too)
- [x] Change access anytime
- [x] "Shared with" list
- [x] The friend sees **only** what was shared, and other pages and books don't exist for them

### Live Collaboration
- [x] WebSocket server in FastAPI with one "room" per page
- [x] ⚠️ **Important:** build the server as a **simple relay**. It receives updates, checks permissions, saves them and passes them on, **without reading what's inside**. This makes adding encryption in Milestone 4 easy.
- [x] The server rejects any update from a read-only user. Hiding buttons in the UI is not enough.
- [x] Live cursors and a "Rahul is here" bubble (Yjs awareness)
- [x] Each person's writing marked with their name
- [x] Undo only your own changes (Yjs UndoManager)
- [x] Reconnect after the internet drops, sending only the missed changes
- [x] Redis pub/sub so friends on different servers still see each other
- [x] Removing a friend kicks them out of the room instantly

### Testing
- [x] Playwright test that opens **two browsers** and checks that both see the same page
- [x] Test that a read-only friend can't change anything

**Done when:** two people edit the same page live, read only really is read only, and removing access works instantly. **Deploy it.**

> ✅ **Resume checkpoint:** at this point, Omoide is good enough to put on your resume.

---

## Milestone 4: Privacy and Offline 🔒 (Weeks 10–12)

### Offline
- [x] Save pages in the browser too (`y-indexeddb`)
- [x] Write with no internet, and sync automatically when back online
- [x] Make the app installable on phones (PWA)

### End-to-End Encryption
- [x] Create the keys in the browser with the Web Crypto API
- [x] Each user gets a key pair (a public key and a private key)
- [x] Each book and page gets its own lock key
- [x] Encrypt every update **before** it leaves the browser
- [x] To share, lock the book or page key with the friend's public key
- [x] When a friend is removed, change the key
- [x] Browsers save regular snapshots, since the server can't read or merge the data

### Account Safety
- [x] **Recovery key** shown at sign-up, so a forgotten password doesn't mean a lost diary
- [x] **Link a new device** by scanning a QR code from the old one
- [x] **Diary lock**: open the book with a fingerprint or face (passkeys/WebAuthn)

**Done when:** the database shows only scrambled data, a new laptop works after scanning the QR code, and the recovery key brings back an account. **Deploy it.**

---

## Milestone 5: AI Features 🤖 (Weeks 13–14)

Everything runs **in the browser**, so no diary text is sent anywhere.

- [x] Run AI in a **Web Worker** so typing never lags
- [x] Set up Transformers.js and cache the models after the first download
- [x] **Mood detection** after each save
- [x] **Mood calendar** and monthly mood trends
- [x] **Mood-based quotes** picked from a real quote dataset (never made up by AI)
- [x] **Smart search** ("when was I stressed about exams?") using embeddings stored in IndexedDB
- [x] **Writing prompts** when a page is empty (start simple)
- [x] **Gentle care**: show support resources if mood stays very low for a long time

### Measure
- [x] Hand-label 100 entries and check mood accuracy (71%; the entries are written samples, not real diaries: see `decisions.md`)
- [x] Time how long the AI takes on a mid-range phone (about 2.3 s a page, in the background)

**Done when:** mood and search work offline on a phone without slowing down typing. **Deploy it.**

---

## Milestone 6: Make It Production-Ready ⚙️ (Weeks 15–16)

### Reminders and Notifications
- [ ] Push notifications for quote reminders
- [ ] Job queue (Redis + ARQ) that sends each reminder once, at the right local time
- [ ] Notification when a friend writes on a shared page

### Quality
- [ ] Unit tests (pytest for the backend, Vitest for the frontend)
- [ ] GitHub Actions to test and deploy automatically
- [ ] Sentry for errors, and Grafana dashboards
- [ ] Rate limits on uploads and requests

### Measure Performance
- [ ] Load test with k6: how many friends can edit one page at once, and how fast changes sync
- [ ] Book animation and drawing at 60 fps on a budget phone
- [ ] Lighthouse score of 90+

**Done when:** you have real numbers for everything above.

---

## Milestone 7: Launch and Show It Off 🚀 (Week 17+)

- [ ] Launch to college friends and collect feedback
- [ ] Add PostHog to track users and how many keep writing after 4 weeks
- [ ] README with an architecture diagram and a "design decisions" section (copy from `decisions.md`)
- [ ] 60-second demo video and screenshots
- [ ] Update your resume bullets with real numbers
- [ ] **Bonus:** publish the encrypted relay server as an open-source package

---

## Extras (Only If Time Allows) ✨

- [ ] More themes: 🌧️ Rainy Day, ❄️ Winter, 🌊 Ocean, ☕ Vintage
- [ ] Page history: see older versions of a page and restore them
- [ ] Export a book as a PDF
- [ ] Time capsule: entries that stay locked until a future date
- [ ] Search stickers by words, and mood-based sticker suggestions
- [ ] Voice diary *(low priority: big feature)*
- [ ] Monthly reflection with a small AI model *(low priority: slow on phones)*

---

## Quick Summary 📋

| Milestone | What you build | Weeks |
|---|---|---|
| 0 | Setup | 0 |
| 1 | Diary, themes, fonts, writing | 1–3 |
| 2 | Drawing and stickers | 4–5 |
| 3 | Sharing and live writing together ✅ resume-ready | 6–9 |
| 4 | Encryption, offline, recovery, diary lock | 10–12 |
| 5 | AI features | 13–14 |
| 6 | Production-ready, with numbers | 15–16 |
| 7 | Launch | 17+ |
