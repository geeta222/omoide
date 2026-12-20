/**
 * Laser pen: a glowing trail that fades away about a second after you draw it.
 *
 * Nothing is saved. The trail travels to friends on the same page through Yjs awareness
 * (the same encrypted, never-stored channel as cursors), as the field `laser`:
 *
 *   { c: "#ff2d55", n: 41, p: [[x, y, start], ...] }
 *
 * `p` is the last few points (x and y from 0 to 1 across the page, `start` 1 where a new
 * stroke begins) and `n` is the number of the last one. Points are re-sent a few times
 * while they're recent, and the receiver skips numbers it has already seen, so a dropped
 * message only loses a little of the line.
 */
import type { Awareness } from 'y-protocols/awareness'

export const LASER_COLORS = [
  { id: '#ff2d55', label: 'Red' },
  { id: '#ff9500', label: 'Orange' },
  { id: '#ffd60a', label: 'Yellow' },
  { id: '#30d158', label: 'Green' },
  { id: '#40c8e0', label: 'Blue' },
  { id: '#bf5af2', label: 'Purple' },
] as const

export const DEFAULT_LASER_COLOR = LASER_COLORS[0].id

/** How long a point stays visible, in ms. */
export const FADE_MS = 1100
/** How often your trail is sent to friends, at most. */
const SEND_EVERY_MS = 40
/** How many recent points each message repeats. */
const SEND_WINDOW = 24

export interface LaserPoint {
  x: number
  y: number
  t: number
  start: boolean
}

export interface Trail {
  color: string
  points: LaserPoint[]
}

export interface LaserState {
  c: string
  n: number
  p: [number, number, 0 | 1][]
}

const HEX = /^#[0-9a-f]{6}$/i

export function isLaserColor(c: unknown): c is string {
  return typeof c === 'string' && HEX.test(c)
}

const round = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000

/** Drop points that have fully faded. */
export function prune(trail: Trail, now: number) {
  let i = 0
  while (i < trail.points.length && now - trail.points[i].t > FADE_MS) i++
  if (i) trail.points.splice(0, i)
}

/** Your own trail on one page, and sending it to friends. */
export class LaserSender {
  readonly trail: Trail
  private sent: { x: number; y: number; start: boolean }[] = []
  private n = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  private clearTimer: ReturnType<typeof setTimeout> | undefined
  private readonly awareness: Awareness

  constructor(awareness: Awareness, color: string) {
    this.awareness = awareness
    this.trail = { color, points: [] }
  }

  set color(c: string) {
    this.trail.color = c
  }

  add(x: number, y: number, start: boolean) {
    const point = { x: round(x), y: round(y), start }
    this.trail.points.push({ ...point, t: performance.now() })
    this.sent.push(point)
    if (this.sent.length > SEND_WINDOW) this.sent.splice(0, this.sent.length - SEND_WINDOW)
    this.n++
    clearTimeout(this.clearTimer)
    this.timer ??= setTimeout(() => this.flush(), SEND_EVERY_MS)
  }

  /** The pen was lifted: once the trail has faded, stop telling friends about it. */
  end() {
    clearTimeout(this.clearTimer)
    this.clearTimer = setTimeout(() => {
      this.sent = []
      if (this.awareness.getLocalState()?.laser) this.awareness.setLocalStateField('laser', null)
    }, FADE_MS)
  }

  private flush() {
    this.timer = undefined
    if (!this.sent.length) return
    const state: LaserState = {
      c: this.trail.color,
      n: this.n,
      p: this.sent.map((p) => [p.x, p.y, p.start ? 1 : 0]),
    }
    this.awareness.setLocalStateField('laser', state)
  }

  destroy() {
    clearTimeout(this.timer)
    clearTimeout(this.clearTimer)
    if (this.awareness.getLocalState()?.laser) this.awareness.setLocalStateField('laser', null)
  }
}

/** Friends' trails on one page, rebuilt from their awareness messages. */
export class LaserReceiver {
  readonly trails = new Map<number, Trail>()
  private seen = new Map<number, number>()

