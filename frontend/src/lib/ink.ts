/**
 * Drawing on a page: pen, highlighter and eraser.
 *
 * Strokes live in the page's Yjs document (map "ink"), next to the text, so they sync live,
 * work offline and are encrypted with the page key like everything else on the page.
 *
 * Coordinates are measured in page widths (0..1 across, 0..~1.3 down), so a drawing keeps its
 * shape when the book is shown bigger or smaller. They're stored as whole numbers in 1/10000
 * of the page width, with pressure 0..100: short JSON, and plenty precise.
 */
import { getStroke } from 'perfect-freehand'
import * as Y from 'yjs'

export type InkTool = 'pen' | 'marker' | 'eraser'

export interface Stroke {
  /** Colour, #rrggbb. */
  c: string
  /** Size, in 1/10000 of the page width. */
  w: number
  /** 1 = highlighter (see-through, flat ends). */
  m?: 1
  /** x, y, pressure, x, y, pressure, ... */
  p: number[]
  /** Who drew it (user id). */
  by: string
}

export const UNIT = 10000
/** Most points kept in one stroke, and most strokes on one page (keeps a page small). */
export const MAX_POINTS = 1500
export const MAX_STROKES = 3000

export const INK_COLORS = [
  { id: '#2b2b2b', label: 'Black' },
  { id: '#2f5fb3', label: 'Blue' },
  { id: '#d94b7b', label: 'Pink' },
  { id: '#e0533d', label: 'Red' },
  { id: '#3d9a5b', label: 'Green' },
  { id: '#8a5bd6', label: 'Purple' },
  { id: '#f2b632', label: 'Yellow' },
] as const

export const INK_SIZES = [
  { id: 'fine', label: 'Fine', pen: 36, marker: 130 },
  { id: 'medium', label: 'Medium', pen: 64, marker: 210 },
  { id: 'bold', label: 'Bold', pen: 110, marker: 330 },
] as const
export type InkSize = (typeof INK_SIZES)[number]['id']

/** Origin of your own drawing changes, so undo only ever takes back what *you* did. */
export const LOCAL_INK = Symbol('local-ink')

export const inkMap = (doc: Y.Doc) => doc.getMap<Stroke>('ink')

const undos = new WeakMap<Y.Doc, Y.UndoManager>()
/**
 * Undo and redo for drawing and stickers on one page. Like the writing, it only takes back
 * your own changes, never a friend's.
 */
export function drawingUndo(doc: Y.Doc): Y.UndoManager {
  let um = undos.get(doc)
  if (!um) {
    um = new Y.UndoManager([inkMap(doc), doc.getMap('stickers')], {
      trackedOrigins: new Set([LOCAL_INK]),
      captureTimeout: 400,
    })
    undos.set(doc, um)
  }
  return um
}

/**
 * Start a new undo step. Yjs groups changes made within 400 ms into one step, so without this
 * a line drawn and rubbed out quickly would be undone together. Each gesture (a line, an
 * eraser swipe, moving a sticker) starts its own step.
 */
export function newUndoStep(doc: Y.Doc) {
  linked = null
  drawingUndo(doc).stopCapturing()
}

/**
 * A line drawn across the middle of the book is saved on both pages: two undo steps on two
 * pages. Right after drawing it, undo takes both halves back together.
 */
let linked: Y.Doc[] | null = null
export function linkUndo(docs: Y.Doc[]) {
  linked = docs.length > 1 ? docs : null
}
export function undoDrawing(doc: Y.Doc) {
  const group = linked?.includes(doc) ? linked : [doc]
  linked = null
  for (const d of group) drawingUndo(d).undo()
}

// ---------- smoothing before saving ----------
/** Distance from p to the segment a-b. */
function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const len = dx * dx + dy * dy
  let t = len ? ((px - ax) * dx + (py - ay) * dy) / len : 0
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/**
 * Ramer–Douglas–Peucker: drop points that lie (almost) on the line between their neighbours.
 * A hand-drawn stroke has a point every few pixels; most of them add nothing you can see.
 * Points are [x, y, pressure]; pressure is carried along but doesn't decide what's kept.
 */
