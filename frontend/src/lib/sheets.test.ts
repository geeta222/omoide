import { describe, expect, it } from 'vitest'
import { binPage } from './sheets'

const book = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}` }))

describe('sheets', () => {
  it('pairs 2+3, 4+5, ... as the front and back of one sheet', () => {
    const list = book(6)
    expect(binPage(list, 1, true).backOf).toEqual({ id: 'p3', number: 3 })
    expect(binPage(list, 2, true).backOf).toEqual({ id: 'p2', number: 2 })
    expect(binPage(list, 3, true).backOf).toEqual({ id: 'p5', number: 5 })
    expect(binPage(list, 4, true).backOf).toEqual({ id: 'p4', number: 4 })
  })

  it('keeps page 1 and the last page single-sided', () => {
    const list = book(6)
    expect(binPage(list, 0, true).backOf).toBeNull()
    expect(binPage(list, 5, true).backOf).toBeNull()
  })

  it('tears a left page away from the spine on its right', () => {
    const list = book(4)
    expect(binPage(list, 0, true).spine).toBe('right')
    expect(binPage(list, 1, true).spine).toBe('left')
    expect(binPage(list, 2, false).spine).toBe('left')
  })
})
