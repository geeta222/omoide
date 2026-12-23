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
  /** The space the book must fill exactly (measured by the parent). */
  width: number
  height: number
  onFlip: (index: number) => void
  onOrientation: (o: 'portrait' | 'landscape') => void
}

interface PageFlipApi {
  flipNext: (corner?: 'top' | 'bottom') => void
  flipPrev: (corner?: 'top' | 'bottom') => void
  turnToNextPage: () => void
  turnToPrevPage: () => void
  getUI?: () => { onResize?: () => void } | undefined
}

/** Below this width one page shows at a time (phones, narrow windows). */
export const TWO_PAGE_MIN_WIDTH = 720

/**
 * The page-turning book (react-pageflip), sized to fill the given box exactly.
 *
 * page-flip moves our page elements into its own wrapper, so React must never add or
 * remove pages inside a live instance. Instead the parent gives this component a `key`
 * made from the page ids and the box size: a change remounts the book at the right spread.
 * The page text lives in Yjs docs outside React (lib/pageDocs.ts), so nothing is lost.
 */
export const FlipBook = forwardRef<FlipBookHandle, Props>(function FlipBook(
  { bookId, pageIds, startPage, calm, width, height, onFlip, onOrientation },
  ref,
) {
  const flipRef = useRef<{ pageFlip: () => PageFlipApi | undefined }>(null)

  useImperativeHandle(ref, () => ({
    next: () => {
      const pf = flipRef.current?.pageFlip()
      if (calm) pf?.turnToNextPage()
      else pf?.flipNext('bottom') // lifted from the bottom corner, the way a hand turns a page
    },
    prev: () => {
      const pf = flipRef.current?.pageFlip()
      if (calm) pf?.turnToPrevPage()
      else pf?.flipPrev('bottom')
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

  // With autoSize, page-flip makes the book as tall as width x (height / (2 x pageWidth)),
  // so passing the exact page size makes the spread fill the box edge to edge.
  const portrait = width < TWO_PAGE_MIN_WIDTH
  const pageWidth = portrait ? width : Math.floor(width / 2)

  return (
    <HTMLFlipBook
      ref={flipRef}
      className=""
      style={{}}
      startPage={startPage}
      size="stretch"
      width={pageWidth}
      height={height}
      // In a narrow box, a minWidth of the whole box forces one page at a time.
      minWidth={portrait ? width : 300}
      maxWidth={pageWidth}
      minHeight={100}
      maxHeight={height}
      drawShadow
      maxShadowOpacity={0.5}
      flippingTime={calm ? 1 : 1000}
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
