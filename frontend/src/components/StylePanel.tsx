import { useEffect, useRef, useState } from 'react'
import type { FontId, Page } from '../lib/api'
import { FONT_FALLBACK, FONTS, getFont, inkHex, INKS, loadFont, PAPERS } from '../lib/fonts'
import { useUpdatePage } from '../lib/hooks'
import { useBookUi } from '../store/bookUi'
import { usePrefs } from '../store/prefs'

/** Font, ink and paper for the active page. Hovering a font previews it live on the page. */
export function StylePanel({ bookId, page }: { bookId: string; page: Page | undefined }) {
  const update = useUpdatePage(bookId)
  const night = usePrefs((s) => s.nightMode)
  const setPreviewFont = useBookUi((s) => s.setPreviewFont)
  const previewFont = useBookUi((s) => s.previewFont)
  const [fontsOpen, setFontsOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!fontsOpen) return
    const close = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) {
        setFontsOpen(false)
        setPreviewFont(null)
      }
    }
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFontsOpen(false)
        setPreviewFont(null)
      }
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [fontsOpen, setPreviewFont])

  if (!page) return null
  const current = getFont(page.font)

  const preview = (id: FontId | null) => {
    if (id) void loadFont(id)
    setPreviewFont(id)
  }
  const pickFont = (id: FontId) => {
    update.mutate({ id: page.id, font: id })
    setPreviewFont(null)
    setFontsOpen(false)
  }

  return (
    <div className="glass relative z-30 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 rounded-2xl px-3 py-2 text-sm">
      <span className="hidden text-xs text-muted sm:inline">Page {page.position}</span>

      {/* font picker */}
      <div className="relative" ref={menuRef}>
        <button
          className="btn btn-ghost min-w-[9.5rem] justify-between"
          aria-haspopup="listbox"
          aria-expanded={fontsOpen}
          onClick={() => {
            FONTS.forEach((f) => void loadFont(f.id)) // load for the preview list only when opened
            setFontsOpen((o) => !o)
          }}
        >
          <span style={{ fontFamily: `${current.family}, ${FONT_FALLBACK}`, fontSize: '1.15em' }}>{current.label}</span>
          <span aria-hidden>▾</span>
        </button>
        {fontsOpen && (
          <div
            role="listbox"
            aria-label="Handwriting font"
            className="absolute top-full left-1/2 z-30 border border-border bg-paper mt-2 w-72 -translate-x-1/2 rounded-2xl p-2 shadow-xl"
            onPointerLeave={() => setPreviewFont(null)}
          >
            {FONTS.map((f) => (
              <button
                key={f.id}
                role="option"
                aria-selected={f.id === page.font}
                className={`block w-full rounded-xl px-3 py-2 text-left transition-colors hover:bg-bg2 ${
                  f.id === page.font ? 'bg-bg2' : ''
                }`}
                onPointerEnter={() => preview(f.id)}
                onFocus={() => preview(f.id)}
                onClick={() => pickFont(f.id)}
              >
                <span className="block text-[0.7rem] font-semibold tracking-wide text-muted uppercase">{f.label}</span>
                <span
                  className="block truncate"
                  style={{
                    fontFamily: `${f.family}, ${FONT_FALLBACK}`,
                    fontSize: `calc(${f.size} * 0.85)`,
                    color: inkHex(page.ink_color, night),
                  }}
                >
                  Dear diary, today was lovely
                </span>
              </button>
            ))}
            <p className="px-3 pt-1 pb-0.5 text-[0.7rem] text-muted">
              {previewFont ? 'Previewing on your page' : 'Hover to preview on your page'}
            </p>
          </div>
        )}
      </div>

      {/* ink */}
      <div role="radiogroup" aria-label="Ink color" className="flex items-center gap-1.5">
        {INKS.map((ink) => (
          <button
            key={ink.id}
            role="radio"
            aria-checked={page.ink_color === ink.id}
            aria-label={`${ink.label} ink`}
            title={`${ink.label} ink`}
            onClick={() => update.mutate({ id: page.id, ink_color: ink.id })}
            className={`h-7 w-7 rounded-full border-2 transition-transform ${
              page.ink_color === ink.id ? 'scale-110 border-accent' : 'border-transparent'
            }`}
            style={{ background: night ? ink.night : ink.day }}
          />
        ))}
      </div>

      {/* paper */}
      <div role="radiogroup" aria-label="Paper style" className="flex items-center gap-1.5">
        {PAPERS.map((p) => (
          <button
            key={p.id}
            role="radio"
            aria-checked={page.paper_style === p.id}
            title={`${p.label} paper`}
            onClick={() => update.mutate({ id: page.id, paper_style: p.id })}
            className={`paper-${p.id} h-8 overflow-hidden rounded-lg border-2 px-2 text-xs ${
              page.paper_style === p.id ? 'border-accent' : 'border-border'
            }`}
          >
            <span className="paper-body block h-full bg-paper px-1 leading-7 text-muted [--line-h:0.45rem]">
              {p.label}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}
