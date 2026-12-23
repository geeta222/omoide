/**
 * Colour and size for any letters you pick, on top of the page's handwriting font.
 *
 * Both ride on TipTap's `textStyle` mark, so they sync live and are encrypted with the page
 * like the writing. A friend's browser could send anything as these values, so only
 * known-good ones are ever put into a style attribute: our own ink colours (which change
 * shade in night mode), a plain #rrggbb, and a few fixed sizes.
 */
import { Extension } from '@tiptap/core'
import { FONTS, fontScale, fontStack, loadFont, type FontDef } from './fonts'

export const TEXT_COLORS = [
  { id: 'ink', label: 'Page ink', day: '', night: '' }, // no colour: the page's own ink
  { id: 'blue', label: 'Blue', day: '#2552a8', night: '#8fb0ff' },
  { id: 'red', label: 'Red', day: '#c8322d', night: '#ff8a80' },
  { id: 'pink', label: 'Pink', day: '#c93f74', night: '#ff9fc4' },
  { id: 'purple', label: 'Purple', day: '#6d3fb5', night: '#c4a4ff' },
  { id: 'green', label: 'Green', day: '#2e7d4f', night: '#7fd6a0' },
  { id: 'teal', label: 'Teal', day: '#0f7c80', night: '#6fd8db' },
  { id: 'orange', label: 'Orange', day: '#c2570c', night: '#ffb070' },
  { id: 'brown', label: 'Brown', day: '#6b4226', night: '#dcae88' },
  { id: 'gray', label: 'Gray', day: '#6b6670', night: '#b8b2bd' },
] as const

/** Text sizes, as a share of the page's handwriting size. */
export const TEXT_SIZES = ['0.75em', '0.875em', '1em', '1.15em', '1.3em', '1.5em'] as const
export const DEFAULT_SIZE = '1em'

const NAMED = /^var\(--ink-([a-z]+)\)$/
const HEX = /^#[0-9a-f]{6}$/i

/** A colour that's safe to put in a style attribute, or null. */
export function cleanColor(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim().toLowerCase()
  const named = NAMED.exec(s)
  if (named) return TEXT_COLORS.some((c) => c.id === named[1] && c.day) ? s : null
  return HEX.test(s) ? s : null
}

export function cleanSize(v: unknown): string | null {
  return typeof v === 'string' && (TEXT_SIZES as readonly string[]).includes(v.trim()) ? v.trim() : null
}

export const colorValue = (id: string) => `var(--ink-${id})`

/** One of our own fonts, by id, or null. */
export function cleanFont(v: unknown): FontDef | null {
  return typeof v === 'string' ? (FONTS.find((f) => f.id === v.trim()) ?? null) : null
}

const RGB = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*1(?:\.0+)?\s*)?\)$/i

/** A background colour that's safe to put in a style attribute (always #rrggbb), or null. */
export function cleanBackground(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim().toLowerCase()
  if (HEX.test(s)) return s
  const m = RGB.exec(s) // pasted text: browsers report colours as rgb(...)
  if (!m) return null
  const parts = m.slice(1, 4).map(Number)
  if (parts.some((n) => n > 255)) return null
  return '#' + parts.map((n) => n.toString(16).padStart(2, '0')).join('')
}

/** One size step bigger (+1) or smaller (-1) than `size`. */
export function stepSize(size: string | null | undefined, by: 1 | -1): string {
  const i = TEXT_SIZES.indexOf((cleanSize(size) ?? DEFAULT_SIZE) as (typeof TEXT_SIZES)[number])
  return TEXT_SIZES[Math.min(TEXT_SIZES.length - 1, Math.max(0, i + by))]
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    letterStyle: {
      setTextColor: (color: string | null) => ReturnType
      setTextSize: (size: string | null) => ReturnType
      /** A font for the picked words; null = the page's own font. */
      setLetterFont: (font: string | null) => ReturnType
      /** A background colour behind the picked words; null = none. */
      setTextBackground: (color: string | null) => ReturnType
    }
  }
}

/** The `color`, `fontSize`, `fontFamily` and `backgroundColor` attributes on textStyle, checked both ways. */
export const LetterStyle = Extension.create({
  name: 'letterStyle',
  addGlobalAttributes() {
    return [
      {
        types: ['textStyle'],
        attributes: {
          color: {
            default: null,
            parseHTML: (el) => cleanColor(el.style.color),
            renderHTML: (attrs) => {
              const c = cleanColor(attrs.color)
              return c ? { style: `color: ${c}` } : {}
            },
          },
          fontSize: {
            default: null,
            parseHTML: (el) => cleanSize(el.dataset.size ?? el.style.fontSize),
            // Also sizes words in another font: Times on a Caveat page is scaled by Times's own
            // size ÷ the page font's, so both sit the same height on the ruled lines.
            renderHTML: (attrs) => {
              const s = cleanSize(attrs.fontSize)
              const f = cleanFont(attrs.fontFamily)
              const size = f ? `calc(${s ?? '1em'} * ${fontScale(f)} / var(--page-scale, ${fontScale(f)}))` : s
              return size ? { style: `font-size: ${size}`, ...(s ? { 'data-size': s } : {}) } : {}
            },
          },
          fontFamily: {
            default: null,
            parseHTML: (el) => cleanFont(el.dataset.font)?.id ?? null,
            renderHTML: (attrs) => {
              const f = cleanFont(attrs.fontFamily)
              if (!f) return {}
              void loadFont(f.id) // a friend may use a font this browser hasn't loaded yet
              return { style: `font-family: ${fontStack(f)}`, 'data-font': f.id }
            },
          },
          backgroundColor: {
            default: null,
            parseHTML: (el) => cleanBackground(el.style.backgroundColor),
            renderHTML: (attrs) => {
              const c = cleanBackground(attrs.backgroundColor)
              return c ? { style: `background-color: ${c}`, 'data-bg': '' } : {}
            },
          },
        },
      },
    ]
  },
  // Ctrl/Cmd + Shift + > or < : bigger or smaller letters.
  addKeyboardShortcuts() {
    const step = (by: 1 | -1) => () =>
      this.editor.commands.setTextSize(stepSize(this.editor.getAttributes('textStyle').fontSize, by))
    return { 'Mod-Shift-.': step(1), 'Mod-Shift-,': step(-1) }
  },
  addCommands() {
    return {
      setTextColor:
        (color) =>
        ({ chain }) =>
          chain()
            .setMark('textStyle', { color: cleanColor(color) })
            .removeEmptyTextStyle()
            .run(),
      setTextSize:
        (size) =>
        ({ chain }) =>
          chain()
            .setMark('textStyle', { fontSize: size === DEFAULT_SIZE ? null : cleanSize(size) })
            .removeEmptyTextStyle()
            .run(),
      setLetterFont:
        (font) =>
        ({ chain }) =>
          chain()
            .setMark('textStyle', { fontFamily: cleanFont(font)?.id ?? null })
            .removeEmptyTextStyle()
            .run(),
      setTextBackground:
        (color) =>
        ({ chain }) =>
          chain()
            .setMark('textStyle', { backgroundColor: cleanBackground(color) })
            .removeEmptyTextStyle()
            .run(),
    }
  },
})
