import { Type } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { FontId, Page } from '../lib/api'
import { FONT_FALLBACK, FONTS, getFont, inkHex, loadFont } from '../lib/fonts'
import { useUpdatePage } from '../lib/hooks'
import { useBookUi } from '../store/bookUi'
import { usePrefs } from '../store/prefs'
import { PaperPicker } from './PaperPicker'
import { TextTools } from './TextTools'

/** Font, letter style and paper for the active page. Hovering a font previews it live on the page. */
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
    <>
    <div className="tool-blind-row">
      {/* font picker */}
      <div className="relative" ref={menuRef}>
        <button
          className="icon-tool"
          aria-label={`Font: ${current.label}`}
          data-tip={`Font: ${current.label}`}
          aria-haspopup="listbox"
          aria-expanded={fontsOpen}
          onClick={() => {
            FONTS.forEach((f) => void loadFont(f.id)) // load for the preview list only when opened
            setFontsOpen((o) => !o)
          }}
        >
          <Type size={18} aria-hidden />
        </button>
        {fontsOpen && (
          <div
            role="listbox"
            aria-label="Handwriting font"
            className="tool-pop absolute top-full left-1/2 z-30 border border-border bg-paper mt-2 w-72 -translate-x-1/2 rounded-2xl p-2 shadow-xl"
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

      {/* paper */}
      <PaperPicker bookId={bookId} page={page} />
      <span className="tool-blind-label ml-auto" data-label={`Page ${page.position}`} />
    </div>
    {/* bold, italic, underline, size and colour for the letters you pick */}
    <div className="tool-blind-row">
      <TextTools pageId={page.id} />
    </div>
    </>
  )
}
