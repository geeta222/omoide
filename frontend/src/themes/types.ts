import type { ThemeId } from '../lib/api'

/** Colors for one mode (day or night). Each becomes a CSS variable `--c-<key>`. */
export interface Palette {
  bg: string
  bg2: string
  surface: string
  paper: string
  line: string
  text: string
  muted: string
  accent: string
  'accent-text': string
  border: string
  'cover-a': string
  'cover-b': string
  'cover-spine': string
  'cover-text': string
  'cover-emblem': string
}

export type ParticleKind = 'petal' | 'leaf'

/**
 * A whole theme in one object: colors, cover art and background animation.
 * Adding a theme = adding one file like sakura.ts and listing it in index.ts.
 */
export interface ThemeConfig {
  id: ThemeId
  name: string
  emoji: string
  tagline: string
  palette: { day: Palette; night: Palette }
  cover: {
    /** SVG markup drawn in the middle of the cover, using currentColor. */
    emblem: string
    /** Subtle repeating texture (CSS background-image) over the cover gradient. */
    texture: string
  }
  particles: {
    kind: ParticleKind
    colors: { day: string[]; night: string[] }
    /** Particles per 100,000 px² of screen; capped in the renderer. */
    density: number
    /** Base fall speed in px per second. */
    speed: number
  }
}
