import type { ThemeId } from '../lib/api'
import { autumn } from './autumn'
import { sakura } from './sakura'
import type { Palette, ThemeConfig } from './types'

export const THEMES: Record<ThemeId, ThemeConfig> = { sakura, autumn }
export const THEME_LIST: ThemeConfig[] = Object.values(THEMES)

export function getTheme(id: string | undefined): ThemeConfig {
  return THEMES[id as ThemeId] ?? sakura
}

export function paletteFor(theme: ThemeConfig, night: boolean): Palette {
  return night ? theme.palette.night : theme.palette.day
}

/** Switching themes just swaps CSS variables on <html>. */
export function applyTheme(theme: ThemeConfig, night: boolean, root: HTMLElement = document.documentElement) {
  const palette = paletteFor(theme, night)
  for (const [key, value] of Object.entries(palette)) root.style.setProperty(`--c-${key}`, value)
  root.dataset.theme = theme.id
  root.dataset.mode = night ? 'night' : 'day'
  root.style.colorScheme = night ? 'dark' : 'light'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', palette.bg)
}

/** CSS vars for a single element (book covers on the shelf use their own theme). */
export function themeStyle(theme: ThemeConfig, night: boolean): Record<string, string> {
  const palette = paletteFor(theme, night)
  return Object.fromEntries(Object.entries(palette).map(([k, v]) => [`--c-${k}`, v]))
}

export type { Palette, ThemeConfig }
