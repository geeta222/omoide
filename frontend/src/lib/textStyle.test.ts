import { describe, expect, it } from 'vitest'
import { cleanBackground, cleanColor, cleanFont, cleanSize, DEFAULT_SIZE, stepSize, TEXT_SIZES } from './textStyle'

describe('letter styles', () => {
  it('keeps only named inks and plain hex colours', () => {
    expect(cleanColor('var(--ink-blue)')).toBe('var(--ink-blue)')
    expect(cleanColor('#a1b2c3')).toBe('#a1b2c3')
    expect(cleanColor('red; background:url(x)')).toBeNull()
    expect(cleanColor('var(--anything-else)')).toBeNull()
    expect(cleanColor(42)).toBeNull()
  })

  it('keeps only the fixed sizes', () => {
    for (const s of TEXT_SIZES) expect(cleanSize(s)).toBe(s)
    expect(cleanSize('900px')).toBeNull()
    expect(cleanSize(undefined)).toBeNull()
  })

  it('steps up and down and stops at the ends', () => {
    expect(stepSize(null, 1)).toBe('1.15em')
    expect(stepSize(DEFAULT_SIZE, -1)).toBe('0.875em')
    expect(stepSize(TEXT_SIZES[TEXT_SIZES.length - 1], 1)).toBe(TEXT_SIZES[TEXT_SIZES.length - 1])
    expect(stepSize(TEXT_SIZES[0], -1)).toBe(TEXT_SIZES[0])
  })
})

describe('fonts and backgrounds for picked words', () => {
  it('only accepts our own fonts', () => {
    expect(cleanFont('times')?.label).toBe('Times New Roman')
    expect(cleanFont('newsreader')?.kind).toBe('formal')
    expect(cleanFont('caveat')?.kind).toBe('hand')
    expect(cleanFont('Comic Sans; color: red')).toBeNull()
    expect(cleanFont(undefined)).toBeNull()
  })

  it('only puts a plain #rrggbb background into the page', () => {
    expect(cleanBackground('#FFF3A3')).toBe('#fff3a3')
    expect(cleanBackground('rgb(255, 243, 163)')).toBe('#fff3a3') // pasted text
    expect(cleanBackground('rgba(255, 243, 163, 1)')).toBe('#fff3a3')
    expect(cleanBackground('rgba(255, 243, 163, 0.2)')).toBeNull()
    expect(cleanBackground('rgb(300, 0, 0)')).toBeNull()
    expect(cleanBackground('url(https://evil.example/x.png)')).toBeNull()
    expect(cleanBackground('red; position: fixed')).toBeNull()
    expect(cleanBackground(null)).toBeNull()
  })
})
