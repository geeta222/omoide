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

interface Point {
  x: number
  y: number
}

interface PageFlipApi {
  flipNext: (corner?: 'top' | 'bottom') => void
  flipPrev: (corner?: 'top' | 'bottom') => void
  turnToNextPage: () => void
  turnToPrevPage: () => void
  getUI?: () => { onResize?: () => void } | undefined
  // The parts used to turn a page by hand (see turnByHand).
  getState?: () => string
  getOrientation?: () => 'portrait' | 'landscape'
  getPageCount?: () => number
  getCurrentPageIndex?: () => number
  getBoundsRect?: () => { height: number; pageWidth: number }
  getRender?: () => { convertToGlobal: (p: Point, direction: 0 | 1) => Point }
  getFlipController?: () => { fold: (p: Point) => void; stopMove: () => void }
}

/** How long a page takes to turn, in ms. Slow enough to see the paper bend. */
const TURN_MS = 1400

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)

/**
 * Turn a page the way a hand does: lift the bottom outer corner, carry it across in a soft
 * arc (slow at first, quicker over the middle, settling at the end), and lay it down.
 * page-flip's own turn moves the corner in a straight line at one speed, which looks
 * mechanical. This drives its "user folds the corner" path instead. Returns false if the
 * library can't (yet) do that, so the caller falls back to its own turn.
 */
function turnByHand(pf: PageFlipApi, forward: boolean, done: () => void): boolean {
  const rect = pf.getBoundsRect?.()
  const render = pf.getRender?.()
  const ctrl = pf.getFlipController?.()
  if (!rect || !render || !ctrl || pf.getState?.() !== 'read') return false
  // One page at a time (phones) places pages differently: leave that to page-flip's own turn.
  if (pf.getOrientation?.() !== 'landscape') return false
  const index = pf.getCurrentPageIndex?.() ?? 0
  const count = pf.getPageCount?.() ?? 0
  if (forward ? index >= count - 1 : index < 1) return false

  const w = rect.pageWidth
  const h = rect.height
  const m = Math.min(w, h) / 12 // where the fingers take hold, just in from the corner
  const lift = h * 0.16 // how high the corner rises over the middle of the turn
  const direction = forward ? 0 : 1 // page-flip's FlipDirection: FORWARD, BACK
  // In the turning page's own coordinates: x from its outer edge (w) to past the spine (-w).
  const at = (t: number) => {
    const e = easeInOut(t)
    // Taken a little in from the corner, laid down exactly on the bottom edge.
    return render.convertToGlobal({ x: w - m - (2 * w - m) * e, y: h - m * (1 - e) - lift * Math.sin(Math.PI * e) }, direction)
  }

  const start = performance.now()
  const step = (now: number) => {
    let t = Math.min(1, (now - start) / TURN_MS)
    try {
      ctrl.fold(at(t))
    } catch {
      t = 1
    }
    if (t < 1) requestAnimationFrame(step)
    else {
      ctrl.stopMove() // lays it down and moves the book on a page
      done()
    }
  }
  requestAnimationFrame(step)
  return true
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
  const turning = useRef(false) // one turn at a time

  const turn = (forward: boolean) => {
    const pf = flipRef.current?.pageFlip()
    if (!pf) return
    if (calm) return forward ? pf.turnToNextPage() : pf.turnToPrevPage()
    if (turning.current) return
    turning.current = true
    const byHand = turnByHand(pf, forward, () => (turning.current = false))
    if (!byHand) {
      turning.current = false
      if (forward) pf.flipNext('bottom')
      else pf.flipPrev('bottom')
    }
  }

  useImperativeHandle(ref, () => ({
    next: () => turn(true),
    prev: () => turn(false),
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
      maxShadowOpacity={0.65}
      flippingTime={calm ? 1 : TURN_MS}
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
      // Off on purpose: with mouse events off nothing here is a click, and on it silently cancels
      // "previous page" in one-page view (its start point falls outside the page).
      disableFlipByClick={false}
      renderOnlyPageLengthChange
      onFlip={(e: { data: number }) => onFlip(e.data)}
      onInit={(e: { data: { mode: 'portrait' | 'landscape' } }) => onOrientation(e.data.mode)}
      onChangeOrientation={(e: { data: 'portrait' | 'landscape' }) => onOrientation(e.data)}
    >
      {children}
    </HTMLFlipBook>
  )
})
