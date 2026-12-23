/**
 * Perfect shapes: a hand-drawn line, rectangle, triangle, circle or oval becomes a clean one
 * when the pen lifts. Anything else (writing, doodles, curves) is left exactly as drawn.
 *
 * Works on raw pen points [x, y, pressure] in page widths, and returns the clean shape as
 * evenly spaced points with an even pressure (so the line has one steady width), or null.
 * Small strokes never snap, so handwriting like "o" or "l" stays handwriting.
 */

type Pt = number[] // [x, y, pressure]

/** Shapes smaller than this (page widths, across their box) are left alone: that's writing. */
export const MIN_SHAPE = 0.06
/** Space between points of a clean shape, in page widths. */
const STEP = 0.004
/** The steady pressure of a clean shape: one even line width. */
const PRESSURE = 0.6

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1])

function segDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const len2 = dx * dx + dy * dy
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))
}

function pathLength(pts: Pt[]): number {
  let n = 0
  for (let i = 1; i < pts.length; i++) n += dist(pts[i - 1], pts[i])
  return n
}

/** Ramer–Douglas–Peucker on an open path: the few points that carry its shape (its corners). */
function corners(pts: Pt[], tolerance: number): Pt[] {
  if (pts.length < 3) return pts
  const keep = new Uint8Array(pts.length)
  keep[0] = keep[pts.length - 1] = 1
  const stack: [number, number][] = [[0, pts.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()!
    let far = -1
    let best = tolerance
    for (let i = a + 1; i < b; i++) {
      const d = segDist(pts[i], pts[a], pts[b])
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
  return pts.filter((_, i) => keep[i])
}

/** Points every STEP along straight lines through `vertices` (closed if the last equals the first). */
function alongLines(vertices: Pt[]): Pt[] {
  const out: Pt[] = []
  for (let i = 1; i < vertices.length; i++) {
    const [a, b] = [vertices[i - 1], vertices[i]]
    const n = Math.max(1, Math.round(dist(a, b) / STEP))
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, PRESSURE])
  }
  const last = vertices[vertices.length - 1]
  out.push([last[0], last[1], PRESSURE])
  return out
}

/** The angle (radians, 0..π) at `b` between `a` and `c`. */
function angleAt(a: Pt, b: Pt, c: Pt): number {
  const v1 = [a[0] - b[0], a[1] - b[1]]
  const v2 = [c[0] - b[0], c[1] - b[1]]
  const cos = (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(v1[0], v1[1]) * Math.hypot(v2[0], v2[1]) || 1)
  return Math.acos(Math.max(-1, Math.min(1, cos)))
}

const DEG = Math.PI / 180

/** A straight line: nearly flat or upright lines are made exactly flat or upright. */
function straightLine(pts: Pt[], length: number): Pt[] | null {
  const a = pts[0]
  const b = pts[pts.length - 1]
  const chord = dist(a, b)
  if (chord < MIN_SHAPE) return null
  // Every point close to the straight line between the ends...
  if (pts.some((p) => segDist(p, a, b) > chord * 0.05)) return null
  // ...and the pen kept going forward along it (a back-and-forth scribble isn't a line).
  const [ux, uy] = [(b[0] - a[0]) / chord, (b[1] - a[1]) / chord]
  let back = 0
  let furthest = 0
  for (const p of pts) {
    const along = (p[0] - a[0]) * ux + (p[1] - a[1]) * uy
    if (along < furthest) back = Math.max(back, furthest - along)
    furthest = Math.max(furthest, along)
  }
  if (back > chord * 0.08 || length > chord * 3) return null
  const end = [b[0], b[1], PRESSURE]
  const angle = Math.abs(Math.atan2(b[1] - a[1], b[0] - a[0]))
  if (angle < 6 * DEG || angle > 174 * DEG) end[1] = a[1] // flat
  else if (Math.abs(angle - 90 * DEG) < 6 * DEG) end[0] = a[0] // upright
  return alongLines([[a[0], a[1], PRESSURE], end])
}

/** A closed shape with straight sides: a rectangle (or square), a triangle, or another polygon. */
function polygon(pts: Pt[], size: number): Pt[] | null {
  let v = corners(pts, size * 0.06)
  // The ends meet where the drawing started: count that spot once.
  if (v.length > 2 && dist(v[0], v[v.length - 1]) < size * 0.15) v = v.slice(0, -1)
  // Drop "corners" that are really a straight edge (where the pen started mid-side).
  for (let changed = true; changed && v.length > 3; ) {
    changed = false
    for (let i = 0; i < v.length; i++) {
      const a = v[(i - 1 + v.length) % v.length]
      const c = v[(i + 1) % v.length]
      if (angleAt(a, v[i], c) > 155 * DEG || dist(a, v[i]) < size * 0.08) {
        v = v.filter((_, k) => k !== i)
        changed = true
        break
      }
    }
  }
  if (v.length < 3 || v.length > 5) return null
  // Every drawn point must lie close to the straight sides, or it's not this polygon.
  const ring = [...v, v[0]]
  for (const p of pts) {
    let best = Infinity
    for (let i = 1; i < ring.length; i++) best = Math.min(best, segDist(p, ring[i - 1], ring[i]))
    if (best > size * 0.07) return null
  }
  if (v.length === 4) {
    const rect = rectangle(v)
    if (rect) return rect
  }
  return alongLines(ring.map((p) => [p[0], p[1], PRESSURE]))
}

/** Four corners that are all about square: a perfect rectangle, level if it was nearly level. */
function rectangle(v: Pt[]): Pt[] | null {
  for (let i = 0; i < 4; i++) {
    const a = angleAt(v[(i + 3) % 4], v[i], v[(i + 1) % 4])
    if (Math.abs(a - 90 * DEG) > 20 * DEG) return null
  }
  // Its turn: from the longest side, made level when it's within 10° of level.
  let longest = 0
  let theta = 0
  for (let i = 0; i < 4; i++) {
    const [a, b] = [v[i], v[(i + 1) % 4]]
    const len = dist(a, b)
    if (len > longest) {
      longest = len
      theta = Math.atan2(b[1] - a[1], b[0] - a[0])
    }
  }
  theta = ((theta % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2) // 0..90°
  if (theta > Math.PI / 4) theta -= Math.PI / 2 // -45..45°
  if (Math.abs(theta) < 10 * DEG) theta = 0
  const [cos, sin] = [Math.cos(theta), Math.sin(theta)]
  // Each corner along and across that turn; each side sits at the average of its two corners.
  const u = v.map((p) => p[0] * cos + p[1] * sin).sort((a, b) => a - b)
  const w = v.map((p) => -p[0] * sin + p[1] * cos).sort((a, b) => a - b)
  let [u0, u1] = [(u[0] + u[1]) / 2, (u[2] + u[3]) / 2]
  let [w0, w1] = [(w[0] + w[1]) / 2, (w[2] + w[3]) / 2]
  // Nearly square: make it square.
  const [du, dw] = [u1 - u0, w1 - w0]
  if (Math.abs(du - dw) / Math.max(du, dw) < 0.08) {
    const s = (du + dw) / 2
    const [cu, cw] = [(u0 + u1) / 2, (w0 + w1) / 2]
    ;[u0, u1, w0, w1] = [cu - s / 2, cu + s / 2, cw - s / 2, cw + s / 2]
  }
  const back = (uu: number, ww: number): Pt => [uu * cos - ww * sin, uu * sin + ww * cos, PRESSURE]
  const c = [back(u0, w0), back(u1, w0), back(u1, w1), back(u0, w1)]
  return alongLines([...c, c[0]])
}

/** A circle or an oval (upright or level), if the points lie close to one. */
function ellipse(pts: Pt[], box: { x0: number; y0: number; x1: number; y1: number }): Pt[] | null {
  const cx = (box.x0 + box.x1) / 2
  const cy = (box.y0 + box.y1) / 2
  let rx = (box.x1 - box.x0) / 2
  let ry = (box.y1 - box.y0) / 2
  if (Math.min(rx, ry) / Math.max(rx, ry) < 0.2) return null // too flat: a line, not an oval
  let err = 0
  for (const p of pts) err += Math.abs(Math.hypot((p[0] - cx) / rx, (p[1] - cy) / ry) - 1)
  if (err / pts.length > 0.1) return null
  // The pen should go (nearly) all the way round.
  const turned = new Set(pts.map((p) => Math.floor(((Math.atan2(p[1] - cy, p[0] - cx) + Math.PI) / (2 * Math.PI)) * 12) % 12))
  if (turned.size < 11) return null
  if (Math.abs(rx - ry) / Math.max(rx, ry) < 0.1) rx = ry = (rx + ry) / 2 // nearly round: a circle
  const around = Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry))) // Ramanujan
  const n = Math.max(32, Math.min(360, Math.round(around / STEP)))
  // Start where the pen started, and go the same way round (the sign of the drawn area).
  const start = Math.atan2(pts[0][1] - cy, pts[0][0] - cx)
  let area = 0
  for (let i = 1; i < pts.length; i++) area += pts[i - 1][0] * pts[i][1] - pts[i][0] * pts[i - 1][1]
  const sign = area < 0 ? -1 : 1
  const out: Pt[] = []
  for (let k = 0; k <= n + 2; k++) {
    const t = start + (sign * 2 * Math.PI * k) / n
    out.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t), PRESSURE])
  }
  return out
}

/** The clean shape for a hand-drawn stroke, or null to keep it as drawn. */
export function perfectShape(points: Pt[]): Pt[] | null {
  if (points.length < 8) return null
  const length = pathLength(points)
  let box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
  for (const [x, y] of points) box = { x0: Math.min(box.x0, x), y0: Math.min(box.y0, y), x1: Math.max(box.x1, x), y1: Math.max(box.y1, y) }
  const size = Math.hypot(box.x1 - box.x0, box.y1 - box.y0)
  if (size < MIN_SHAPE) return null

  const closed = dist(points[0], points[points.length - 1]) < Math.max(size * 0.2, length * 0.08)
  if (!closed) return straightLine(points, length)
  // Round first: a wobbly circle can also pass for a many-sided polygon.
  return ellipse(points, box) ?? polygon(points, size)
}
