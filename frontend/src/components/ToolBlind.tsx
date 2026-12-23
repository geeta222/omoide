import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'

/** Lets a tool inside the blind roll it up when it's done (e.g. after a save). */
const RollUp = createContext<(() => void) | null>(null)
export const useRollUp = () => useContext(RollUp)

/**
 * The open book's tools, hidden in a blind at the top right, like a window blind with a
 * pull cord. Pull (or tap) the cord and the blind drops down with every tool as an icon;
 * it rolls back up after you pick something, or when you tap the pages.
 *
 * "Picking" is a click on a button that does something. Buttons that open a menu
 * (aria-expanded / aria-haspopup), tabs, and anything inside [data-keep-open] (forms like
 * Share and Diary settings) leave it down.
 */
export function ToolBlind({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [pull, setPull] = useState(0) // how far the cord is pulled down, in px
  const ref = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const drag = useRef<{ y: number; moved: boolean } | null>(null)
  const pulled = useRef(false) // a pull toggled it; ignore the click that follows

  const rollUp = () => {
    setOpen(false)
    // Close any menu left open inside: they all close on a tap outside themselves. Sent from
    // the blind itself, so things that ignore taps on the tools (a selected sticker) don't react.
    panelRef.current?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  }

  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => {
      if (e.isTrusted && !ref.current?.contains(e.target as Node)) setOpen(false)
    }
    // A colour chooser reports its final pick with 'change'.
    const panel = panelRef.current
    const changed = (e: Event) => {
      if ((e.target as HTMLInputElement).type === 'color') setTimeout(rollUp, 150)
    }
    document.addEventListener('pointerdown', away)
    panel?.addEventListener('change', changed)
    return () => {
      document.removeEventListener('pointerdown', away)
      panel?.removeEventListener('change', changed)
    }
  }, [open])

  const onPanelClick = (e: React.MouseEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('button, [role="radio"], [role="option"]')
    if (!el || el.closest('[data-keep-open]')) return
    if (el.hasAttribute('aria-expanded') || el.hasAttribute('aria-haspopup') || el.getAttribute('role') === 'tab') return
    if ((el as HTMLButtonElement).disabled) return
    // Let the tool do its thing first.
    setTimeout(rollUp, 150)
  }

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
      setOpen((o) => !o)
    }
  }

  return (
    <div ref={ref} className={`tool-blind ${open ? 'is-open' : ''}`}>
      <div
        ref={panelRef}
        id="book-tools"
        className="tool-blind-panel"
        role="toolbar"
        aria-label="Tools"
        aria-orientation="vertical"
        inert={!open}
        onClick={onPanelClick}
      >
        <RollUp.Provider value={rollUp}>{children}</RollUp.Provider>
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
        onPointerDown={onCordDown}
        onPointerMove={onCordMove}
        onPointerUp={onCordUp}
        onPointerCancel={onCordUp}
        onClick={() => {
          // A plain tap (or Enter / Space) toggles here; a pull already did.
          if (pulled.current) pulled.current = false
          else setOpen((o) => !o)
        }}
      />
    </div>
  )
}
