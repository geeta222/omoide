import { describe, expect, it } from 'vitest'
import { cleanColor, cleanSize, DEFAULT_SIZE, stepSize, TEXT_SIZES } from './textStyle'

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
