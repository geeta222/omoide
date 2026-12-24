import { useQueryClient } from "@tanstack/react-query";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  ChevronLeft,
  ChevronRight,
  Flower2,
  Leaf,
  Library,
  Plus,
  X,
} from "lucide-react";
import { Backdrop, useBackdropImage } from "../components/Backdrop";
import { BookCover } from "../components/BookCover";
import { CutoutEditor } from "../components/CutoutEditor";
import { DecoratePanel } from "../components/DecoratePanel";
import { DiarySettings } from "../components/DiarySettings";
import { DrawPalette, DrawToggle } from "../components/DrawTool";
import { Dustbin } from "../components/Dustbin";
import { LaserTool } from "../components/LaserTool";
import {
  FlipBook,
  TWO_PAGE_MIN_WIDTH,
  type FlipBookHandle,
} from "../components/FlipBook";
import { SpreadInk } from "../components/InkLayer";
import { pictureIn } from "../components/PageEditor";
import { SharePanel } from "../components/SharePanel";
import { StickerTray } from "../components/StickerTray";
import { StylePanel } from "../components/StylePanel";
import { ToolBlind } from "../components/ToolBlind";
import { UnlockForm } from "../components/UnlockForm";
import { ApiError, type Book, type Page, type ThemeId } from "../lib/api";
import { localToday, styleOf } from "../lib/dates";
import {
  keys,
  useAddPage,
  useBook,
  useIsUnlocked,
  usePages,
  usePresence,
  useThrowAwayPage,
  useUpdateBook,
} from "../lib/hooks";
import { useKeys } from "../lib/keys";
import { binPage } from "../lib/sheets";
import { settleShown, stopWaiting } from "../lib/pageFlow";
import { dropPageDoc, flushAll, setNearPages } from "../lib/pageDocs";
import { ownerUpkeep } from "../lib/sharing";
import { useBookUi } from "../store/bookUi";
import { useLocks } from "../store/locks";
import { usePrefs } from "../store/prefs";
import { getTheme, THEME_LIST } from "../themes";
import { useCalm } from "../useCalm";
import { ThemeParticles } from "../components/FallingParticles";

/**
 * closed  -> the cover, in the middle of the screen
 * opening -> the cover swings open
 * open    -> the pages zoom up to a book-sized spread in the middle of the window
 * closing -> the pages zoom back down, then the cover swings shut
 */
type Phase = "closed" | "opening" | "open" | "closing" | "shutting";

const COVER_WIDTH =
  "min(86vw, 460px, max(240px, calc((100dvh - 300px) * 0.75)))";

/**
 * Page width ÷ height. A notebook page is about 0.78; when the window is wide we let pages
 * grow wider (up to almost square), so there's more room to write instead of empty space.
 */
const PAGE_RATIO_MIN = 0.78;
const PAGE_RATIO_MAX = 0.96;
/** The most of the free space the open book may take (a little theme shows around it). */
const BOOK_FILL = 0.985;
const MAX_PAGE_HEIGHT = 1100;

/** The open book's size: as big as fits, centred. */
function bookBox(stage: { w: number; h: number }) {
  const maxW = stage.w * BOOK_FILL;
  const maxH = Math.min(stage.h * BOOK_FILL, MAX_PAGE_HEIGHT);
  const spread = Math.min(maxW, maxH * PAGE_RATIO_MAX * 2);
  if (spread >= TWO_PAGE_MIN_WIDTH) {
    const ratio = Math.max(PAGE_RATIO_MIN, spread / 2 / maxH);
    return {
      w: Math.floor(spread),
      h: Math.floor(Math.min(maxH, spread / 2 / ratio)),
      twoPages: true,
    };
  }
  const page = Math.min(maxW, maxH * PAGE_RATIO_MAX); // narrow or short window: one page at a time
  const ratio = Math.max(PAGE_RATIO_MIN, page / maxH);
  return {
    w: Math.floor(page),
    h: Math.floor(Math.min(maxH, page / ratio)),
    twoPages: false,
  };
}

