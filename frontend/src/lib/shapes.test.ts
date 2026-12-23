import { describe, expect, it } from 'vitest'
import { MIN_SHAPE, perfectShape } from './shapes'

// A wobbly hand, the same every run.
let seed = 7
const wobble = (amount: number) => {
  seed = (seed * 16807) % 2147483647
  return ((seed / 2147483647) * 2 - 1) * amount
}

/** Pen points along straight lines through `corners`, about every 0.003 page widths, with a shaky hand. */
function drawLines(corners: number[][], shake: number): number[][] {
  const out: number[][] = []
  for (let i = 1; i < corners.length; i++) {
    const [a, b] = [corners[i - 1], corners[i]]
    const n = Math.max(2, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.003))
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n + wobble(shake), a[1] + ((b[1] - a[1]) * k) / n + wobble(shake), 0.5])
  }
  return out
}

function drawOval(cx: number, cy: number, rx: number, ry: number, shake: number, turns = 1.05): number[][] {
  const out: number[][] = []
  const n = 200
  for (let k = 0; k <= n * turns; k++) {
    const t = 0.7 + (2 * Math.PI * k) / n
    out.push([cx + rx * Math.cos(t) + wobble(shake), cy + ry * Math.sin(t) + wobble(shake), 0.5])
  }
  return out
}

const box = (pts: number[][]) => {
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }
}

describe('perfect shapes', () => {
  it('straightens a shaky line, and levels one that is nearly flat', () => {
    const line = drawLines([[0.1, 0.3], [0.6, 0.31]], 0.004)
    const out = perfectShape(line)!
    expect(out).not.toBeNull()
    for (const p of out) expect(p[1]).toBeCloseTo(out[0][1], 6) // exactly flat
  })

  it('makes a wobbly rectangle (started mid-side) a perfect, level rectangle', () => {
    const rect = drawLines([[0.3, 0.2], [0.6, 0.2], [0.6, 0.4], [0.2, 0.4], [0.2, 0.2], [0.32, 0.2]], 0.005)
    const out = perfectShape(rect)!
    expect(out).not.toBeNull()
    const b = box(out)
    // Every point is on one of the four sides.
    for (const [x, y] of out) {
      const onSide = Math.min(Math.abs(x - b.x0), Math.abs(x - b.x1), Math.abs(y - b.y0), Math.abs(y - b.y1))
      expect(onSide).toBeLessThan(1e-6)
    }
    expect(b.x1 - b.x0).toBeCloseTo(0.4, 1)
    expect(b.y1 - b.y0).toBeCloseTo(0.2, 1)
    expect(new Set(out.map((p) => p[2])).size).toBe(1) // one even line width
  })

  it('makes a nearly square rectangle a square', () => {
    const sq = drawLines([[0.2, 0.2], [0.5, 0.2], [0.5, 0.49], [0.2, 0.49], [0.2, 0.2]], 0.004)
    const b = box(perfectShape(sq)!)
    expect(b.x1 - b.x0).toBeCloseTo(b.y1 - b.y0, 6)
  })

  it('gives a triangle straight sides through its three corners', () => {
    const tri = drawLines([[0.3, 0.2], [0.5, 0.5], [0.1, 0.5], [0.3, 0.2]], 0.004)
    const out = perfectShape(tri)!
    expect(out).not.toBeNull()
    const b = box(out)
    expect(b.y1 - b.y0).toBeCloseTo(0.3, 1)
  })

  it('makes a wobbly circle a perfect circle, and an oval a perfect oval', () => {
    const circle = perfectShape(drawOval(0.4, 0.4, 0.15, 0.155, 0.006))!
    expect(circle).not.toBeNull()
    const r = circle.map((p) => Math.hypot(p[0] - 0.4, p[1] - 0.4))
    expect(Math.max(...r) - Math.min(...r)).toBeLessThan(0.02)
    const oval = box(perfectShape(drawOval(0.4, 0.4, 0.25, 0.12, 0.005))!)
    expect((oval.x1 - oval.x0) / (oval.y1 - oval.y0)).toBeGreaterThan(1.8)
  })

  it('leaves writing, curves and doodles alone', () => {
    // A small "o": handwriting, not a shape.
    expect(perfectShape(drawOval(0.3, 0.3, MIN_SHAPE / 4, MIN_SHAPE / 4, 0.0005))).toBeNull()
    // An open arc (a smile).
    expect(perfectShape(drawOval(0.4, 0.4, 0.2, 0.1, 0.003, 0.45))).toBeNull()
    // A zig-zag scribble.
    expect(perfectShape(drawLines([[0.1, 0.1], [0.2, 0.3], [0.3, 0.1], [0.4, 0.3], [0.5, 0.1], [0.6, 0.3]], 0.003))).toBeNull()
    // Back and forth along one line (crossing something out).
    expect(perfectShape(drawLines([[0.1, 0.3], [0.5, 0.3], [0.2, 0.3], [0.6, 0.3]], 0.002))).toBeNull()
    // Too few points.
    expect(perfectShape([[0, 0, 0.5], [0.5, 0.5, 0.5]])).toBeNull()
  })
})
