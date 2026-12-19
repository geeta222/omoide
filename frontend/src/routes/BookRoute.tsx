import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { BookCover } from '../components/BookCover'
import { FlipBook, type FlipBookHandle } from '../components/FlipBook'
import { StylePanel } from '../components/StylePanel'
import type { ThemeId } from '../lib/api'
import { useAddPage, useBook, usePages, useUpdateBook } from '../lib/hooks'
import { flushAll } from '../lib/pageDocs'
import { useBookUi } from '../store/bookUi'
import { usePrefs } from '../store/prefs'
import { getTheme, THEME_LIST } from '../themes'
import { useCalm } from '../useCalm'

type Phase = 'closed' | 'opening' | 'open' | 'closing'

function localToday(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function BookRoute() {
  const { bookId = '' } = useParams()
  const navigate = useNavigate()
  const book = useBook(bookId)
  const pages = usePages(bookId)
  const addPage = useAddPage(bookId)
  const updateBook = useUpdateBook(bookId)
  const night = usePrefs((s) => s.nightMode)
  const setTheme = usePrefs((s) => s.setTheme)
  const calm = useCalm()
  const { activePageId, setActivePage } = useBookUi()

  const [phase, setPhase] = useState<Phase>('closed')
  const [current, setCurrent] = useState(0)
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('landscape')
  const flipRef = useRef<FlipBookHandle>(null)
  const creatingFirst = useRef(false)

  const theme = getTheme(book.data?.theme)
  const list = pages.data ?? []
  const pageIds = list.map((p) => p.id)

  // The open book's theme becomes the app's theme.
  useEffect(() => {
    if (book.data) setTheme(book.data.theme)
  }, [book.data, setTheme])

  // A brand-new book gets its first page automatically.
  useEffect(() => {
    if (pages.data && pages.data.length === 0 && !creatingFirst.current) {
      creatingFirst.current = true
      addPage.mutate({ entry_date: localToday() })
    }
  }, [pages.data, addPage])

  // The style panel edits the page you touched last, or the first one in view.
  // In two-page view the spread always starts on an even index (pages 1–2, 3–4, ...).
  const spreadStart = orientation === 'landscape' ? current - (current % 2) : current
  const visible = list.slice(spreadStart, spreadStart + (orientation === 'landscape' ? 2 : 1))
  const activePage = visible.find((p) => p.id === activePageId) ?? visible[0]
  useEffect(() => {
    if (activePage && activePage.id !== activePageId) setActivePage(activePage.id)
  }, [activePage, activePageId, setActivePage])

  // Arrow keys turn pages (but not while you're typing).
  useEffect(() => {
    if (phase !== 'open') return
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return
      if (e.key === 'ArrowRight') flipRef.current?.next()
      if (e.key === 'ArrowLeft') flipRef.current?.prev()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [phase])

  const open = () => {
    if (phase !== 'closed') return
    setPhase('opening')
    setTimeout(() => setPhase('open'), calm ? 0 : 850)
  }
  const close = async () => {
    await flushAll()
    setPhase('closing')
    setTimeout(() => setPhase('closed'), 30) // one frame with the cover open, then swing shut
  }
  const backToShelf = async () => {
    await flushAll()
    navigate('/')
  }

  const newPage = () => {
    const last = list[list.length - 1]
    addPage.mutate(
      // New pages keep the look of the last page.
      { font: last?.font, ink_color: last?.ink_color, paper_style: last?.paper_style, entry_date: localToday() },
      {
        onSuccess: (page) => {
          setCurrent(list.length) // the remounted book opens on the new page
          setActivePage(page.id)
        },
      },
    )
  }

  if (book.isError || pages.isError) {
    return (
      <div className="mx-auto max-w-md p-8 text-center">
        <p className="mb-4">This book couldn’t be found.</p>
        <Link className="btn btn-primary" to="/">
          Back to your shelf
        </Link>
      </div>
    )
  }
  if (!book.data || !pages.data) {
    return <p className="p-10 text-center text-muted">Finding your book…</p>
  }

  const step = orientation === 'landscape' ? 2 : 1
  const atStart = spreadStart === 0
  const atEnd = spreadStart + step >= list.length
  const pageLabel =
    visible.length === 2
      ? `Pages ${spreadStart + 1}–${spreadStart + 2} of ${list.length}`
      : `Page ${Math.min(spreadStart + 1, list.length)} of ${list.length}`

  // ---------- closed: the cover ----------
  if (phase !== 'open') {
    const swinging = phase === 'opening'
    return (
      <div className="flex flex-col items-center gap-6 px-4 pt-6 pb-16">
        <button
          onClick={open}
          aria-label={`Open ${book.data.title}`}
          className="cover-stage relative w-[min(78vw,360px)] cursor-pointer"
        >
          <div className="cover-first-page" />
          <div className={`cover-swing relative ${swinging ? 'is-open' : ''} ${phase === 'closing' ? 'is-open' : ''}`}>
            <BookCover theme={theme} night={night} title={book.data.title} />
          </div>
        </button>
        <p className="font-hand text-2xl text-muted">{swinging ? 'Opening…' : 'Tap the cover to open'}</p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button className="btn btn-ghost" onClick={backToShelf}>
            ← Shelf
          </button>
          <ThemeSwitch value={book.data.theme} onChange={(t) => updateBook.mutate({ theme: t })} />
        </div>
      </div>
    )
  }

  // ---------- open: the pages ----------
  return (
    <div className="flex flex-col items-center gap-3 px-2 pt-2 pb-10 sm:px-4">
      <div className="flex w-full max-w-[1100px] flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button className="btn btn-ghost" onClick={close} title="Close the book">
            📕 <span className="hidden sm:inline">Close</span>
          </button>
          <h1 className="font-hand truncate text-2xl sm:text-3xl">{book.data.title}</h1>
        </div>
        <ThemeSwitch value={book.data.theme} onChange={(t) => updateBook.mutate({ theme: t })} />
      </div>

      <StylePanel bookId={bookId} page={activePage} />

      <div
        className="relative w-full rise"
        // Keep the whole spread on screen: width follows the window height (page ratio 440:600).
        style={{ maxWidth: 'min(1100px, max(300px, calc((100dvh - 240px) * 1.4667)))' }}
      >
        {pageIds.length > 0 && (
          <FlipBook
            // remount whenever pages are added/removed or calm mode flips (see FlipBook.tsx)
            key={`${pageIds.join(',')}|${calm}`}
            ref={flipRef}
            bookId={bookId}
            pageIds={pageIds}
            startPage={Math.min(current, pageIds.length - 1)}
            calm={calm}
            onFlip={setCurrent}
            onOrientation={setOrientation}
          />
        )}
      </div>

      <nav className="flex items-center gap-3" aria-label="Turn pages">
        <button className="icon-btn" onClick={() => flipRef.current?.prev()} disabled={atStart} aria-label="Previous page">
          ‹
        </button>
        <span className="min-w-[9rem] text-center text-sm text-muted" aria-live="polite">
          {pageLabel}
        </span>
        <button className="icon-btn" onClick={() => flipRef.current?.next()} disabled={atEnd} aria-label="Next page">
          ›
        </button>
        <button className="btn btn-primary" onClick={newPage} disabled={addPage.isPending}>
          + New page
        </button>
      </nav>
    </div>
  )
}

function ThemeSwitch({ value, onChange }: { value: ThemeId; onChange: (t: ThemeId) => void }) {
  return (
    <div role="radiogroup" aria-label="Book theme" className="glass flex gap-1 rounded-full p-1">
      {THEME_LIST.map((t) => (
        <button
          key={t.id}
          role="radio"
          aria-checked={value === t.id}
          onClick={() => onChange(t.id)}
          className={`rounded-full px-3 py-1.5 text-sm transition-colors ${
            value === t.id ? 'bg-accent text-accent-ink' : 'text-ink hover:bg-bg2'
          }`}
        >
          {t.emoji} {t.name}
        </button>
      ))}
    </div>
  )
}
