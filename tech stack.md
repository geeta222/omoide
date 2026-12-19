# Omoide – Tech Stack 🧱

> Which tools we use, and **why** we picked each one.
> Every choice either matches what you already know or makes one of the hard features easier.

---

## Quick Overview 📋

| Part | Tools |
|---|---|
| Frontend | React, Vite, TypeScript, Tailwind |
| Diary and book | react-pageflip, TipTap |
| Drawing and stickers | Konva (react-konva), perfect-freehand |
| App state | Zustand, TanStack Query |
| Live collaboration | Yjs, y-indexeddb, WebSockets |
| Backend | FastAPI |
| Database, logins, files | Supabase (PostgreSQL, Auth, Storage) |
| Background jobs | Redis, ARQ |
| Sticker processing | Pillow, rembg |
| Encryption | Web Crypto API, SimpleWebAuthn |
| AI | Transformers.js (in a Web Worker) |
| App install and notifications | vite-plugin-pwa, pywebpush |
| Testing | Vitest, pytest, Playwright, k6 |
| DevOps | Docker, GitHub Actions, Sentry, PostHog |
| Hosting | Cloudflare Pages, VPS or home server, Supabase cloud |

---

## 1. Frontend 🎨

### React + Vite + TypeScript
- **React**: you already know it.
- **Vite**: fast dev server and quick builds.
- **TypeScript**: catches mistakes in the shared page data before they reach users. Interviewers like it too.
- **Why not Next.js?** The diary sits behind a login, so it doesn't need Google search (SEO). A simple single-page app is easier.

### Tailwind + CSS Variables
- Each theme (Sakura, Autumn and so on) is **one small config file** of colors.
- Switching themes just swaps the color variables, with no extra code.

### react-pageflip
- Gives the **real page-turn effect** for free, so you don't build it from scratch.

### TipTap (writing editor)
- A clean, modern text editor.
- It has an **official Yjs extension**, so writing together live plugs straight in later.

### Konva (react-konva) + perfect-freehand (drawing and stickers)
- **Konva** gives you **move, resize and rotate** for stickers out of the box.
- Konva uses **separate canvas layers**, so the app only redraws what changed and stays fast.
- **perfect-freehand** makes strokes look like **real pen ink**, not stiff lines.

### Falling Petals on a Canvas
- Draw the petals and leaves on **one canvas**, not as hundreds of separate HTML elements.
- This keeps the animation **smooth on cheap phones**.

### Zustand + TanStack Query
- **Zustand**: small and simple storage for app settings like theme, font and ink color.
- **TanStack Query**: loads and caches data from the server, like your books and the "Shared with" list.

---

## 2. Live Collaboration and Offline 👫

### Yjs
- Merges edits from two people **without conflicts**, so nobody's work gets lost.
- Handles cursors and the "Rahul is here" bubble (awareness).
- Has built-in **per-user undo**.

### y-indexeddb
- Saves pages **inside the browser**.
- Gives you **offline mode almost for free**: write without internet, and it syncs later.

### WebSockets
- A connection that **stays open**, so drawings show up on a friend's screen instantly.

---

## 3. Backend ⚙️

### FastAPI
- Your main backend stack.
- Python has the **best image and AI libraries**.
- Built-in **WebSocket** support.
- Handles: the live relay, invite links, sticker processing and reminders.
- The relay **never reads page content**. It only checks permissions and passes encrypted updates along, so **pycrdt is not needed** on the backend.

### Supabase
- **PostgreSQL** database: shares and permissions fit neatly in tables.
- **Auth**: logins and passwords handled for you, so you don't build password storage yourself.
- **Storage**: holds the sticker images.
- **Row Level Security**: the access rules in `schema.sql` make sure friends see only what you shared.

> **Why not Supabase Realtime for live editing?** It would work, but you lose control over checking permissions on every message, and you lose the Redis scaling story. Your own FastAPI relay is what you explain in interviews.

### Redis + ARQ
- **Redis pub/sub**: when friends are connected to different servers, Redis passes updates between them.
- **ARQ**: a job queue (uses Redis) for slow work in the background:
  - Sending quote reminders at the right local time
  - Processing stickers

### Pillow + rembg (sticker processing)
- **Pillow**: converts images to WebP (smaller files) and **removes hidden location data**.
- **rembg**: **removes the background** so stickers look like real cut-outs. It's free (MIT license).
- Runs in the ARQ worker, so the main app never slows down.

### pywebpush
- Sends **push notifications** to phones and laptops (quotes, friend activity).

---

## 4. Encryption and Security 🔒

### Web Crypto API
- **Built into every browser**, so no extra library is needed.
- **AES-GCM**: locks each page and book.
- **RSA-OAEP**: locks a book or page key with a friend's public key, so only they can open it.

### SimpleWebAuthn
- For the **fingerprint or face diary lock** (passkeys).

---

## 5. AI (Runs in the Browser) 🤖

### Transformers.js in a Web Worker
- Runs AI models **inside the browser**, so diary text **never leaves the device**.
- The **Web Worker** runs AI in the background, so typing never lags.
- Models:
  - A **small emotion model** for mood detection
  - **all-MiniLM-L6-v2** for smart search and mood-based quotes
- Both are small enough for phones and are **cached** after the first download.

> **Why not the OpenAI API?** It would mean sending private diary text to another company. On-device AI is more private and costs nothing.

---

## 6. App Install and Notifications 📱

### vite-plugin-pwa
- Makes Omoide **installable** on phones like a real app.
- Helps it **work offline**.

---

## 7. Testing 🧪

| Tool | What it tests |
|---|---|
| **Vitest** | Frontend code |
| **pytest** | Backend code |
| **Playwright** | Opens **two browsers** to test writing together, and checks that read-only friends can't edit |
| **k6** | Load testing: how many friends can edit one page at once, and how fast changes sync |

---

## 8. DevOps and Monitoring 📊

- **Docker**: the same setup on your laptop and the server.
- **GitHub Actions**: runs tests and deploys automatically on every push.
- **Sentry**: tells you when something crashes, with the exact error.
- **PostHog**: tracks how many users you have and how many keep writing.

---

## 9. Hosting 🌐

| Part | Where | Why |
|---|---|---|
| Frontend | **Cloudflare Pages** | Free, fast everywhere |
| Backend (FastAPI + Redis) | **Small VPS**, or your home server with Cloudflare Tunnel | WebSockets need a server that stays on. Serverless hosts like Vercel can't keep them open. |
| Database, logins, files | **Supabase cloud** | Managed for you, with a free tier to start |

> For real users, a **VPS** is more reliable than a home server, because power or internet cuts at home would take the app down.

---

## Not Using (and Why) 🚫

| Tool | Why not |
|---|---|
| Next.js | No SEO needed. A plain React app is simpler. |
| Supabase Realtime (for live editing) | Less control over permissions, and no scaling story for interviews |
| Firebase | Sharing and permissions fit better in a relational database (PostgreSQL) |
| OpenAI API | Diary text should never leave the device |
| pycrdt on the server | The server is a simple relay and never reads page content |
