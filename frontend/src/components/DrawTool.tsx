import { useEffect, useState, useSyncExternalStore } from 'react'
import { drawingUndo, INK_COLORS, INK_SIZES, undoDrawing, type InkTool } from '../lib/ink'
import { peekPageDoc, subscribe } from '../lib/pageDocs'
import { useBookUi } from '../store/bookUi'
import { usePrefs } from '../store/prefs'

const TOOLS: { id: InkTool; label: string; icon: string }[] = [
  { id: 'pen', label: 'Pen', icon: '✎' },
  { id: 'marker', label: 'Highlighter', icon: '▮' },
  { id: 'eraser', label: 'Eraser', icon: '⌫' },
]

/** The "Draw" switch in the footer. */
export function DrawToggle({ disabled }: { disabled: boolean }) {
  const tool = useBookUi((s) => s.drawTool)
  const setTool = useBookUi((s) => s.setDrawTool)
  const color = usePrefs((s) => s.inkColor)
  // Leaving the book puts the pen down.
  useEffect(() => () => setTool(null), [setTool])
  return (
    <button
      className={`glass flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm transition-colors hover:bg-bg2 ${tool ? 'ring-2 ring-accent' : ''}`}
      aria-label="Draw"
      aria-pressed={!!tool}
      disabled={disabled}
      title={disabled ? 'You can only look at this page' : tool ? 'Back to writing (Esc)' : 'Draw on the page'}
      onClick={() => setTool(tool ? null : 'pen')}
    >
      <span className="ink-dot" style={{ background: color }} aria-hidden />
      <span className="hidden sm:inline">Draw</span>
    </button>
  )
}

/** Undo / redo state of one page's drawing, kept in step. */
function useUndo(pageId: string | null) {
  const [, rerender] = useState(0)
  const doc = useSyncExternalStore(
    // Pages notify while another component renders (opening a page); hear it just after.
    (fn) => (pageId ? subscribe(pageId, () => queueMicrotask(fn)) : () => {}),
    () => (pageId ? peekPageDoc(pageId)?.doc : undefined),
  )
  const um = doc ? drawingUndo(doc) : null
  useEffect(() => {
    if (!um) return
    const bump = () => rerender((n) => n + 1)
    um.on('stack-item-added', bump)
    um.on('stack-item-popped', bump)
    um.on('stack-cleared', bump)
    return () => {
      um.off('stack-item-added', bump)
      um.off('stack-item-popped', bump)
      um.off('stack-cleared', bump)
    }
  }, [um])
  return { um, doc }
}

/** The drawing palette, floating above the footer while a drawing tool is in hand. */
export function DrawPalette({ pageId }: { pageId: string | null }) {
  const tool = useBookUi((s) => s.drawTool)
  const setTool = useBookUi((s) => s.setDrawTool)
  const color = usePrefs((s) => s.inkColor)
  const size = usePrefs((s) => s.inkSize)
  const setInk = usePrefs((s) => s.setInk)
  const { um, doc } = useUndo(pageId)

  // Esc: back to writing. Ctrl+Z / Ctrl+Shift+Z (or Ctrl+Y): undo / redo drawing and
  // stickers, whenever the cursor isn't in the writing (there it undoes writing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return
      if (e.key === 'Escape') {
        if (tool) setTool(null)
      }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) um?.redo()
        else if (doc) undoDrawing(doc)
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        um?.redo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tool, setTool, um])

  if (!tool) return null
  const custom = !INK_COLORS.some((c) => c.id === color)

  return (
    <div
      className="draw-palette glass rise flex flex-wrap items-center justify-center gap-2 rounded-2xl px-3 py-2 shadow-lg"
      role="toolbar"
      aria-label="Drawing tools"
    >
      <div role="radiogroup" aria-label="Drawing tool" className="flex gap-1">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            role="radio"
            aria-checked={tool === t.id}
            aria-label={t.label}
            title={t.label}
            onClick={() => setTool(t.id)}
            className={`grid h-8 w-8 place-items-center rounded-full text-base transition-colors ${
              tool === t.id ? 'bg-accent text-accent-ink' : 'hover:bg-bg2'
            }`}
          >
            <span aria-hidden>{t.icon}</span>
          </button>
        ))}
      </div>
      <span className="h-6 w-px bg-border" aria-hidden />
      <div role="radiogroup" aria-label="Ink colour" className="flex items-center gap-1">
        {INK_COLORS.map((c) => (
          <button
            key={c.id}
            role="radio"
            aria-checked={color === c.id}
            aria-label={c.label}
            title={c.label}
            onClick={() => {
              setInk({ color: c.id })
              if (tool === 'eraser') setTool('pen')
            }}
            className={`h-6 w-6 rounded-full border-2 transition-transform hover:scale-110 ${
              color === c.id ? 'scale-110 border-ink' : 'border-transparent'
            }`}
            style={{ background: c.id }}
          />
        ))}
        <input
          type="color"
          value={color}
          aria-label="Any ink colour"
          title="Any colour"
          onChange={(e) => setInk({ color: e.target.value })}
          className={`h-6 w-7 cursor-pointer rounded-md border-2 bg-transparent ${custom ? 'border-ink' : 'border-border'}`}
        />
      </div>
      <span className="h-6 w-px bg-border" aria-hidden />
      <div role="radiogroup" aria-label="Line size" className="flex items-center gap-1">
        {INK_SIZES.map((s, i) => (
          <button
            key={s.id}
            role="radio"
            aria-checked={size === s.id}
            aria-label={s.label}
            title={s.label}
            onClick={() => setInk({ size: s.id })}
            className={`grid h-8 w-8 place-items-center rounded-full transition-colors ${size === s.id ? 'bg-bg2 ring-1 ring-ink' : 'hover:bg-bg2'}`}
          >
            <span className="rounded-full bg-ink" style={{ width: 4 + i * 4, height: 4 + i * 4 }} aria-hidden />
          </button>
        ))}
      </div>
      <span className="h-6 w-px bg-border" aria-hidden />
      <button className="btn btn-ghost px-2.5 py-1" onClick={() => doc && undoDrawing(doc)} disabled={!um?.canUndo()} aria-label="Undo drawing" title="Undo (Ctrl+Z)">
        ↶
      </button>
      <button className="btn btn-ghost px-2.5 py-1" onClick={() => um?.redo()} disabled={!um?.canRedo()} aria-label="Redo drawing" title="Redo (Ctrl+Shift+Z)">
        ↷
      </button>
      <button className="btn btn-primary px-3 py-1" onClick={() => setTool(null)}>
        Done
      </button>
    </div>
  )
}
