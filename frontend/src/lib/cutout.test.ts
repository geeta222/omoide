import { describe, expect, it } from 'vitest'
import { autoMask, brush, cutOut, fullMask, hasTransparency, keptShare, lassoMask, trimBox, type Pixels } from './cutout'

/** A w×h picture: `bg` everywhere, `fg` in the rectangle [x0,x1)×[y0,y1). */
function picture(w: number, h: number, bg: number[], fg: number[], rect = [8, 8, 24, 24]): Pixels {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const inside = x >= rect[0] && x < rect[2] && y >= rect[1] && y < rect[3]
      data.set(inside ? fg : bg, (y * w + x) * 4)
    }
  }
  return { data, width: w, height: h }
}

describe('cut-out', () => {
  it('removes a plain background and keeps the object', () => {
    const img = picture(32, 32, [245, 245, 245, 255], [230, 80, 130, 255])
    const mask = autoMask(img)!
    expect(mask).not.toBeNull()
    expect(mask[0]).toBe(0) // corner: background
    expect(mask[16 * 32 + 16]).toBe(255) // middle: the object
    expect(trimBox(mask, 32, 32)).toEqual({ x: 8, y: 8, w: 16, h: 16 })
  })

  it('keeps the object even when it has the background colour inside it', () => {
    // A ring: background colour inside the object is not connected to the edge, so it stays.
    const img = picture(32, 32, [255, 255, 255, 255], [40, 40, 200, 255])
    for (let y = 14; y < 18; y++) for (let x = 14; x < 18; x++) img.data.set([255, 255, 255, 255], (y * 32 + x) * 4)
    const mask = autoMask(img)!
    expect(mask[15 * 32 + 15]).toBe(255)
  })

  it('leaves busy pictures alone (no plain background to find)', () => {
    const img = picture(32, 32, [0, 0, 0, 255], [0, 0, 0, 255])
    for (let i = 0; i < img.data.length; i += 4) img.data.set([(i * 37) % 256, (i * 91) % 256, (i * 13) % 256, 255], i)
    expect(autoMask(img)).toBeNull()
  })

  it('notices pictures that are already cut out', () => {
    expect(hasTransparency(picture(32, 32, [0, 0, 0, 0], [200, 0, 0, 255]))).toBe(true)
    expect(hasTransparency(picture(32, 32, [9, 9, 9, 255], [200, 0, 0, 255]))).toBe(false)
  })

  it('lasso keeps only what is inside', () => {
    const mask = lassoMask(fullMask(20, 20), 20, 20, [
      [5, 5],
      [15, 5],
      [15, 15],
      [5, 15],
    ])
    expect(mask[10 * 20 + 10]).toBe(255)
    expect(mask[2 * 20 + 2]).toBe(0)
    expect(trimBox(mask, 20, 20)).toEqual({ x: 5, y: 5, w: 10, h: 10 })
  })

  it('erase and restore brushes', () => {
    const mask = fullMask(20, 20)
    brush(mask, 20, 20, 10, 10, 10, 10, 4, false)
    expect(mask[10 * 20 + 10]).toBe(0)
    expect(mask[0]).toBe(255)
    brush(mask, 20, 20, 10, 10, 10, 10, 4, true)
    expect(mask[10 * 20 + 10]).toBe(255)
    expect(keptShare(mask)).toBe(1)
  })

  it('cuts the picture down to what was kept, with see-through edges', () => {
    const img = picture(32, 32, [245, 245, 245, 255], [230, 80, 130, 255])
    const mask = autoMask(img)!
    const out = cutOut(img, mask, trimBox(mask, 32, 32)!)
    expect(out.width).toBe(16)
    expect(out.data[3]).toBe(255)
    expect(trimBox(new Uint8ClampedArray(4), 2, 2)).toBeNull()
  })
})
