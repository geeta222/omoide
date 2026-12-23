import type { FontId, InkColor } from './api'

export interface FontDef {
  id: FontId
  label: string
  family: string
  /** Font size that makes each font look about the same height on the ruled lines. */
  size: string
  /** Handwriting, or a formal (printed) font for writing something formal. */
  kind: 'hand' | 'formal'
  load: () => Promise<unknown>
}

// Each font is its own code-split chunk: nothing downloads until it is picked. Bold comes
// along where the font has one (the others are thickened by the browser).
export const FONTS: FontDef[] = [
  { id: 'caveat', label: 'Caveat', family: "'Caveat'", size: '1.6rem', kind: 'hand', load: () => Promise.all([import('@fontsource/caveat/400.css'), import('@fontsource/caveat/700.css')]) },
  {
    id: 'dancing-script',
    label: 'Dancing Script',
    family: "'Dancing Script'",
    size: '1.35rem',
    kind: 'hand',
    load: () => Promise.all([import('@fontsource/dancing-script/400.css'), import('@fontsource/dancing-script/700.css')]),
  },
  {
    id: 'homemade-apple',
    label: 'Homemade Apple',
    family: "'Homemade Apple'",
    size: '0.98rem',
    kind: 'hand',
    load: () => import('@fontsource/homemade-apple/400.css'),
  },
  {
    id: 'indie-flower',
    label: 'Indie Flower',
    family: "'Indie Flower'",
    size: '1.3rem',
    kind: 'hand',
    load: () => import('@fontsource/indie-flower/400.css'),
  },
  // Formal fonts. Times New Roman comes with Windows and macOS; elsewhere a look-alike stands in.
  {
    id: 'times',
    label: 'Times New Roman',
    family: "'Times New Roman', Tinos, 'Liberation Serif', Times, serif",
    size: '1.15rem',
    kind: 'formal',
    load: () => Promise.resolve(),
  },
  {
    id: 'newsreader',
    label: 'Newsreader',
    family: "'Newsreader Variable', Georgia, serif",
    size: '1.12rem',
    kind: 'formal',
    load: () => Promise.all([import('@fontsource-variable/newsreader/wght.css'), import('@fontsource-variable/newsreader/wght-italic.css')]),
  },
]

export const FONT_FALLBACK = "'Segoe Print', 'Bradley Hand', 'Comic Sans MS', cursive"

/** The CSS font-family for a font, with a handwriting fallback for the handwriting ones. */
export const fontStack = (f: FontDef) => (f.kind === 'hand' ? `${f.family}, ${FONT_FALLBACK}` : f.family)

/** A font's size as a plain number (rem), to scale words in one font on a page in another. */
export const fontScale = (f: FontDef) => parseFloat(f.size)

export function getFont(id: string): FontDef {
  return FONTS.find((f) => f.id === id) ?? FONTS[0]
}

const loaded = new Map<FontId, Promise<void>>()

/** Load a font once. Resolves when the browser can draw with it. */
export function loadFont(id: FontId): Promise<void> {
  let p = loaded.get(id)
  if (!p) {
    const def = getFont(id)
    p = def
      .load()
      .then(() => document.fonts?.load(`400 1em ${def.family}`))
      .then(() => undefined)
      .catch(() => loaded.delete(id)) as Promise<void>
    loaded.set(id, p)
  }
  return p
}

export const INKS: { id: InkColor; label: string; day: string; night: string }[] = [
  { id: 'black', label: 'Black', day: '#2a2a2e', night: '#ece6ea' },
  { id: 'blue', label: 'Blue', day: '#23408e', night: '#93b2ff' },
  { id: 'brown', label: 'Brown', day: '#6b4226', night: '#dcae88' },
  { id: 'pink', label: 'Pink', day: '#c93f74', night: '#ff9fc4' },
]

export function inkHex(id: string, night: boolean): string {
  const ink = INKS.find((i) => i.id === id) ?? INKS[0]
  return night ? ink.night : ink.day
}