  /** Read new points from everyone's awareness state. Returns true if anything was added. */
  read(awareness: Awareness, now: number): boolean {
    let added = false
    const present = new Set<number>()
    awareness.getStates().forEach((state, client) => {
      if (client === awareness.clientID) return
      present.add(client)
      const laser = parse(state.laser)
      if (!laser) return
      const last = this.seen.get(client) ?? -1
      const first = laser.n - laser.p.length + 1
      let trail = this.trails.get(client)
      if (!trail) {
        trail = { color: laser.c, points: [] }
        this.trails.set(client, trail)
      }
      trail.color = laser.c
      let gap = last === -1 || first > last + 1
      laser.p.forEach(([x, y, start], i) => {
        if (first + i <= last) return
        // After missed points, start a new line instead of joining across the gap.
        trail.points.push({ x, y, t: now, start: start === 1 || gap })
        gap = false
        added = true
      })
      this.seen.set(client, Math.max(last, laser.n))
    })
    for (const client of this.trails.keys()) {
      if (!present.has(client)) {
        this.trails.delete(client)
        this.seen.delete(client)
      }
    }
    return added
  }
}

/** A friend's message, checked: it came from another browser, so trust nothing in it. */
function parse(raw: unknown): LaserState | null {
  if (!raw || typeof raw !== 'object') return null
  const { c, n, p } = raw as Partial<LaserState>
  if (!isLaserColor(c) || typeof n !== 'number' || !Number.isInteger(n) || !Array.isArray(p)) return null
  if (p.length === 0 || p.length > SEND_WINDOW * 2) return null
  const points: LaserState['p'] = []
  for (const pt of p) {
    if (!Array.isArray(pt)) return null
    const [x, y, s] = pt
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return null
    points.push([Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y)), s === 1 ? 1 : 0])
  }
  return { c, n, p: points }
}

/** Draw trails onto a canvas. Returns true while something is still visible. */
export function drawTrails(ctx: CanvasRenderingContext2D, trails: Iterable<Trail>, now: number, glow: boolean): boolean {
  const { width, height } = ctx.canvas
  ctx.clearRect(0, 0, width, height)
  const base = Math.max(2, Math.min(width, height) * 0.0075)
  let visible = false
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const trail of trails) {
    prune(trail, now)
    const pts = trail.points
    if (!pts.length) continue
    visible = true
    for (const pass of glow ? (['glow', 'core'] as const) : (['core'] as const)) {
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i]
        const b = pts[i + 1]
        const life = 1 - (now - a.t) / FADE_MS
        if (life <= 0) continue
        ctx.globalAlpha = Math.min(1, life * 1.4)
        if (pass === 'glow') {
          ctx.strokeStyle = trail.color
          ctx.shadowColor = trail.color
          ctx.shadowBlur = base * 4
          ctx.lineWidth = base * (0.6 + life * 1.2)
        } else {
          ctx.strokeStyle = glow ? mixWhite(trail.color) : trail.color
          ctx.shadowBlur = 0
          ctx.lineWidth = base * (glow ? 0.35 + life * 0.5 : 0.6 + life)
        }
        ctx.beginPath()
        ctx.moveTo(a.x * width, a.y * height)
        if (b && !b.start) ctx.lineTo(b.x * width, b.y * height)
        else ctx.lineTo(a.x * width + 0.01, a.y * height) // a single dot
        ctx.stroke()
      }
    }
  }
  ctx.globalAlpha = 1
  ctx.shadowBlur = 0
  return visible
}

/** A bright, near-white version of a colour for the laser's hot centre. */
function mixWhite(hex: string): string {
  const v = parseInt(hex.slice(1), 16)
  const mix = (c: number) => Math.round(c + (255 - c) * 0.7)
  const r = mix((v >> 16) & 255)
  const g = mix((v >> 8) & 255)
  const b = mix(v & 255)
  return `rgb(${r} ${g} ${b})`
}
