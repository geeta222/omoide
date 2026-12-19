import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react'
import HTMLFlipBook from 'react-pageflip'
import { DiaryPage } from './DiaryPage'

export interface FlipBookHandle {
  next: () => void
  prev: () => void
}

interface Props {
  bookId: string
  pageIds: string[]
  startPage: number
  calm: boolean
  onFlip: (index: number) => void
  onOrientation: (o: 'portrait' | 'landscape') => void
}

interface PageFlipApi {
  flipNext: () => void
  flipPrev: () => void
  turnToNextPage: () => void
  turnToPrevPage: () => void
  getOrientation: () => 'portrait' | 'landscape'
  getUI?: () => { onResize?: () => void } | undefined
}

/**
 * The page-turning book (react-pageflip).
 *
 * page-flip moves our page elements into its own wrapper, so React must never add or
 * remove pages inside a live instance. Instead the parent gives this component a `key`
 * made from the page ids: adding a page remounts the book at the right spread. The
 * page text lives in Yjs docs outside React (lib/pageDocs.ts), so nothing is lost.
 */
export const FlipBook = forwardRef<FlipBookHandle, Props>(function FlipBook(
  { bookId, pageIds, startPage, calm, onFlip, onOrientation },
  ref,
) {
  const flipRef = useRef<{ pageFlip: () => PageFlipApi | undefined }>(null)

  useImperativeHandle(ref, () => ({
    next: () => {
      const pf = flipRef.current?.pageFlip()
      if (calm) pf?.turnToNextPage()
      else pf?.flipNext()
    },
    prev: () => {
      const pf = flipRef.current?.pageFlip()
      if (calm) pf?.turnToPrevPage()
      else pf?.flipPrev()
    },
  }))

  // page-flip never removes its window resize listener; do it ourselves on unmount.
  useEffect(() => {
    const flip = flipRef
    return () => {
      const ui = flip.current?.pageFlip()?.getUI?.()
      if (ui?.onResize) window.removeEventListener('resize', ui.onResize)
    }
  }, [])

  // Stable children: built once per mount. Pages update themselves through hooks.
  const children = useMemo(
    () => pageIds.map((id, i) => <DiaryPage key={id} bookId={bookId} pageId={id} index={i} />),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  return (
    <HTMLFlipBook
      ref={flipRef}
      className="mx-auto"
      style={{}}
      startPage={startPage}
      size="stretch"
      width={440}
      height={600}
      minWidth={260}
      maxWidth={540}
      minHeight={360}
      maxHeight={760}
      drawShadow
      maxShadowOpacity={0.35}
      flippingTime={calm ? 1 : 850}
      usePortrait
      startZIndex={0}
      autoSize
      showCover={false}
      mobileScrollSupport={false}
      clickEventForward
      // Mouse/touch flipping would fight with writing, so pages turn with the buttons/arrow keys.
      useMouseEvents={false}
      swipeDistance={30}
      showPageCorners={false}
      disableFlipByClick
      renderOnlyPageLengthChange
      onFlip={(e: { data: number }) => onFlip(e.data)}
      onInit={(e: { data: { mode: 'portrait' | 'landscape' } }) => onOrientation(e.data.mode)}
      onChangeOrientation={(e: { data: 'portrait' | 'landscape' }) => onOrientation(e.data)}
    >
      {children}
    </HTMLFlipBook>
  )
})