/**
 * A transform that shrinks the open book onto the closed cover: its first page (the right
 * one of a spread) lands exactly where the cover is. Opening runs it backwards.
 */
function onCover(frame: DOMRect, cover: DOMRect, twoPages: boolean): string {
  const pageW = twoPages ? frame.width / 2 : frame.width;
  const s = cover.width / pageW;
  const cx = frame.left + frame.width / 2;
  const cy = frame.top + frame.height / 2;
  const pageCx = twoPages ? frame.left + frame.width * 0.75 : cx;
  const dx = cover.left + cover.width / 2 - (cx + (pageCx - cx) * s);
  const dy = cover.top + cover.height / 2 - cy;
  return `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${s.toFixed(4)})`;
}

/** The size of an element, updated (after a short pause) when the window changes. */
function useBoxSize(active: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!active || !el) return;
    const read = () => {
      // The space inside the padding (the padding keeps room for Close book and the bin).
      const cs = getComputedStyle(el);
      const w =
        el.clientWidth -
        parseFloat(cs.paddingLeft) -
        parseFloat(cs.paddingRight);
      const h =
        el.clientHeight -
        parseFloat(cs.paddingTop) -
        parseFloat(cs.paddingBottom);
      setSize({ w: Math.floor(w), h: Math.floor(h) });
    };
    read();
    let t: ReturnType<typeof setTimeout>;
    const ro = new ResizeObserver(() => {
      clearTimeout(t);
      t = setTimeout(read, 200);
    });
    ro.observe(el);
    return () => {
      clearTimeout(t);
      ro.disconnect();
    };
  }, [active]);
  return [ref, size] as const;
}