export function simplify(points: number[][], tolerance: number): number[][] {
  if (points.length < 3) return points
  const keep = new Uint8Array(points.length)
  keep[0] = keep[points.length - 1] = 1
  const stack: [number, number][] = [[0, points.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()!
    let far = -1
    let best = tolerance
    for (let i = a + 1; i < b; i++) {
      const d = segDist(points[i][0], points[i][1], points[a][0], points[a][1], points[b][0], points[b][1])
      if (d > best) {
        best = d
        far = i
      }
    }
    if (far > 0) {
      keep[far] = 1
      stack.push([a, far], [far, b])
    }
  }
  return points.filter((_, i) => keep[i])
}

/**
 * Turn raw pointer points (in page widths) into a stroke ready to store. `exact` keeps every
 * point (a perfect shape: thinning would round its corners).
 */
export function makeStroke(points: number[][], color: string, size: number, marker: boolean, by: string, exact = false): Stroke | null {
  if (!points.length) return null
  // Tolerance: a fraction of the line's own width, so thin lines stay detailed.
  const kept = (exact ? points : simplify(points, (size / UNIT) * 0.12)).slice(0, MAX_POINTS)
  const p: number[] = []
  for (const [x, y, pr] of kept) p.push(Math.round(x * UNIT), Math.round(y * UNIT), Math.round((pr ?? 0.5) * 100))
  return { c: color, w: size, ...(marker ? { m: 1 as const } : {}), p, by }
}

/** Points of a stored stroke, back in page widths. */
export function pointsOf(s: Stroke): number[][] {
  const out: number[][] = []
  for (let i = 0; i + 2 < s.p.length; i += 3) out.push([s.p[i] / UNIT, s.p[i + 1] / UNIT, s.p[i + 2] / 100])
  return out
}

/** Is this a stroke we can draw? (It came from someone else's browser: don't trust it.) */
export function isStroke(v: unknown): v is Stroke {
  if (!v || typeof v !== 'object') return false
  const s = v as Stroke
  return (
    typeof s.c === 'string' &&
    /^#[0-9a-f]{6}$/i.test(s.c) &&
    Number.isFinite(s.w) &&
    s.w > 0 &&
    s.w <= 1000 &&
    Array.isArray(s.p) &&
    s.p.length >= 3 &&
    s.p.length <= MAX_POINTS * 3 &&
    s.p.every(Number.isFinite)
  )
}

// ---------- drawing ----------
/** The outline of a stroke as an SVG path, in page-width units scaled by `scale`. */
export function strokePath(points: number[][], size: number, marker: boolean, scale: number, done = true): string {
  const outline = getStroke(
    points.map(([x, y, p]) => [x * scale, y * scale, p]),
    {
      size: (size / UNIT) * scale,
      thinning: marker ? 0 : 0.55,
      smoothing: 0.6,
      streamline: 0.45,
      simulatePressure: !marker && points.every((p) => p[2] === 0.5),
      start: { cap: !marker, taper: 0 },
      end: { cap: !marker, taper: 0 },
      last: done,
    },
  )
  if (outline.length < 2) return ''
  // Quadratic curves through the outline's midpoints: smooth, and few characters.
  let d = `M${outline[0][0].toFixed(1)} ${outline[0][1].toFixed(1)}Q`
  for (let i = 0; i < outline.length; i++) {
    const [x0, y0] = outline[i]
    const [x1, y1] = outline[(i + 1) % outline.length]
    d += `${x0.toFixed(1)} ${y0.toFixed(1)} ${((x0 + x1) / 2).toFixed(1)} ${((y0 + y1) / 2).toFixed(1)} `
  }
  return `${d}Z`
}

/** Does a stroke pass within `radius` (page widths) of (x, y)? Used by the eraser. */
export function strokeHit(s: Stroke, x: number, y: number, radius: number): boolean {
  const pts = pointsOf(s)
  const reach = radius + s.w / UNIT / 2
  if (pts.length === 1) return Math.hypot(pts[0][0] - x, pts[0][1] - y) <= reach
  for (let i = 1; i < pts.length; i++) {
    if (segDist(x, y, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]) <= reach) return true
  }
  return false
}

let counter = 0
/** A short id, unique enough within one page. */
export function newId(): string {
  counter = (counter + 1) % 1296
  return Date.now().toString(36) + counter.toString(36).padStart(2, '0') + Math.random().toString(36).slice(2, 6)
}
