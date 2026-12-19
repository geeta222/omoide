# Nikki – A Diary You Can Share 🌸

> *"Nikki" (日記) means "diary" in Japanese. This is a working name, so you can change it.*

---

## What is this project?

Nikki is an online diary that looks and feels like a real book.
You can write your thoughts, add stickers and share pages with friends.
You choose **exactly which page or which book** a friend can see, and whether they can only read it or also write in it. **Everything else stays private.**

---

## 1. The Look 🎨

- **Real book feel**: the diary opens and closes like a book, and you flip pages like real paper.
- **Night mode**: a dark version of every theme for late-night writing.

### Choose Your Theme 🎭

You pick the look of your diary. Each theme has its own colors, diary cover and background animation.

- 🌸 **Sakura**: Japanese pink theme with cherry blossom petals slowly falling (the default)
- 🍁 **Autumn**: warm orange and brown, with maple leaves drifting down
- 🌧️ **Rainy Day**: soft grey-blue, with raindrops sliding down the window
- ❄️ **Winter**: white and icy blue, with gentle snowfall
- 🌊 **Ocean**: calm blues, with slow moving waves
- ☕ **Vintage**: old paper, coffee stains and a leather cover

Your theme is saved, so the diary always opens the way you like it.
- **Calm mode**: one switch turns off the falling petals and animations, for people who don't like motion.
- Works well on **phones**, not just laptops.

### Handwriting Fonts ✒️

Pick a font so it feels like you're really writing by hand.

- **Cursive and handwriting fonts**, like Caveat, Dancing Script, Homemade Apple and Indie Flower.
- **Different font for each entry**: maybe cursive for happy days and neat print for notes.
- **Ink colors**: black, blue, brown and pink, like real pens.
- **Paper styles**: lined, plain or dotted pages.
- **Live preview**: see how your writing looks before you choose.
- Fonts load only when you pick them, so the app stays fast.

---

## 2. Basic Diary Features ✍️

- **Write and save entries.** Every entry is saved safely.
- **Date and time bar** on top of every page.
- **Autosave**: no "Save" button needed, and you never lose what you wrote.
- **Works without internet**: write offline, and it syncs when you're back online.
- **Quote reminders**: a nice quote pops up at a time you choose (as a phone notification too).

---

## 3. Sharing with Friends 👫

### Your Books 📚
- You can have **more than one diary book**, like "Personal", "College Life" or "Trip with Friends".

### What You Can Share
- 📄 **One page**: your friend sees only that page.
- 📕 **A whole book**: your friend sees every page in that book, including new pages you add later.

### Choose Their Access
When you invite a friend with a link, you pick one:
- 👀 **Read only**: they can open and read, but can't change anything.
- ✍️ **Read + Write**: they can read, write, draw and add stickers.

You can change their access anytime, from read only to read + write or back.

### Privacy 🔒
- Your friend sees **only what you shared**. All your other pages and books stay private.
- They can't even tell that your other pages or books exist.
- Each person's writing is marked with their name, so you always know who wrote what.

### Writing Together Live (Read + Write)
- **See each other**: a "Rahul is here" bubble and each other's cursor moving.
- **Write and draw at the same time**: changes show up instantly, and nobody's work gets lost.
- **Undo only your stuff**: pressing undo removes only *your* changes, never your friend's.

### Removing Access
- A **"Shared with" list** shows everyone who can see each page or book.
- **Remove a friend anytime**: they lose access instantly, even if they're on the page right now.

---

## 4. Stickers 🖼️

- **Copy and paste from anywhere**: copy an image on Pinterest, then paste it straight onto your diary page.
- **Nothing gets downloaded** to your phone or laptop.
- **Auto cut-out**: the background is removed automatically, so it looks like a real sticker.
- **Your sticker collection**: every sticker you use is saved so you can reuse it.
- **Search stickers by words**, like "cat" or "rain".
- **Sticker suggestions** that match your mood.

---

## 5. AI Features 🤖 (private, runs on your own device)

The AI runs **inside your browser**, so your diary text is never sent to any server.

- **Mood detection**: the app understands your mood from each entry.
- **Mood calendar**: a colorful calendar showing your mood day by day, plus monthly trends.
- **Mood-based quotes**: quotes are picked to match how you're feeling. They're real quotes, not made up by AI.
- **Smart search**: ask things like *"When was I stressed about exams?"* and it finds those entries.
- **Writing prompts**: when your page is empty, it gives you a starting question, like *"You wrote about your interview on Monday. How did it go?"*
- **Monthly reflection**: a short summary of your month, with main themes, wins and the people you mentioned most.
- **Voice diary**: speak your entry and it turns into text.
- **Gentle care**: if your mood stays very low for a long time, the app kindly shows support resources.

---

## 6. Privacy and Safety 🔒

- **End-to-end encryption**: only you, and the friends you share with, can see your shared pages. Even the server can't read them.
- **Safe uploads**: stickers are checked to make sure they're real images, with size limits.
- **Location removed from photos**: hidden location data inside images is deleted automatically.
- **Spam protection**: limits on how fast someone can upload or send requests.

---

## 7. Behind the Scenes (Engineering Problems We Solve) ⚙️

| Problem | How we solve it |
|---|---|
| Two friends move the same sticker at the same time | CRDTs (Yjs) merge both changes without fights |
| Friend's internet drops mid-drawing | On reconnect, only the missed changes are sent |
| Friends connected to different servers | Redis pub/sub passes updates between servers |
| A friend should see only the shared page or book | Each page and book has its own lock key, and sharing gives only that key |
| Removing a friend from a shared book | Change that book's key so their old access stops working |
| One doodle = thousands of points | Smooth the lines and send updates in small batches |
| Pages get heavy over months | Save snapshots and clear old history |
| Lag on cheap phones | Separate drawing layers, redraw only what changed |
| Same Pinterest image pasted by many users | Store each image only once (hashing) |
| Can't search encrypted text on the server | Build the search on the user's own device |
| AI makes typing slow | Run AI in the background (Web Worker) after saving |
| Reminders in different time zones | Job queue sends each reminder once, at the right local time |

---

## 8. Tech Stack 🛠️

- **Frontend:** React, Canvas, react-pageflip, IndexedDB, PWA (installable app)
- **Backend:** FastAPI, WebSockets, Yjs (pycrdt)
- **Database and storage:** PostgreSQL, Redis, S3 or Cloudinary
- **AI:** Transformers.js, WebLLM, Whisper (all in the browser)
- **DevOps:** Docker, GitHub Actions, Playwright tests, Sentry, Grafana

---

## 9. Build Plan 🗺️

**Phase 1: Core (build this first)**
- Book-style diary with theme selection (start with Sakura and Autumn)
- Handwriting fonts, ink colors and paper styles
- Write, save, autosave, date and time bar
- Quote reminders

**Phase 2: The special part**
- Share one page or a whole book, with read only or read + write access
- Writing and drawing together live
- Paste-to-sticker with background removal

**Phase 3: Smart and safe**
- Mood detection and mood calendar
- Smart search
- Offline mode
- End-to-end encryption

**Phase 4: Extra (only if time allows)**
- More themes (Rainy Day, Winter, Ocean, Vintage)
- Voice diary, monthly reflection, sticker search
- Real users and a public launch

---

## 10. How We'll Prove It Works 📊

Numbers to measure and put on the resume:

- How many friends can draw on one page at the same time
- How fast drawings appear on a friend's screen (in milliseconds)
- Animation smoothness on a budget phone (target: 60 fps)
- How accurate the mood detection is (tested on 100 hand-labeled entries)
- How many real users, and how many keep writing after 4 weeks
