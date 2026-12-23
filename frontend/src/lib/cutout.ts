/**
 * Cutting a sticker out of a picture, all in the browser (the server only ever gets the
 * encrypted result).
 *
 * A "mask" is one byte per pixel: 255 keeps the pixel, 0 cuts it away, in between is a soft
 * edge. Every tool just changes the mask; the picture itself is never touched until the end,
 * so "Restore" can always bring back what was cut.
 *
 * - Automatic: most pictures you'd turn into a sticker (Pinterest, product shots) sit on a
 *   plain background. Starting from the edges, fill the background colour inwards, and stop
 *   at the object. On busy photos it finds no background and leaves the picture whole: then
 *   cut by hand.
 * - Lasso: draw around what you want; everything outside goes.
 * - Brush: rub out or bring back by hand.
 */

export interface Pixels {
  data: Uint8ClampedArray
  width: number
  height: number
}

export type Mask = Uint8ClampedArray

export function fullMask(w: number, h: number): Mask {
  return new Uint8ClampedArray(w * h).fill(255)
}

/** The picture already has see-through parts (a PNG cut-out): use them as they are. */
export function hasTransparency(img: Pixels): boolean {
  const { data } = img
  let clear = 0
  for (let i = 3; i < data.length; i += 4) if (data[i] < 200) clear++
  return clear > img.width * img.height * 0.02
}

function dist(d: Uint8ClampedArray, i: number, r: number, g: number, b: number): number {
  // A simple perceptual weighting: we see green differences most, blue least.
  const dr = d[i] - r
  const dg = d[i + 1] - g
  const db = d[i + 2] - b
  return Math.sqrt(0.3 * dr * dr + 0.59 * dg * dg + 0.11 * db * db)
}

/** The colour most of the picture's edge has (median of each channel), and how much of the edge has it. */
export function edgeColour(img: Pixels, tolerance: number): { rgb: [number, number, number]; share: number } {
  const { data, width: w, height: h } = img
  const idx: number[] = []
  for (let x = 0; x < w; x++) idx.push(x, (h - 1) * w + x)
  for (let y = 1; y < h - 1; y++) idx.push(y * w, y * w + w - 1)
  const ch = (c: number) => {
    const v = idx.map((p) => data[p * 4 + c]).sort((a, b) => a - b)
    return v[v.length >> 1]
  }
  const rgb: [number, number, number] = [ch(0), ch(1), ch(2)]
  let near = 0
  for (const p of idx) if (data[p * 4 + 3] < 16 || dist(data, p * 4, ...rgb) < tolerance) near++
  return { rgb, share: near / idx.length }
}

/**
 * Remove the plain background around an object. Returns null if the picture has no plain
 * background (less than 60% of its edge is one colour): nothing safe to remove automatically.
 */
export function autoMask(img: Pixels, tolerance = 42): Mask | null {
  const { data, width: w, height: h } = img
  const { rgb, share } = edgeColour(img, tolerance)
  if (share < 0.6) return null
  const mask = fullMask(w, h)
  const seen = new Uint8Array(w * h)
  const queue = new Int32Array(w * h)
  let head = 0
  let tail = 0
  const soft = tolerance * 0.6

  const visit = (p: number) => {
    if (seen[p]) return
    seen[p] = 1
    const i = p * 4
    if (data[i + 3] < 16) {
      mask[p] = 0
      queue[tail++] = p
      return
    }
    const d = dist(data, i, ...rgb)
    if (d >= tolerance) return // the object starts here
    // Near-background colours fade out gradually: a soft edge instead of jaggies.
    mask[p] = d < soft ? 0 : Math.round((255 * (d - soft)) / (tolerance - soft))
    queue[tail++] = p
  }

  for (let x = 0; x < w; x++) {
    visit(x)
    visit((h - 1) * w + x)
  }
  for (let y = 0; y < h; y++) {
    visit(y * w)
    visit(y * w + w - 1)
  }
  while (head < tail) {
    const p = queue[head++]
    const x = p % w
    if (x > 0) visit(p - 1)
    if (x < w - 1) visit(p + 1)
    if (p >= w) visit(p - w)
    if (p < w * (h - 1)) visit(p + w)
  }
  return mask
}

/** Keep only what's inside the lasso (points in pixels). Even-odd rule, row by row. */
export function lassoMask(mask: Mask, w: number, h: number, poly: [number, number][]): Mask {
  const out = new Uint8ClampedArray(mask.length)
  if (poly.length < 3) return mask.slice()
  for (let y = 0; y < h; y++) {
    const cy = y + 0.5
    const xs: number[] = []
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [x1, y1] = poly[i]
      const [x2, y2] = poly[j]
      if (y1 > cy !== y2 > cy) xs.push(x1 + ((cy - y1) / (y2 - y1)) * (x2 - x1))
    }
    xs.sort((a, b) => a - b)
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const from = Math.max(0, Math.ceil(xs[k] - 0.5))
      const to = Math.min(w - 1, Math.floor(xs[k + 1] - 0.5))
      for (let x = from; x <= to; x++) out[y * w + x] = mask[y * w + x]
    }
  }
  return out
}

/** A round brush stroke from (x0,y0) to (x1,y1): `keep` brings pixels back, otherwise cuts them. */
export function brush(mask: Mask, w: number, h: number, x0: number, y0: number, x1: number, y1: number, r: number, keep: boolean) {
  const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (r / 3)))
  for (let s = 0; s <= steps; s++) {
    const cx = x0 + ((x1 - x0) * s) / steps
    const cy = y0 + ((y1 - y0) * s) / steps
    const top = Math.max(0, Math.floor(cy - r))
    const bottom = Math.min(h - 1, Math.ceil(cy + r))
    const left = Math.max(0, Math.floor(cx - r))
    const right = Math.min(w - 1, Math.ceil(cx + r))
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy)
        if (d > r) continue
        // Full strength in the middle, a soft rim at the edge of the brush.
        const strength = Math.min(1, (r - d) / Math.max(1, r * 0.25))
        const p = y * w + x
        mask[p] = keep ? Math.max(mask[p], 255 * strength) : Math.min(mask[p], 255 * (1 - strength))
      }
    }
  }
}

/** The smallest box around everything kept, or null if nothing is. */
export function trimBox(mask: Mask, w: number, h: number, threshold = 12): { x: number; y: number; w: number; h: number } | null {
  let minX = w
  let minY = h
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x] > threshold) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  if (maxX < 0) return null
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 }
}

/** The picture with the mask applied (alpha = picture's alpha × mask), cropped to `box`. */
export function cutOut(img: Pixels, mask: Mask, box: { x: number; y: number; w: number; h: number }): Pixels {
  const out = new Uint8ClampedArray(box.w * box.h * 4)
  for (let y = 0; y < box.h; y++) {
    for (let x = 0; x < box.w; x++) {
      const p = (box.y + y) * img.width + box.x + x
      const o = (y * box.w + x) * 4
      out[o] = img.data[p * 4]
      out[o + 1] = img.data[p * 4 + 1]
      out[o + 2] = img.data[p * 4 + 2]
      out[o + 3] = Math.round((img.data[p * 4 + 3] * mask[p]) / 255)
    }
  }
  return { data: out, width: box.w, height: box.h }
}

/** Share of the picture that's kept (to tell "nothing left" apart from a real cut-out). */
export function keptShare(mask: Mask): number {
  let n = 0
  for (let i = 0; i < mask.length; i++) if (mask[i] > 127) n++
  return n / mask.length
}
