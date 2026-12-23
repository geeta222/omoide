import { AArrowDown, AArrowUp, Bold, Italic, PaintBucket, Underline } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { editorFor, useEditorTick } from '../lib/editors'
import { cleanBackground, cleanColor, colorValue, DEFAULT_SIZE, stepSize, TEXT_COLORS, TEXT_SIZES } from '../lib/textStyle'
import { usePrefs } from '../store/prefs'

/**
 * Bold, italic, underline, bigger/smaller and colour for the letters you pick on the page
 * (or, with nothing picked, for what you type next). Buttons don't take the focus, so the
 * writing keeps its cursor and selection.
 */
export function TextTools({ pageId }: { pageId: string }) {
  useEditorTick((s) => s.tick) // re-render as the cursor moves
  const night = usePrefs((s) => s.nightMode)
  const [colorsOpen, setColorsOpen] = useState(false)
  const boxRef = useRef<HTMLDivElement>(null)
  const editor = editorFor(pageId)

  useEffect(() => {
    if (!colorsOpen) return
    const away = (e: PointerEvent) => !boxRef.current?.contains(e.target as Node) && setColorsOpen(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setColorsOpen(false)
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', esc)
    }
  }, [colorsOpen])

  const ready = !!editor && editor.isEditable
  const attrs = editor?.getAttributes('textStyle') ?? {}
  const size = (attrs.fontSize as string | undefined) ?? DEFAULT_SIZE
  const color = cleanColor(attrs.color)
  const named = TEXT_COLORS.find((c) => c.day && colorValue(c.id) === color)
  const swatch = (c: (typeof TEXT_COLORS)[number]) => (c.day ? (night ? c.night : c.day) : 'var(--page-ink, var(--c-text))')
  const shown = color ? (named ? swatch(named) : color) : 'var(--c-text)'
  const run = (fn: (e: NonNullable<typeof editor>) => void) => editor && fn(editor)

  return (
    <div className="flex flex-wrap items-center gap-0.5" role="group" aria-label="Text style">
      <Tool label="Bold (Ctrl+B)" on={!!editor?.isActive('bold')} disabled={!ready} onClick={() => run((e) => e.chain().focus().toggleBold().run())}>
        <Bold size={17} strokeWidth={2.4} aria-hidden />
      </Tool>
      <Tool label="Italic (Ctrl+I)" on={!!editor?.isActive('italic')} disabled={!ready} onClick={() => run((e) => e.chain().focus().toggleItalic().run())}>
        <Italic size={17} aria-hidden />
      </Tool>
      <Tool label="Underline (Ctrl+U)" on={!!editor?.isActive('underline')} disabled={!ready} onClick={() => run((e) => e.chain().focus().toggleUnderline().run())}>
        <Underline size={17} aria-hidden />
      </Tool>

      <Tool
        label="Smaller letters (Ctrl+Shift+<)"
        disabled={!ready || size === TEXT_SIZES[0]}
        onClick={() => run((e) => e.chain().focus().setTextSize(stepSize(size, -1)).run())}
      >
        <AArrowDown size={18} aria-hidden />
      </Tool>
      <span className="w-9 text-center text-[0.7rem] tabular-nums text-muted" aria-live="polite" title="Letter size">
        {Math.round(parseFloat(size) * 100)}%
      </span>
      <Tool
        label="Bigger letters (Ctrl+Shift+>)"
        disabled={!ready || size === TEXT_SIZES[TEXT_SIZES.length - 1]}
        onClick={() => run((e) => e.chain().focus().setTextSize(stepSize(size, 1)).run())}
      >
        <AArrowUp size={18} aria-hidden />
      </Tool>

      <div className="relative" ref={boxRef}>
        <Tool label="Letter colour" on={colorsOpen} disabled={!ready} onClick={() => setColorsOpen((o) => !o)} expanded={colorsOpen}>
          <span className="flex flex-col items-center leading-none">
            <span className="font-heading text-[0.95rem] font-semibold">A</span>
            <span className="mt-0.5 h-1 w-4 rounded-full" style={{ background: shown }} />
          </span>
        </Tool>
        {colorsOpen && editor && (
          <div
            role="dialog"
            aria-label="Letter colour"
            className="tool-pop rise absolute top-full left-1/2 z-40 mt-2 w-max -translate-x-1/2 rounded-2xl border border-border bg-paper p-3 shadow-xl"
          >
            {/* One choice (the page's own ink) and a chooser for any colour at all. */}
            <div className="flex items-center justify-between gap-3">
            <div role="radiogroup" aria-label="Ink colours" className="flex gap-2">
              {TEXT_COLORS.slice(0, 1).map((c) => {
                const value = c.day ? colorValue(c.id) : null
                const on = value === color || (!value && !color)
                return (
                  <button
                    key={c.id}
                    role="radio"
                    aria-checked={on}
                    aria-label={c.label}
                    title={c.label}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      editor.chain().focus().setTextColor(value).run()
                      setColorsOpen(false)
                    }}
                    className={`grid h-8 w-8 place-items-center rounded-full border-2 transition-transform hover:scale-110 ${on ? 'border-accent' : 'border-transparent'}`}
                  >
                    <span className="h-6 w-6 rounded-full shadow-inner" style={{ background: swatch(c) }} />
                  </button>
                )
              })}
            </div>
            <label className="flex items-center gap-2 text-xs text-muted">
              Any colour
              <input
                type="color"
                aria-label="Pick any colour"
                className={`h-8 w-12 cursor-pointer rounded border-2 bg-transparent ${color ? 'border-accent' : 'border-border'}`}
                value={color && !named ? color : '#2a2a2e'}
                onChange={(e) => editor.chain().focus().setTextColor(e.target.value).run()}
              />
            </label>
            </div>
          </div>
        )}
      </div>
      <BackgroundTool editor={editor} ready={ready} />
    </div>
  )
}

