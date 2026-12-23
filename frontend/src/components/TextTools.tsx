import { useEffect, useRef, useState, type ReactNode } from 'react'
import { editorFor, useEditorTick } from '../lib/editors'
import { cleanColor, colorValue, DEFAULT_SIZE, stepSize, TEXT_COLORS, TEXT_SIZES } from '../lib/textStyle'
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
    <div className="flex items-center gap-1" role="toolbar" aria-label="Text style">
      <Tool label="Bold (Ctrl+B)" on={!!editor?.isActive('bold')} disabled={!ready} onClick={() => run((e) => e.chain().focus().toggleBold().run())}>
        <span className="font-bold">B</span>
      </Tool>
      <Tool label="Italic (Ctrl+I)" on={!!editor?.isActive('italic')} disabled={!ready} onClick={() => run((e) => e.chain().focus().toggleItalic().run())}>
        <span className="font-heading italic">I</span>
      </Tool>
      <Tool label="Underline (Ctrl+U)" on={!!editor?.isActive('underline')} disabled={!ready} onClick={() => run((e) => e.chain().focus().toggleUnderline().run())}>
        <span className="underline underline-offset-2">U</span>
      </Tool>

      <span className="mx-1 h-5 w-px bg-border" aria-hidden />

      <Tool
        label="Smaller letters (Ctrl+Shift+<)"
        disabled={!ready || size === TEXT_SIZES[0]}
        onClick={() => run((e) => e.chain().focus().setTextSize(stepSize(size, -1)).run())}
      >
        <span className="text-[0.8em]">A−</span>
      </Tool>
      <span className="w-10 text-center text-xs tabular-nums text-muted" aria-live="polite" title="Letter size">
        {Math.round(parseFloat(size) * 100)}%
      </span>
      <Tool
        label="Bigger letters (Ctrl+Shift+>)"
        disabled={!ready || size === TEXT_SIZES[TEXT_SIZES.length - 1]}
        onClick={() => run((e) => e.chain().focus().setTextSize(stepSize(size, 1)).run())}
      >
        <span className="text-[1.1em]">A+</span>
      </Tool>

      <span className="mx-1 h-5 w-px bg-border" aria-hidden />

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
            className="rise absolute top-full left-1/2 z-40 mt-2 w-56 -translate-x-1/2 rounded-2xl border border-border bg-paper p-3 shadow-xl"
          >
            <div role="radiogroup" aria-label="Ink colours" className="grid grid-cols-5 gap-2">
              {TEXT_COLORS.map((c) => {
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
            <label className="mt-3 flex items-center justify-between gap-2 text-xs text-muted">
              Any colour
              <input
                type="color"
                aria-label="Pick any colour"
                className="h-8 w-12 cursor-pointer rounded border border-border bg-transparent"
                value={color && !named ? color : '#2a2a2e'}
                onChange={(e) => editor.chain().focus().setTextColor(e.target.value).run()}
              />
            </label>
          </div>
        )}
      </div>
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
      className={`text-tool ${on ? 'is-on' : ''}`}
      aria-label={label}
      title={label}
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
