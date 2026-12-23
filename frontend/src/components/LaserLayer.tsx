import { useEffect, useRef } from 'react'
import { usePageDoc } from '../lib/hooks'
import { drawTrails, LaserReceiver, LaserSender, type Trail } from '../lib/laser'
import { foldBetween, spotAt } from '../lib/spread'
import { useBookUi } from '../store/bookUi'
import { usePrefs } from '../store/prefs'

/** Each open page's laser, so a line can carry on onto the facing page. */
const lasers = new Map<string, { sender: LaserSender; kick: () => void }>()

/**
 * A see-through canvas over one page. With the laser pen on, pressing and dragging draws a
 * glowing line that fades away. It runs across the middle of the book: past the fold it
 * carries on on the facing page (and friends on that page see it there). Friends' laser
 * lines on this page show here too, live.
 */
export function LaserLayer({ pageId }: { pageId: string }) {
  const { awareness } = usePageDoc(pageId)
  const on = useBookUi((s) => s.laserOn)
  const color = usePrefs((s) => s.laserColor)
  const calm = usePrefs((s) => s.calmMode)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sender = useRef<LaserSender | null>(null)
  const drawing = useRef(false)

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const mine = new LaserSender(awareness, usePrefs.getState().laserColor)
    const friends = new LaserReceiver()
    sender.current = mine
    let frame = 0
    const self = { sender: mine, kick: () => start() }
    lasers.set(pageId, self)

    const fit = () => {
      const dpr = window.devicePixelRatio || 1
      const w = Math.round(canvas.clientWidth * dpr)
      const h = Math.round(canvas.clientHeight * dpr)
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
    }
    const tick = () => {
      frame = 0
      const trails: Trail[] = [...friends.trails.values(), mine.trail]
      const glow = !usePrefs.getState().calmMode
      if (drawTrails(ctx, trails, performance.now(), glow)) frame = requestAnimationFrame(tick)
    }
    const start = () => {
      if (!frame) frame = requestAnimationFrame(tick)
    }

    const onChange = () => {
      if (friends.read(awareness, performance.now())) start()
    }
    awareness.on('change', onChange)
    const ro = new ResizeObserver(() => {
      fit()
      start()
    })
    ro.observe(canvas)
    fit()

    return () => {
      if (lasers.get(pageId) === self) lasers.delete(pageId)
      awareness.off('change', onChange)
      ro.disconnect()
      cancelAnimationFrame(frame)
      mine.destroy()
      sender.current = null
    }
  }, [awareness, pageId])

  useEffect(() => {
    if (sender.current) sender.current.color = color
  }, [color])

  /** The page the line is on right now (it changes when it crosses the fold). */
  const onPage = useRef<{ id: string; box: DOMRect } | null>(null)
  const last = useRef<{ x: number; y: number } | null>(null)

  /** Add a point (screen pixels) to the line, on whichever page it's over. */
  const point = (clientX: number, clientY: number, first: boolean) => {
    const spot = spotAt(pageId, clientX, clientY, '.laser-layer', true)
    const target = spot && lasers.get(spot.pageId)
    if (!spot || !target) return
    const was = onPage.current
    if (!first && was && was.id !== spot.pageId && last.current) {
      // Crossing the fold: finish the line on one page exactly where it starts on the other.
      const fold = foldBetween(was.box, spot.box)
      const p = last.current
      const t = clientX === p.x ? 0 : (fold - p.x) / (clientX - p.x)
      const y = p.y + t * (clientY - p.y)
      const old = lasers.get(was.id)
      old?.sender.add((fold - was.box.left) / was.box.width, (y - was.box.top) / was.box.height, false)
      old?.sender.end()
      old?.kick()
      target.sender.add((fold - spot.box.left) / spot.box.width, (y - spot.box.top) / spot.box.height, true)
    }
    target.sender.add(spot.x, spot.y, first)
    target.kick()
    onPage.current = { id: spot.pageId, box: spot.box }
    last.current = { x: clientX, y: clientY }
  }

  const stop = () => {
    if (!drawing.current) return
    drawing.current = false
    if (onPage.current) lasers.get(onPage.current.id)?.sender.end()
    onPage.current = null
    last.current = null
  }

  return (
    <canvas
      ref={canvasRef}
      className={`laser-layer ${on ? 'is-on' : ''} ${calm ? 'is-calm' : ''}`}
      style={on ? ({ '--laser': color } as React.CSSProperties) : undefined}
      aria-hidden
      data-testid="laser-layer"
      onPointerDown={(e) => {
        if (!on || e.button !== 0) return
        e.preventDefault()
        e.stopPropagation()
        e.currentTarget.setPointerCapture(e.pointerId)
        drawing.current = true
        onPage.current = null
        point(e.clientX, e.clientY, true)
      }}
      onPointerMove={(e) => {
        if (!on || !drawing.current) return
        // Fast moves are grouped by the browser; use every point for a smooth line.
        const events = e.nativeEvent.getCoalescedEvents?.() ?? []
        for (const ev of events.length ? events : [e.nativeEvent]) point(ev.clientX, ev.clientY, false)
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
    />
  )
}
