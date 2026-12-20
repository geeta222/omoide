import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { Awareness } from 'y-protocols/awareness'
import { FADE_MS, LaserReceiver, LaserSender, prune } from './laser'

function friendWith(laser: unknown) {
  const mine = new Awareness(new Y.Doc())
  // A friend's state, as it would arrive over the relay.
  mine.getStates().set(mine.clientID + 1, { laser })
  return mine
}

describe('laser', () => {
  it('adds only points it has not seen before', () => {
    const r = new LaserReceiver()
    const a = friendWith({ c: '#ff2d55', n: 2, p: [[0.1, 0.1, 1], [0.2, 0.2, 0]] })
    expect(r.read(a, 0)).toBe(true)
    a.getStates().set(a.clientID + 1, { laser: { c: '#ff2d55', n: 3, p: [[0.1, 0.1, 1], [0.2, 0.2, 0], [0.3, 0.3, 0]] } })
    expect(r.read(a, 10)).toBe(true)
    const trail = [...r.trails.values()][0]
    expect(trail.points.map((p) => p.x)).toEqual([0.1, 0.2, 0.3])
    expect(r.read(a, 20)).toBe(false)
  })

  it('starts a new line after missed points instead of joining across the gap', () => {
    const r = new LaserReceiver()
    const a = friendWith({ c: '#30d158', n: 1, p: [[0.1, 0.1, 1]] })
    r.read(a, 0)
    a.getStates().set(a.clientID + 1, { laser: { c: '#30d158', n: 9, p: [[0.5, 0.5, 0], [0.6, 0.6, 0]] } })
    r.read(a, 1)
    const pts = [...r.trails.values()][0].points
    expect(pts[1].start).toBe(true)
    expect(pts[2].start).toBe(false)
  })

  it('ignores bad messages from other browsers', () => {
    for (const bad of [
      { c: 'red; background:url(x)', n: 1, p: [[0, 0, 1]] },
      { c: '#ff2d55', n: 1, p: [['a', 0, 1]] },
      { c: '#ff2d55', n: 1.5, p: [[0, 0, 1]] },
      { c: '#ff2d55', n: 1, p: Array.from({ length: 500 }, () => [0, 0, 0]) },
      'nonsense',
    ]) {
      const r = new LaserReceiver()
      expect(r.read(friendWith(bad), 0)).toBe(false)
    }
  })

  it('forgets friends who left, and points that have faded', () => {
    const r = new LaserReceiver()
    const a = friendWith({ c: '#ff2d55', n: 1, p: [[0.1, 0.1, 1]] })
    r.read(a, 0)
    const trail = [...r.trails.values()][0]
    prune(trail, FADE_MS + 1)
    expect(trail.points).toEqual([])
    a.getStates().delete(a.clientID + 1)
    r.read(a, 0)
    expect(r.trails.size).toBe(0)
  })

  it('sends recent points and clears them after the pen is lifted', async () => {
    const aw = new Awareness(new Y.Doc())
    const s = new LaserSender(aw, '#bf5af2')
    s.add(0.12345, 2, true) // clamped to the page
    s.add(0.5, 0.5, false)
    await new Promise((r) => setTimeout(r, 60))
    expect(aw.getLocalState()?.laser).toEqual({ c: '#bf5af2', n: 2, p: [[0.123, 1, 1], [0.5, 0.5, 0]] })
    s.end()
    await new Promise((r) => setTimeout(r, FADE_MS + 50))
    expect(aw.getLocalState()?.laser).toBeNull()
    s.destroy()
  })
})
