import { useEffect, useRef } from 'react'
import { usePageDoc } from '../lib/hooks'
import { drawTrails, LaserReceiver, LaserSender, type Trail } from '../lib/laser'
import { useBookUi } from '../store/bookUi'
import { usePrefs } from '../store/prefs'

/**
 * A see-through canvas over one page. With the laser pen on, pressing and dragging draws a
 * glowing line that fades away. Friends' laser lines on this page show here too, live.
 */
export function LaserLayer({ pageId }: { pageId: string }) {
  const { awareness } = usePageDoc(pageId)
  const on = useBookUi((s) => s.laserOn)
  const color = usePrefs((s) => s.laserColor)
  const calm = usePrefs((s) => s.calmMode)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sender = useRef<LaserSender | null>(null)
  const drawing = useRef(false)
  const kick = useRef<() => void>(() => {})

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const mine = new LaserSender(awareness, usePrefs.getState().laserColor)
    const friends = new LaserReceiver()
    sender.current = mine
    let frame = 0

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
    kick.current = start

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
      awareness.off('change', onChange)
      ro.disconnect()
      cancelAnimationFrame(frame)
      mine.destroy()
      sender.current = null
      kick.current = () => {}
    }
  }, [awareness])

  useEffect(() => {
    if (sender.current) sender.current.color = color
  }, [color])

  const point = (e: React.PointerEvent<HTMLCanvasElement>, start: boolean) => {
    const box = e.currentTarget.getBoundingClientRect()
    if (!box.width || !box.height) return
    sender.current?.add((e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height, start)
    kick.current()
  }

  const stop = () => {
    if (!drawing.current) return
    drawing.current = false
    sender.current?.end()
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
        point(e, true)
      }}
      onPointerMove={(e) => {
        if (!on || !drawing.current) return
        // Fast moves are grouped by the browser; use every point for a smooth line.
        const events = e.nativeEvent.getCoalescedEvents?.() ?? []
        if (events.length > 1) {
          const box = e.currentTarget.getBoundingClientRect()
          for (const ev of events) {
            sender.current?.add((ev.clientX - box.left) / box.width, (ev.clientY - box.top) / box.height, false)
          }
          kick.current()
        } else point(e, false)
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
    />
  )
}
