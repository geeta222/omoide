import { Type } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { FontId, Page } from '../lib/api'
import { FONTS, fontStack, getFont, inkHex, loadFont, type FontDef } from '../lib/fonts'
import { editorFor, useEditorTick } from '../lib/editors'
import { cleanFont } from '../lib/textStyle'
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
  // The font menu changes the picked words (or, with nothing picked, what you type next).
  // The whole page only changes when you ask for it.
  const [target, setTarget] = useState<'words' | 'page'>('words')
  const menuRef = useRef<HTMLDivElement>(null)
  useEditorTick((s) => s.tick) // re-render as the selection changes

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
  const editor = editorFor(page.id)
  const writable = !!editor && editor.isEditable
  const picked = writable && !editor.state.selection.empty
  const forWords = writable && target === 'words'
  const wordsFont = forWords ? (cleanFont(editor.getAttributes('textStyle').fontFamily)?.id ?? null) : null

  const preview = (id: FontId | null) => {
    if (id) void loadFont(id)
    setPreviewFont(id)
  }
  const pickFont = (id: FontId) => {
    update.mutate({ id: page.id, font: id })
    setPreviewFont(null)
    setFontsOpen(false)
  }
  const pickWordsFont = (id: FontId | null) => {
    editor?.chain().focus().setLetterFont(id).run()
    setFontsOpen(false)
  }
  const option = (f: FontDef) => {
    const on = forWords ? wordsFont === f.id : f.id === page.font
    return (
      <button
        key={f.id}
        role="option"
        aria-selected={on}
        onMouseDown={(e) => e.preventDefault()} // keep the writing's cursor and selection
        className={`block w-full rounded-xl px-3 py-2 text-left transition-colors hover:bg-bg2 ${on ? 'bg-bg2' : ''}`}
        onPointerEnter={() => !forWords && preview(f.id)}
        onFocus={() => !forWords && preview(f.id)}
        onClick={() => (forWords ? pickWordsFont(f.id) : pickFont(f.id))}
      >
        <span className="block text-[0.7rem] font-semibold tracking-wide text-muted uppercase">{f.label}</span>
        <span
          className="block truncate"
          style={{ fontFamily: fontStack(f), fontSize: `calc(${f.size} * 0.85)`, color: inkHex(page.ink_color, night) }}
        >
          {f.kind === 'formal' ? 'Dear Sir or Madam,' : 'Dear diary, today was lovely'}
        </span>
      </button>
    )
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
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            FONTS.forEach((f) => void loadFont(f.id)) // load for the preview list only when opened
            setTarget('words')
            setFontsOpen((o) => !o)
          }}
        >
          <Type size={18} aria-hidden />
        </button>
        {fontsOpen && (
          <div
            role="listbox"
            aria-label="Font"
            className="tool-pop absolute top-full left-1/2 z-30 mt-2 max-h-[calc(100dvh-1.5rem)] w-72 -translate-x-1/2 overflow-y-auto rounded-2xl border border-border bg-paper p-2 shadow-xl"
            onPointerLeave={() => setPreviewFont(null)}
          >
            {writable && (
              // Choosing what to change keeps the menu (and the tools) open.
              <div role="radiogroup" aria-label="Change the font of" className="mb-1 grid grid-cols-2 rounded-full bg-bg2 p-1 text-xs" data-keep-open>
                {(['words', 'page'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={target === t}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setTarget(t)}
                    className={`rounded-full py-1.5 font-semibold ${target === t ? 'bg-paper shadow' : 'text-muted'}`}
                  >
                    {t === 'page' ? 'Whole page' : picked ? 'Selected words' : 'What I type next'}
                  </button>
                ))}
              </div>
            )}
            {forWords && (
              <button
                role="option"
                aria-selected={!wordsFont}
                onMouseDown={(e) => e.preventDefault()}
                className={`block w-full rounded-xl px-3 py-2 text-left text-sm transition-colors hover:bg-bg2 ${!wordsFont ? 'bg-bg2' : ''}`}
                onClick={() => pickWordsFont(null)}
              >
                Same as the page ({current.label})
              </button>
            )}
            <p className="px-3 pt-1 text-[0.65rem] font-semibold tracking-wide text-muted uppercase">Handwriting</p>
            {FONTS.filter((f) => f.kind === 'hand').map(option)}
            <p className="px-3 pt-2 text-[0.65rem] font-semibold tracking-wide text-muted uppercase">Formal</p>
            {FONTS.filter((f) => f.kind === 'formal').map(option)}
            <p className="px-3 pt-1 pb-0.5 text-[0.7rem] text-muted">
              {forWords ? (picked ? 'Changes only the words you picked' : 'Select words first to change just those') : previewFont ? 'Previewing on your page' : 'Hover to preview on your page'}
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
