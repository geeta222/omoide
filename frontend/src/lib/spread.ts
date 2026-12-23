/**
 * The open book's two facing pages, as one surface. Drawing, the laser and stickers can cross
 * the middle of the book: each page still keeps its own part (pages are shared and encrypted
 * one by one), so a line drawn across is saved as two pieces that meet at the fold.
 */
import { useBookUi } from '../store/bookUi'

export interface Spot {
  pageId: string
  /** The page layer's box on screen. */
  box: DOMRect
  /** Across the page, 0..1. */
  x: number
  /** Down the page in page widths (drawing, stickers) or 0..1 of its height (laser). */
  y: number
}

/** The page facing this one, and which side it's on. */
export function facing(pageId: string): { id: string; side: 'left' | 'right' } | null {
  const s = useBookUi.getState().spread
  if (s.length !== 2) return null
  if (s[0] === pageId) return { id: s[1], side: 'right' }
  if (s[1] === pageId) return { id: s[0], side: 'left' }
  return null
}

/** Where a layer (`.ink-layer`, `.laser-layer`, ...) of a page is on screen. */
export function layerBox(pageId: string, selector: string): DOMRect | null {
  const el = document.querySelector(`[data-page-id="${pageId}"] ${selector}`)
  const r = el?.getBoundingClientRect()
  return r && r.width > 0 ? r : null
}

/**
 * Which page a point on screen is over: the page you started on, or the one facing it.
 * Past the outer edges it stays with the nearest page (the line is just cut off there).
 */
export function spotAt(fromPageId: string, clientX: number, clientY: number, selector: string, yByHeight = false): Spot | null {
  const other = facing(fromPageId)
  const ids = other ? [fromPageId, other.id] : [fromPageId]
  let best: { pageId: string; box: DOMRect; d: number } | null = null
  for (const id of ids) {
    const box = layerBox(id, selector)
    if (!box) continue
    const d = clientX < box.left ? box.left - clientX : clientX > box.right ? clientX - box.right : 0
    if (!best || d < best.d || (d === best.d && id === fromPageId)) best = { pageId: id, box, d }
  }
  if (!best) return null
  const { box } = best
  return {
    pageId: best.pageId,
    box,
    x: (clientX - box.left) / box.width,
    y: (clientY - box.top) / (yByHeight ? box.height : box.width),
  }
}

/** The x on screen where two facing page boxes meet (the fold). */
export const foldBetween = (a: DOMRect, b: DOMRect) => (a.left < b.left ? (a.right + b.left) / 2 : (b.right + a.left) / 2)
