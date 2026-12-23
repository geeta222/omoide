import { describe, expect, it } from 'vitest'
import { FONTS, getFont, inkHex, INKS } from '../lib/fonts'
import { getTheme, THEME_LIST } from './index'

describe('themes', () => {
  it('every theme defines the same color keys for day and night', () => {
    const keys = Object.keys(THEME_LIST[0].palette.day).sort()
    for (const t of THEME_LIST) {
      expect(Object.keys(t.palette.day).sort()).toEqual(keys)
      expect(Object.keys(t.palette.night).sort()).toEqual(keys)
      expect(t.particles.colors.day.length).toBeGreaterThan(0)
      expect(t.particles.colors.night.length).toBeGreaterThan(0)
    }
  })

  it('falls back to sakura for unknown themes', () => {
    expect(getTheme('nope').id).toBe('sakura')
    expect(getTheme('autumn').id).toBe('autumn')
  })
})

describe('fonts and inks', () => {
  it('has four handwriting fonts, two formal ones, and falls back to the first', () => {
    expect(FONTS.filter((f) => f.kind === 'hand').map((f) => f.id)).toEqual(['caveat', 'dancing-script', 'homemade-apple', 'indie-flower'])
    expect(FONTS.filter((f) => f.kind === 'formal').map((f) => f.id)).toEqual(['times', 'newsreader'])
    expect(getFont('unknown').id).toBe('caveat')
  })

  it('uses a lighter ink at night', () => {
    for (const ink of INKS) expect(inkHex(ink.id, true)).not.toBe(inkHex(ink.id, false))
  })
})