/** A background colour behind the picked words: none, or any colour you choose. */
function BackgroundTool({ editor, ready }: { editor: ReturnType<typeof editorFor>; ready: boolean }) {
  const [open, setOpen] = useState(false)
  const boxRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => !boxRef.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', esc)
    }
  }, [open])
  const bg = cleanBackground(editor?.getAttributes('textStyle').backgroundColor)

  return (
    <div className="relative" ref={boxRef}>
      <Tool label="Text background" on={open} disabled={!ready} onClick={() => setOpen((o) => !o)} expanded={open}>
        <span className="flex flex-col items-center leading-none">
          <PaintBucket size={16} aria-hidden />
          <span
            className="mt-0.5 h-1 w-4 rounded-full border border-border"
            style={{ background: bg ?? 'transparent' }}
          />
        </span>
      </Tool>
      {open && editor && (
        <div
          role="dialog"
          aria-label="Text background"
          className="tool-pop rise absolute top-full left-1/2 z-40 mt-2 w-max -translate-x-1/2 rounded-2xl border border-border bg-paper p-3 shadow-xl"
        >
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              aria-pressed={!bg}
              aria-label="No background"
              title="No background"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                editor.chain().focus().setTextBackground(null).run()
                setOpen(false)
              }}
              className={`grid h-8 w-8 place-items-center rounded-full border-2 transition-transform hover:scale-110 ${!bg ? 'border-accent' : 'border-transparent'}`}
            >
              {/* An empty swatch with a slash: no colour behind the words. */}
              <span className="relative h-6 w-6 overflow-hidden rounded-full border border-border bg-paper">
                <span className="absolute top-1/2 left-[-20%] h-0.5 w-[140%] -rotate-45 bg-accent" />
              </span>
            </button>
            <label className="flex items-center gap-2 text-xs text-muted">
              Any colour
              <input
                type="color"
                aria-label="Pick a background colour"
                className={`h-8 w-12 cursor-pointer rounded border-2 bg-transparent ${bg ? 'border-accent' : 'border-border'}`}
                value={bg ?? '#fff3a3'}
                onChange={(e) => editor.chain().focus().setTextBackground(e.target.value).run()}
              />
            </label>
          </div>
        </div>
      )}
    </div>
  )
}

function Tool({
  label,
  on,
  disabled,
  onClick,
  expanded,
  children,
}: {
  label: string
  on?: boolean
  disabled?: boolean
  onClick: () => void
  expanded?: boolean
  children: ReactNode
}) {
  return (
    <button
      type="button"
      className={`icon-tool ${on ? 'is-on' : ''}`}
      aria-label={label}
      data-tip={label}
      aria-pressed={expanded === undefined ? !!on : undefined}
      aria-expanded={expanded}
      disabled={disabled}
      // Keep the writing's cursor and selection where they are.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  )
}
