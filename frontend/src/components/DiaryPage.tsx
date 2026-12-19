import { forwardRef, useEffect, type CSSProperties } from 'react'
import { FONT_FALLBACK, getFont, inkHex, loadFont } from '../lib/fonts'
import { usePage, usePageDoc } from '../lib/hooks'
import { useBookUi } from '../store/bookUi'
import { usePrefs } from '../store/prefs'
import { DateTimeBar } from './DateTimeBar'
import { PageEditor } from './PageEditor'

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
    <div ref={ref} className="diary-page" data-density="soft">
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
          <footer className="flex items-center justify-between px-[1.4rem] py-2 font-ui text-[0.7rem] text-muted select-none">
            <SaveStatus pageId={pageId} />
            <span className="font-hand text-base">{index + 1}</span>
          </footer>
        </div>
      )}
    </div>
  )
})

function SaveStatus({ pageId }: { pageId: string }) {
  const { status, error } = usePageDoc(pageId)
  const label: Record<string, string> = {
    dirty: 'Writing…',
    saving: 'Saving…',
    saved: 'Saved ✓',
    'save-error': 'Not saved yet, retrying…',
  }
  return (
    <span aria-live="polite" title={status === 'save-error' ? error : undefined}>
      {label[status] ?? ''}
    </span>
  )
}
