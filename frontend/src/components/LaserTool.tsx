import { useEffect, useRef, useState } from 'react'
import { LASER_COLORS } from '../lib/laser'
import { useBookUi } from '../store/bookUi'
import { usePrefs } from '../store/prefs'

/**
 * The laser pen switch, with a colour choice. While it's on, dragging on a page draws a
 * glowing line that fades away, and friends on the page see it too. Nothing is saved.
 */
export function LaserTool() {
  const on = useBookUi((s) => s.laserOn)
  const setOn = useBookUi((s) => s.setLaserOn)
  const color = usePrefs((s) => s.laserColor)
  const setColor = usePrefs((s) => s.setLaserColor)
  const [picking, setPicking] = useState(false)
  const boxRef = useRef<HTMLDivElement>(null)

  // Esc puts the pen away (or just closes the colours, if they're open).
  useEffect(() => {
    if (!on && !picking) return
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (picking) setPicking(false)
      else setOn(false)
    }
    const outside = (e: PointerEvent) => {
      if (picking && !boxRef.current?.contains(e.target as Node)) setPicking(false)
    }
    document.addEventListener('keydown', esc)
    document.addEventListener('pointerdown', outside)
    return () => {
      document.removeEventListener('keydown', esc)
      document.removeEventListener('pointerdown', outside)
    }
  }, [on, picking, setOn])

  // Leaving the book puts the pen away.
  useEffect(() => () => setOn(false), [setOn])

  const custom = !LASER_COLORS.some((c) => c.id === color)

  return (
    <div ref={boxRef} className="relative flex items-center">
      <div className={`glass flex items-center rounded-full p-0.5 ${on ? 'ring-2 ring-accent' : ''}`}>
        <button
          className="flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-sm transition-colors hover:bg-bg2"
          aria-label="Laser pen"
          aria-pressed={on}
          onClick={() => setOn(!on)}
          title={on ? 'Put the laser pen away (Esc)' : 'Laser pen: draw a line that fades away'}
        >
          <span className="laser-dot" style={{ '--laser': color } as React.CSSProperties} aria-hidden />
          <span className="hidden sm:inline" aria-hidden>
            Laser
          </span>
        </button>
        <button
          className="rounded-full px-1.5 py-1.5 text-xs text-muted transition-colors hover:bg-bg2"
          aria-label="Laser colour"
          aria-haspopup="true"
          aria-expanded={picking}
          onClick={() => setPicking((p) => !p)}
        >
          ▾
        </button>
      </div>

      {picking && (
        <div className="rise absolute bottom-full left-0 z-40 mb-2 w-56 rounded-2xl border border-border bg-paper p-3 shadow-xl">
          <p className="mb-2 text-xs font-semibold text-muted">Laser colour</p>
          <div role="radiogroup" aria-label="Laser colour" className="grid grid-cols-6 gap-1.5">
            {LASER_COLORS.map((c) => (
              <button
                key={c.id}
                role="radio"
                aria-checked={color === c.id}
                aria-label={c.label}
                title={c.label}
                onClick={() => {
                  setColor(c.id)
                  setOn(true)
                  setPicking(false)
                }}
                className={`h-7 w-7 rounded-full border-2 transition-transform hover:scale-110 ${
                  color === c.id ? 'scale-110 border-ink' : 'border-transparent'
                }`}
                style={{ background: c.id, boxShadow: `0 0 8px ${c.id}` }}
              />
            ))}
          </div>
          <label className="mt-3 flex items-center justify-between gap-2 text-sm">
            <span>Any colour</span>
            <input
              type="color"
              value={color}
              aria-label="Pick any laser colour"
              onChange={(e) => {
                setColor(e.target.value)
                setOn(true)
              }}
              className={`h-7 w-10 cursor-pointer rounded-md border-2 bg-transparent ${custom ? 'border-ink' : 'border-border'}`}
            />
          </label>
        </div>
      )}
    </div>
  )
}
