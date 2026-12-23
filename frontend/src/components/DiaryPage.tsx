import { forwardRef, useEffect, useState, type CSSProperties } from 'react'
import { FONT_FALLBACK, getFont, inkHex, loadFont } from '../lib/fonts'
import { useMoodIndex } from '../lib/ai/moodIndex'
import { moodOf } from '../lib/ai/moods'
import { usePage, usePageDoc } from '../lib/hooks'
import { colorFor } from '../lib/pageDocs'
import { useBookUi } from '../store/bookUi'
import { usePrefs } from '../store/prefs'
import { DateTimeBar } from './DateTimeBar'
import { InkLayer } from './InkLayer'
import { LaserLayer } from './LaserLayer'
import { PageEditor } from './PageEditor'
import { StickerLayer } from './StickerLayer'

interface Props {
  bookId: string
  pageId: string
  index: number
}

/**
 * One sheet in the flip book. react-pageflip keeps the element it was first given,
 * so this component reads everything it shows from hooks, never from changing props.
 */
export const DiaryPage = forwardRef<HTMLDivElement, Props>(function DiaryPage({ bookId, pageId, index }, ref) {
  const page = usePage(bookId, pageId)
  const night = usePrefs((s) => s.nightMode)
  const previewFont = useBookUi((s) => (s.activePageId === pageId ? s.previewFont : null))
  const setActivePage = useBookUi((s) => s.setActivePage)

  const font = getFont(previewFont ?? page?.font ?? 'caveat')
  useEffect(() => {
    void loadFont(font.id)
  }, [font.id])

  const style = {
    '--page-font': `${font.family}, ${FONT_FALLBACK}`,
    '--page-size': font.size,
    '--page-ink': inkHex(page?.ink_color ?? 'black', night),
  } as CSSProperties

  const side = index % 2 === 0 ? 'is-left' : 'is-right'

  return (
    <div ref={ref} className="diary-page" data-density="soft" data-page-id={pageId}>
      {page && (
        <div
          className={`paper paper-${page.paper_style} ${side}`}
          style={style}
          onFocusCapture={() => setActivePage(pageId)}
          onPointerDown={() => setActivePage(pageId)}
        >
          <DateTimeBar page={page} />
          <div className="paper-body pt-[0.4rem]">
            <PageEditor pageId={pageId} index={index} />
          </div>
          <footer className="flex items-center justify-between px-[2.9rem] py-2 font-ui text-[0.7rem] text-muted select-none">
            <PageStatus pageId={pageId} />
            <span className="flex items-center gap-1.5">
              <PageMoodBadge pageId={pageId} />
              <span className="font-hand text-base">{index + 1}</span>
            </span>
          </footer>
          <PageArt pageId={pageId} />
          <LaserLayer pageId={pageId} />
        </div>
      )}
    </div>
  )
})

/** How this page feels (read on this device), when mood & search is on. */
function PageMoodBadge({ pageId }: { pageId: string }) {
  const on = usePrefs((s) => s.aiOn)
  const rec = useMoodIndex((s) => s.pages[pageId])
  const mood = on && rec ? moodOf(rec.mood) : null
  if (!mood) return null
  return (
    <span className="text-sm" role="img" aria-label={`Feels ${mood.label.toLowerCase()}`} title={`Feels ${mood.label.toLowerCase()} (a guess, made on this device)`} data-testid="page-mood">
      {mood.emoji}
    </span>
  )
}

/** Stickers and drawing, over the writing, once the page's document is open. */
function PageArt({ pageId }: { pageId: string }) {
  const { doc, status, role, closed } = usePageDoc(pageId)
  if (status !== 'ready') return null
  const canEdit = role !== 'read' && !closed
  return (
    <>
      <StickerLayer doc={doc} pageId={pageId} canEdit={canEdit} />
      <InkLayer doc={doc} pageId={pageId} canEdit={canEdit} />
    </>
  )
}

/** Save state, or a short notice like "This page is full". */
function PageStatus({ pageId }: { pageId: string }) {
  const { status, sync, role, local } = usePageDoc(pageId)
  const authors = useBookUi((s) => s.authors[pageId])
  const notice = useBookUi((s) => (s.notice?.pageId === pageId ? s.notice : null))
  const [, rerender] = useState(0)
  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => rerender((n) => n + 1), 2600)
    return () => clearTimeout(id)
  }, [notice])
  if (notice && Date.now() - notice.at < 2500) {
    return (
      <span aria-live="polite" className="font-semibold text-accent">
        {notice.text}
      </span>
    )
  }
  if (authors?.length) {
    // Who wrote on this page, in the colours their writing is underlined with.
    return (
      <span className="flex flex-wrap items-center gap-x-2" aria-label="Written by">
        {authors.map((a) => (
          <span key={a.id} className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full" style={{ background: colorFor(a.id) }} aria-hidden />
            {a.name}
          </span>
        ))}
      </span>
    )
  }
  if (status !== 'ready') return <span />
  if (role === 'read') return <span>Read only</span>
  const label: Record<string, string> = {
    saving: 'Saving…',
    saved: 'Saved',
    connecting: local ? 'Saved on this device' : 'Connecting…',
    offline: local ? 'Offline · saved on this device' : 'Offline · not saved yet',
  }
  return (
    <span aria-live="polite" data-sync={sync}>
      {label[sync]}
    </span>
  )
}
