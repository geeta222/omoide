import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { drawingUndo, inkMap, isStroke, LOCAL_INK, makeStroke, newUndoStep, pointsOf, simplify, strokeHit, strokePath, UNIT } from './ink'

describe('drawing', () => {
  it('drops points that add nothing (Ramer–Douglas–Peucker)', () => {
    // A straight line with 100 points, and a corner.
    const line = Array.from({ length: 100 }, (_, i) => [i / 100, 0.2, 0.5])
    expect(simplify(line, 0.001)).toEqual([line[0], line[99]])
    const corner = [...line.slice(0, 50), ...Array.from({ length: 50 }, (_, i) => [0.49, 0.2 + i / 100, 0.5])]
    const kept = simplify(corner, 0.001)
    expect(kept.length).toBe(3)
    expect(kept[1]).toEqual(line[49])
  })

  it('stores a stroke as small whole numbers and reads it back', () => {
    const wobbly = Array.from({ length: 300 }, (_, i) => [0.1 + i / 1000, 0.3 + Math.sin(i / 20) * 0.05, 0.5])
    const s = makeStroke(wobbly, '#d94b7b', 50, false, 'me')!
    expect(isStroke(s)).toBe(true)
    expect(s.p.every(Number.isInteger)).toBe(true)
    expect(s.p.length / 3).toBeLessThan(80) // far fewer points than were drawn
    const back = pointsOf(s)
    expect(back[0][0]).toBeCloseTo(0.1, 3)
    expect(strokePath(back, s.w, false, 1000)).toMatch(/^M[\d.]+ [\d.]+Q.*Z$/)
  })

  it('refuses strokes that could break the page', () => {
    const ok = makeStroke([[0.1, 0.1, 0.5]], '#000000', 40, false, 'me')!
    expect(isStroke(ok)).toBe(true)
    expect(isStroke({ ...ok, c: 'url(javascript:alert(1))' })).toBe(false)
    expect(isStroke({ ...ok, w: 1e9 })).toBe(false)
    expect(isStroke({ ...ok, p: [1, 2, 'x'] })).toBe(false)
    expect(isStroke(null)).toBe(false)
  })

  it('the eraser finds lines it touches', () => {
    const s = makeStroke([[0.1, 0.5, 0.5], [0.9, 0.5, 0.5]], '#000000', 40, false, 'me')!
    expect(strokeHit(s, 0.5, 0.505, 0.01)).toBe(true)
    expect(strokeHit(s, 0.5, 0.6, 0.01)).toBe(false)
    expect(UNIT).toBe(10000)
  })

  it('undo takes back only your own drawing, never a friend’s', () => {
    const doc = new Y.Doc()
    const um = drawingUndo(doc)
    const ink = inkMap(doc)
    const line = makeStroke([[0.1, 0.1, 0.5], [0.2, 0.2, 0.5]], '#000000', 40, false, 'me')!
    doc.transact(() => ink.set('mine', line), LOCAL_INK)
    doc.transact(() => ink.set('friend', { ...line, by: 'friend' }), 'remote')
    um.undo()
    expect([...ink.keys()]).toEqual(['friend'])
    um.redo()
    expect(ink.has('mine')).toBe(true)
  })

  it('rubbing out a line right after drawing it is its own undo step', () => {
    // Yjs groups changes within 400 ms; each gesture must start a new step, or undo would
    // take back the line and the erasing together (this failed on CI).
    const doc = new Y.Doc()
    const um = drawingUndo(doc)
    const ink = inkMap(doc)
    const s = makeStroke([[0.1, 0.1, 0.5], [0.2, 0.2, 0.5]], '#000000', 40, false, 'me')!
    for (const id of ['pen', 'marker']) {
      newUndoStep(doc)
      doc.transact(() => ink.set(id, s), LOCAL_INK)
    }
    newUndoStep(doc)
    doc.transact(() => ink.delete('marker'), LOCAL_INK)
    um.undo()
    expect([...ink.keys()].sort()).toEqual(['marker', 'pen'])
    um.undo()
    expect([...ink.keys()]).toEqual(['pen'])
  })
})
