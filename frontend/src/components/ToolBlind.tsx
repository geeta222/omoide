import { useRef, useState, type ReactNode } from 'react'

/**
 * The open book's tools, hidden in a blind at the top right, like a window blind with a
 * pull cord. Pull (or tap) the cord and the blind drops down with every tool as an icon.
 * It stays down while you use the tools (picking a colour, a font, a page...) and only goes
 * back up when you tap or pull the cord again.
 */
export function ToolBlind({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [pull, setPull] = useState(0) // how far the cord is pulled down, in px
  const panelRef = useRef<HTMLDivElement>(null)
  const drag = useRef<{ y: number; moved: boolean } | null>(null)
  const pulled = useRef(false) // a pull toggled it; ignore the click that follows

  const toggle = () =>
    setOpen((o) => {
      // Going up: close any menu left open inside (they all close on a tap outside themselves).
      // Sent from the blind itself, so things that ignore taps on the tools (a selected sticker) don't react.
      if (o) panelRef.current?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
      return !o
    })

  const onCordDown = (e: React.PointerEvent) => {
    drag.current = { y: e.clientY, moved: false }
    ;(e.target as HTMLElement).setPointerCapture?.(e.pointerId)
  }
  const onCordMove = (e: React.PointerEvent) => {
    if (!drag.current) return
    const dy = Math.max(0, Math.min(48, e.clientY - drag.current.y))
    if (dy > 4) drag.current.moved = true
    setPull(dy)
  }
  const onCordUp = () => {
    const d = drag.current
    drag.current = null
    setPull(0)
    if (d?.moved) {
      pulled.current = true
      toggle()
    }
  }

  return (
    <div className={`tool-blind ${open ? 'is-open' : ''}`}>
      <div
        ref={panelRef}
        id="book-tools"
        className="tool-blind-panel"
        role="toolbar"
        aria-label="Tools"
        aria-orientation="vertical"
        inert={!open}
      >
        {children}
      </div>
      <div className="tool-cord" style={{ height: `calc(2.4rem + ${pull}px)` }} aria-hidden />
      <button
        className="tool-cord-knob"
        style={{ top: `calc(100% + 2.4rem + ${pull}px)` }}
        aria-label="Tools"
        data-tip={open ? 'Put the tools away' : 'Tools: pull or tap'}
        data-tip-side="left"
        aria-expanded={open}
        aria-controls="book-tools"
        onMouseDown={(e) => e.preventDefault()} // keep the writing's cursor and selection
        onPointerDown={onCordDown}
        onPointerMove={onCordMove}
        onPointerUp={onCordUp}
        onPointerCancel={onCordUp}
        onClick={() => {
          // A plain tap (or Enter / Space) toggles here; a pull already did.
          if (pulled.current) pulled.current = false
          else toggle()
        }}
      />
    </div>
  )
}