export function BookRoute() {
  const { bookId = "" } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const book = useBook(bookId);
  const unlocked = useIsUnlocked(book.data);
  const pages = usePages(bookId, unlocked);
  const addPage = useAddPage(bookId);
  const throwAway = useThrowAwayPage(bookId);
  const updateBook = useUpdateBook(bookId);
  const night = usePrefs((s) => s.nightMode);
  const setTheme = usePrefs((s) => s.setTheme);
  const calm = useCalm();
  const {
    activePageId,
    setActivePage,
    adding,
    setAdding,
    pending,
    setPending,
    patchPending,
  } = useBookUi();

  // ?page=<id> (from search or the mood calendar): open the book at that page, cover already
  // open. (A locked diary still closes until it's unlocked: see below.)
  const [params] = useSearchParams();
  const wantedPage = params.get("page");
  const [phase, setPhase] = useState<Phase>(() =>
    wantedPage ? "open" : "closed",
  );
  const [current, setCurrent] = useState(0);
  // Set while rendering (not in an effect), so the flip book's first page is already right.
  const [jumpedTo, setJumpedTo] = useState<string | null>(null);
  if (wantedPage && jumpedTo !== wantedPage && pages.data) {
    const i = pages.data.findIndex((p) => p.id === wantedPage);
    setJumpedTo(wantedPage);
    if (i >= 0) setCurrent(i);
  }
  useEffect(() => {
    if (jumpedTo && pages.data?.some((p) => p.id === jumpedTo))
      useBookUi.getState().setActivePage(jumpedTo);
  }, [jumpedTo, pages.data]);
  const flipRef = useRef<FlipBookHandle>(null);
  const evening = useRef(false);
  const [stageRef, stage] = useBoxSize(phase === "open" || phase === "closing");

  const theme = getTheme(book.data?.theme);
  const list = pages.data ?? [];
  const pageIds = list.map((p) => p.id);
  const owner = book.data?.role === "owner";
  const backdrop = useBackdropImage();
  // Owner, or write access to the whole book: may add pages. (A page share is just that page.)
  const canWriteBook = owner || book.data?.role === "write";
  const keyStatus = useKeys((s) => s.status);
  const box = stage ? bookBox(stage) : null;
  const twoPages = !!box?.twoPages;

  // While the book is open, the app's own top bar hides so only the theme shows around it.
  const reading = phase === "open" || phase === "closing";
  useEffect(() => {
    if (!reading) return;
    document.body.dataset.reading = "true";
    return () => {
      delete document.body.dataset.reading;
    };
  }, [reading]);

  // This book's unlock token rides along on page requests while it's open.
  useEffect(() => {
    useLocks.getState().setActiveBook(bookId);
    return () => useLocks.getState().setActiveBook(null);
  }, [bookId]);

  // The open book's theme becomes the app's theme.
  useEffect(() => {
    if (book.data) setTheme(book.data.theme);
  }, [book.data, setTheme]);

  // A diary always opens on two facing pages: top up an empty or odd book to a full spread.
  // (Friends can't add pages; a friend with one shared page just sees that page.)
  useEffect(() => {
    const n = pages.data?.length;
    // While a sheet is being torn out the count is briefly odd; the tear tops up itself.
    if (
      n === undefined ||
      !canWriteBook ||
      evening.current ||
      throwAway.isPending ||
      (n > 0 && n % 2 === 0)
    )
      return;
    evening.current = true;
    addPage.mutate(
      {
        count: n === 0 ? 2 : 1,
        ...styleOf(pages.data![n - 1]),
        entry_date: localToday(),
      },
      { onSettled: () => (evening.current = false) },
    );
  }, [pages.data, addPage, canWriteBook, throwAway.isPending]);

  // Carry-over needs to know if the last page can grow into new pages.
  const pageKey = pageIds.join(",");
  useEffect(() => {
    useBookUi
      .getState()
      .setBookAccess(canWriteBook, pageKey ? pageKey.split(",") : []);
  }, [canWriteBook, pageKey]);

  // The owner's browser quietly keeps the encryption up to date: first keys for older pages,
  // and new keys after a friend was removed (they knew the old ones).
  const [upkeepRun, setUpkeepRun] = useState(0);
  const upkeep = useRef({ busy: false, again: false });
  const bookRow = book.data;
  const pageRows = pages.data;
  useEffect(() => {
    if (
      !bookRow ||
      !pageRows ||
      bookRow.role !== "owner" ||
      keyStatus !== "ready" ||
      !unlocked
    )
      return;
    if (!navigator.onLine) return;
    const needed =
      bookRow.key_version === 0 ||
      bookRow.needs_rekey ||
      pageRows.some((p) => p.key_version === 0 || p.needs_rekey);
    if (!needed && upkeepRun === 0) return;
    const state = upkeep.current;
    if (state.busy) {
      state.again = true; // e.g. the refreshed book arrived while a run was going: run once more after
      return;
    }
    state.busy = true;
    // Always work from the server's latest state, never from what the screen last cached.
    const reload = async () => {
      const [b, p] = await Promise.all([
        qc.fetchQuery<Book>({ queryKey: keys.book(bookId), staleTime: 0 }),
        qc.fetchQuery<Page[]>({ queryKey: keys.pages(bookId), staleTime: 0 }),
      ]);
      return { book: b, pages: p };
    };
    void (async () => {
      try {
        do {
          state.again = false;
          const fresh = await reload();
          if (await ownerUpkeep(fresh.book, fresh.pages, reload))
            await reload();
        } while (state.again);
      } catch (err) {
        console.warn("encryption upkeep will retry next time", err);
      } finally {
        state.busy = false;
      }
    })();
    // Runs when the book opens, and again after a friend is removed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    bookRow?.id,
    bookRow?.needs_rekey,
    bookRow?.key_version,
    keyStatus,
    unlocked,
    upkeepRun,
    !!pageRows,
  ]);

  // A locked diary that loses its unlock (expired, or relocked) closes again.
  useEffect(() => {
    if (!unlocked && phase === "open") setPhase("closed");
  }, [unlocked, phase]);

  // The style panel edits the page you touched last, or the first one in view.
  const spreadStart = twoPages ? current - (current % 2) : current;
  const visible = list.slice(spreadStart, spreadStart + (twoPages ? 2 : 1));
  const activePage = visible.find((p) => p.id === activePageId) ?? visible[0];

  // Live connections only for the pages on screen and the spreads either side.
  const nearKey = list
    .slice(Math.max(0, spreadStart - 2), spreadStart + (twoPages ? 4 : 2))
    .map((p) => p.id)
    .join(",");
  const isOpen = phase === "open" || phase === "closing";
  useEffect(() => {
    setNearPages(isOpen && nearKey ? nearKey.split(",") : []);
  }, [isOpen, nearKey]);
  useEffect(() => () => setNearPages([]), []);

  // Two facing pages work as one surface for drawing, the laser and stickers.
  const spreadKey =
    isOpen && twoPages && visible.length === 2
      ? visible.map((p) => p.id).join(",")
      : "";
  useEffect(() => {
    useBookUi.getState().setSpread(spreadKey ? spreadKey.split(",") : []);
  }, [spreadKey]);
  useEffect(() => () => useBookUi.getState().setSpread([]), []);

  const here = usePresence(visible.map((p) => p.id));
  useEffect(() => {
    if (activePage && activePage.id !== activePageId)
      setActivePage(activePage.id);
  }, [activePage, activePageId, setActivePage]);

  // A picture pasted anywhere in the open book (not only into the writing) becomes a sticker
  // on the page you're on. Pasting into the writing is handled by the editor itself.
  const activeWritable = !!activePage && activePage.role !== "read";
  const activeId = activePage?.id;
  useEffect(() => {
    if (phase !== "open" || !activeWritable || !activeId) return;
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement;
      if (
        e.defaultPrevented ||
        t.isContentEditable ||
        ["INPUT", "TEXTAREA"].includes(t.tagName)
      )
        return;
      const file = pictureIn(e.clipboardData);
      if (!file) return;
      e.preventDefault();
      useBookUi.getState().setCutout({ file, pageId: activeId });
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [phase, activeWritable, activeId]);

  // Arrow keys turn pages (but not while you're typing).
  useEffect(() => {
    if (phase !== "open") return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (
        t.isContentEditable ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)
      )
        return;
      if (e.key === "ArrowRight") flipRef.current?.next();
      if (e.key === "ArrowLeft") flipRef.current?.prev();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase]);

  // ---------- a full page continues on the next one (lib/pageFlow.ts) ----------
  const shownKey = isOpen ? visible.map((p) => p.id).join(",") : "";
  useEffect(() => {
    useBookUi.getState().setShown(shownKey ? shownKey.split(",") : []);
    const id = setTimeout(settleShown, 40); // pages can only be measured once they're on screen
    return () => clearTimeout(id);
  }, [shownKey]);
  useEffect(
    () => () => {
      useBookUi.setState({ shown: [], pending: null, adding: false });
    },
    [],
  );

  // The last page is full: add two more. The writing stays put until they're there.
  const askedForPages = useRef(false);
  useEffect(() => {
    if (!adding || askedForPages.current || !list.length) return;
    askedForPages.current = true;
    const last = list[list.length - 1];
    addPage
      .mutateAsync({ count: 2, ...styleOf(last), entry_date: localToday() })
      .catch(() => {
        stopWaiting(last.id); // don't ask over and over; the next change tries again
        useBookUi
          .getState()
          .showNotice(last.id, "Couldn’t add a page. Your writing is still here");
      })
      .finally(() => {
        askedForPages.current = false;
        setAdding(false);
      });
  }, [adding, list, addPage, setAdding]);
  useEffect(() => {
    if (adding) return;
    const id = setTimeout(settleShown, 40);
    return () => clearTimeout(id);
  }, [adding, pageKey]);

  // While writing is on its way to the next page the book may remount (new pages) and drop
  // focus; keep catching keystrokes so none of them are lost in between.
  const handingOff = pending !== null;
  useEffect(() => {
    if (!handingOff) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      const el = document.activeElement as HTMLElement | null;
      if (el?.isContentEditable || el?.closest("input, textarea, select"))
        return; // something else has it
      const ch = e.key === "Enter" ? "\n" : e.key.length === 1 ? e.key : null;
      const s = useBookUi.getState();
      if (ch === null || !s.pending) return;
      e.preventDefault();
      s.patchPending({ text: s.pending.text + ch });
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [handingOff]);

  // Turn to the page the cursor is going to, then hand it over.
  // (Depends on the target, not the text, so buffered keystrokes don't restart the timer.)
  const pendingTarget =
    pending && !pending.ready && !adding ? pending.pageId : null;
  const targetAt = pendingTarget ? pageIds.indexOf(pendingTarget) : -1;
  const targetShown = visible.some((p) => p.id === pendingTarget);
  useEffect(() => {
    if (!pendingTarget) return;
    if (targetAt < 0) return setPending(null); // that page is gone
    if (targetShown) {
      const id = setTimeout(() => patchPending({ ready: true }), 60);
      return () => clearTimeout(id);
    }
    const turn = () =>
      targetAt > spreadStart
        ? flipRef.current?.next()
        : flipRef.current?.prev();
    turn();
    const id = setInterval(turn, 2000); // a turn already under way ignores the first try
    return () => clearInterval(id);
  }, [
    pendingTarget,
    targetAt,
    targetShown,
    spreadStart,
    patchPending,
    setPending,
  ]);

  /** Save, then forget the unlock token and the page text, so the code is needed again. */
  const relock = async () => {
    await flushAll();
    if (!book.data?.locked) return;
    list.forEach((p) => dropPageDoc(p.id));
    qc.removeQueries({ queryKey: keys.pages(bookId) });
    useLocks.getState().forget(bookId);
  };

  // Leaving the book (shelf link, back button) locks it again too.
  const relockRef = useRef(relock);
  relockRef.current = relock;
  useEffect(() => () => void relockRef.current(), []);

  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const coverRef = useRef<HTMLButtonElement>(null);
  /** Where the cover was when it opened: the pages grow out of it, and shrink back into it. */
  const coverAt = useRef<DOMRect | null>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const grown = useRef(false);
  const fromCover = !calm && !!coverAt.current;

  const open = () => {
    if (phaseRef.current !== "closed") return;
    phaseRef.current = "opening";
    coverAt.current = coverRef.current?.getBoundingClientRect() ?? null;
    grown.current = false;
    setPhase("opening");
    setTimeout(() => setPhase("open"), calm ? 0 : 640); // the cover is most of the way open
  };

  // The pages appear exactly over where the cover was, then grow to fill the window.
  const frameReady = phase === "open" && !!box;
  useLayoutEffect(() => {
    const frame = frameRef.current;
    const cover = coverAt.current;
    if (!frameReady || !frame || !cover || calm || grown.current) return;
    grown.current = true;
    frame.animate(
      [
        { transform: onCover(frame.getBoundingClientRect(), cover, twoPages) },
        { transform: "none" },
      ],
      {
        duration: 720,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      },
    );
  }, [frameReady, calm, twoPages]);

  const close = async () => {
    setPhase("closing"); // pages shrink back onto the cover…
    const frame = frameRef.current;
    const cover = coverAt.current;
    const shrink =
      frame && cover && !calm
        ? frame
            .animate(
              [
                { transform: "none" },
                {
                  transform: onCover(
                    frame.getBoundingClientRect(),
                    cover,
                    twoPages,
                  ),
                },
              ],
              {
                duration: 520,
                easing: "cubic-bezier(0.55, 0, 0.35, 1)",
                fill: "forwards",
              },
            )
            .finished.catch(() => {})
        : new Promise((r) => setTimeout(r, calm ? 0 : 420));
    await Promise.all([relock(), shrink]);
    setPhase("shutting"); // …then the cover swings shut
    setTimeout(() => setPhase("closed"), 30);
  };

  const addSpread = () => {
    addPage.mutate(
      { count: 2, ...styleOf(list[list.length - 1]), entry_date: localToday() },
      {
        onSuccess: (added) => {
          setCurrent(list.length); // the remounted book opens on the new spread
          setActivePage(added[0].id);
        },
      },
    );
  };

  // A failed refresh doesn't hide a diary we already have (opened offline, say), unless
  // the server says it's gone.
  const gone = [book.error, pages.error].some(
    (e) => e instanceof ApiError && e.status === 404,
  );
  if (gone || (book.isError && !book.data) || (pages.isError && !pages.data)) {
    return (
      <div className="mx-auto max-w-md p-8 text-center">
        <p className="mb-4">
          {gone
            ? "This diary isn’t shared with you any more, or it was deleted."
            : "This diary couldn’t be opened."}
        </p>
        <Link className="btn btn-primary" to="/">
          Back to your shelf
        </Link>
      </div>
    );
  }
  if (!book.data) {
    return <p className="p-10 text-center text-muted">Finding your diary…</p>;
  }

  // ---------- closed: the cover ----------
  if (phase === "closed" || phase === "opening" || phase === "shutting") {
    const swung = phase !== "closed";
    return (
      <div className="flex flex-col items-center gap-5 px-4 pt-4 pb-12">
        {backdrop.image && (
          <div className="fixed inset-0 -z-10">
            <Backdrop image={backdrop.image} pixel={backdrop.pixel} />
          </div>
        )}
        {/* Petals fall over the background picture, behind the cover. */}
        <ThemeParticles className="fixed inset-0 -z-[5]" />
        <button
          ref={coverRef}
          onClick={() => unlocked && open()}
          aria-label={
            unlocked
              ? `Open ${book.data.title}`
              : `${book.data.title} is locked`
          }
          className="cover-stage relative cursor-pointer"
          style={{ width: COVER_WIDTH }}
        >
          <div className="cover-first-page" />
          <div className={`cover-swing relative ${swung ? "is-open" : ""}`}>
            <BookCover
              theme={theme}
              cover={book.data.cover}
              night={night}
              title={book.data.title}
              locked={book.data.locked && !unlocked}
            />
          </div>
        </button>

        {unlocked ? (
          <p className="font-heading text-xl text-muted">
            {phase === "opening" ? "Opening…" : "Tap the cover to open"}
          </p>
        ) : (
          <UnlockForm bookId={bookId} onUnlocked={open} />
        )}

        <div className="cover-tools glass flex flex-wrap items-center justify-center gap-1 rounded-2xl p-1">
          <button
            className="icon-tool"
            onClick={() => navigate("/")}
            aria-label="Back to shelf"
            data-tip="Back to shelf"
          >
            <Library size={18} aria-hidden />
          </button>
          <DecoratePanel book={book.data} up />
          {owner && (
            <ThemeSwitch
              value={book.data.theme}
              onChange={(t) => updateBook.mutate({ theme: t })}
            />
          )}
          {owner && <DiarySettings book={book.data} />}
          <SharePanel
            book={book.data}
            page={undefined}
            pageNumber={undefined}
            onRemoved={() => setUpkeepRun((n) => n + 1)}
          />
        </div>
      </div>
    );
  }

  // ---------- open: the pages, centred with the theme around them ----------
  const atStart = spreadStart === 0;
  const atEnd = spreadStart + visible.length >= list.length;
  const pageLabel =
    visible.length === 2
      ? `Pages ${spreadStart + 1} and ${spreadStart + 2} of ${list.length}`
      : `Page ${Math.min(spreadStart + 1, list.length)} of ${list.length}`;
  const ready =
    pageIds.length > 0 &&
    (pageIds.length % 2 === 0 || !canWriteBook) &&
    !!box &&
    box.h > 100;
  const pageNumber = activePage ? list.indexOf(activePage) + 1 : undefined;

  return (
    <div
      className={`fixed inset-0 z-20 flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] ${backdrop.image ? "has-backdrop" : ""}`}
    >
      <Backdrop image={backdrop.image} pixel={backdrop.pixel} />
      {/* Petals fall over the background picture, behind the book. */}
      <ThemeParticles className="fixed inset-0 z-0" />
      {/* On screen: just the book, Close book (top left) and the dustbin (bottom right). Every
          other tool hangs in a blind at the top right, pulled down by its cord. The tools float
          over the book, so its size never changes (a resized book rebuilds its pages). */}
      <div
        className={`${phase === "closing" ? "bars-out" : "bars-in"} fixed top-2 left-2 z-[60] flex flex-col items-start gap-2`}
      >
        <button
          className="icon-tool on-glass"
          onClick={close}
          aria-label="Close book"
          data-tip="Close book"
          data-tip-side="right"
        >
          <X size={19} aria-hidden />
        </button>
        {/* Friends coming and going never move anything. */}
        <Presence people={here} />
      </div>

      <div
        className={`${phase === "closing" ? "bars-out" : "bars-in"} relative z-[70]`}
      >
        <ToolBlind>
          <div className="tool-blind-row">
            <span className="min-w-0 flex-1 truncate px-1 font-heading text-base">
              {book.data.title}
            </span>
            {!owner && (
              <span className="shrink-0 rounded-full bg-bg2 px-2 py-0.5 text-[0.65rem] text-muted">
                {activePage?.role === "read"
                  ? "Read only"
                  : `${book.data.owner_name ?? "A friend"}’s diary`}
              </span>
            )}
          </div>
          {activePage && activePage.role !== "read" && (
            <StylePanel bookId={bookId} page={activePage} />
          )}
          <div className="tool-blind-row">
            <LaserTool />
            <DrawToggle disabled={!activeWritable} />
            <StickerTray
              pageId={activePage?.id ?? null}
              disabled={!activeWritable}
            />
          </div>
          <div className="tool-blind-row">
            {canWriteBook && (
              <button
                className="icon-tool"
                onClick={addSpread}
                disabled={addPage.isPending}
                aria-label="Add two pages"
                data-tip="Add two pages"
              >
                <Plus size={19} aria-hidden />
              </button>
            )}
            {/* Shown here; read out by the hidden live line below. */}
            <span
              className="tool-blind-label ml-auto"
              data-label={
                visible.length === 2
                  ? `${spreadStart + 1}–${spreadStart + 2} of ${list.length}`
                  : `${Math.min(spreadStart + 1, list.length)} of ${list.length}`
              }
              aria-hidden
            />
          </div>
          <div className="tool-blind-row">
            {owner && (
              <ThemeSwitch
                value={book.data.theme}
                onChange={(t) => updateBook.mutate({ theme: t })}
              />
            )}
            <SharePanel
              book={book.data}
              page={activePage}
              pageNumber={pageNumber}
              onRemoved={() => setUpkeepRun((n) => n + 1)}
            />
            {owner && <DiarySettings book={book.data} />}
          </div>
        </ToolBlind>
      </div>
      <p className="sr-only" aria-live="polite">
        {pageLabel}
      </p>

      <div
        ref={stageRef}
        className={`relative flex min-h-0 flex-1 items-center justify-center px-11 pt-12 pb-14 sm:px-14 sm:py-2 ${
          fromCover
            ? ""
            : phase === "closing"
              ? "book-zoom-out"
              : "book-zoom-in"
        }`}
      >
        {ready && box ? (
          <div className="relative flex-none">
            {/* Turn the page: one arrow either side of the book, just outside it. */}
            <span
              className={`${phase === "closing" ? "bars-out" : "bars-in"} page-turn right-full`}
            >
            <button
              className="icon-tool on-glass"
              onClick={() => flipRef.current?.prev()}
              disabled={atStart}
              aria-label="Previous"
              data-tip="Previous page"
            >
              <ChevronLeft size={19} aria-hidden />
            </button>
            </span>
            <span
              className={`${phase === "closing" ? "bars-out" : "bars-in"} page-turn left-full`}
            >
            <button
              className="icon-tool on-glass"
              onClick={() => flipRef.current?.next()}
              disabled={atEnd}
              aria-label="Next"
              data-tip="Next page"
            >
              <ChevronRight size={19} aria-hidden />
            </button>
            </span>
            <div
              ref={frameRef}
              className="book-frame"
              style={{ width: box.w, height: box.h }}
            >
              <FlipBook
                // remount when pages are added/removed, calm mode flips, or the window resizes
                key={`${pageIds.join(",")}|${calm}|${box.w}x${box.h}`}
                ref={flipRef}
                bookId={bookId}
                pageIds={pageIds}
                startPage={Math.min(current, pageIds.length - 1)}
                calm={calm}
                width={box.w}
                height={box.h}
                onFlip={setCurrent}
                onOrientation={() => {}}
              />
              <SpreadInk />
            </div>
          </div>
        ) : fromCover ? null : (
          <p className="p-10 text-center text-muted">
            Getting the pages ready…
          </p>
        )}
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-2">
        <div className="pointer-events-auto">
          <DrawPalette pageId={activePage?.id ?? null} />
        </div>
      </div>
      <CutoutEditor />

      {owner && (
        <div
          className={`${phase === "closing" ? "bars-out" : "bars-in"} fixed right-2 bottom-[calc(0.5rem+env(safe-area-inset-bottom))] z-[60]`}
        >
          <Dustbin
            pages={visible.map((p) => binPage(list, list.indexOf(p), twoPages))}
            calm={calm}
            onTear={(ids) => throwAway.mutateAsync(ids)}
          />
        </div>
      )}
    </div>
  );
}

/** "Rahul is here": friends on the pages you're looking at, right now. */
function Presence({
  people,
}: {
  people: { id: string; name: string; color: string }[];
}) {
  if (!people.length) return null;
  const names = people.map((p) => p.name);
  const text =
    names.length === 1
      ? `${names[0]} is here`
      : names.length === 2
        ? `${names[0]} and ${names[1]} are here`
        : `${names[0]} and ${names.length - 1} others are here`;
  return (
    // Small faces under Close book; point at one for the name.
    <div className="presence rise flex flex-col items-center gap-1">
      {people.slice(0, 4).map((p) => (
        <span
          key={p.id}
          className="grid h-7 w-7 place-items-center rounded-full text-xs font-bold text-white shadow ring-2 ring-paper"
          style={{ background: p.color }}
          data-tip={`${p.name} is here`}
          data-tip-side="right"
          aria-hidden
        >
          {p.name.slice(0, 1).toUpperCase()}
        </span>
      ))}
      <span className="sr-only" aria-live="polite">
        {text}
      </span>
    </div>
  );
}

function ThemeSwitch({
  value,
  onChange,
}: {
  value: ThemeId;
  onChange: (t: ThemeId) => void;
}) {
  const icon = {
    sakura: <Flower2 size={18} aria-hidden />,
    autumn: <Leaf size={18} aria-hidden />,
  } as Record<string, ReactNode>;
  return (
    <div role="radiogroup" aria-label="Book theme" className="flex gap-0.5">
      {THEME_LIST.map((t) => (
        <button
          key={t.id}
          role="radio"
          aria-checked={value === t.id}
          aria-label={t.name}
          data-tip={`${t.name} theme`}
          onClick={() => onChange(t.id)}
          className="icon-tool"
        >
          {icon[t.id] ?? t.name.slice(0, 1)}
        </button>
      ))}
    </div>
  );
}
