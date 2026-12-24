/**
 * "Your own picture" as the background: kept only on this device, in IndexedDB.
 * It never goes to the server (there is no picture storage yet, and it may be personal).
 * Signing out deletes it, like everything else kept on the device.
 */
import { useEffect, useState } from 'react'
import { idbAvailable, idbDel, idbGet, idbSet } from './idb'

const KEY = 'backdrop'
/** Big enough for a sharp full-screen background, small enough to store comfortably. */
const MAX_SIDE = 2400

let url: string | null = null
let loaded = false
const listeners = new Set<() => void>()

function publish(blob: Blob | null) {
  if (url) URL.revokeObjectURL(url)
  url = blob ? URL.createObjectURL(blob) : null
  loaded = true
  listeners.forEach((l) => l())
}

async function load() {
  if (loaded || !idbAvailable()) return
  const blob = await idbGet<Blob>('local', KEY).catch(() => undefined)
  if (!loaded) publish(blob ?? null)
}

/** The picture's object URL (null if there isn't one on this device). */
export function useOwnBackdrop(): string | null {
  const [, rerender] = useState(0)
  useEffect(() => {
    const l = () => rerender((n) => n + 1)
    listeners.add(l)
    void load()
    return () => {
      listeners.delete(l)
    }
  }, [])
  return url
}

/** Shrink a photo to at most `maxSide` pixels, as a JPEG. Throws on a non-image. */
export async function shrinkPhoto(file: File, maxSide: number, quality = 0.86): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('That file isn’t a picture.')
  if (file.size > 25 * 1024 * 1024) throw new Error('That picture is too big (25 MB at most).')
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('That picture couldn’t be opened.')
  })
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  // Redrawing also drops any location data (EXIF) the photo carried.
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff' // JPEG has no see-through parts; they'd turn black
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('That picture couldn’t be saved.'))), 'image/jpeg', quality),
  )
}

export async function saveOwnBackdrop(file: File): Promise<void> {
  const blob = await shrinkPhoto(file, MAX_SIDE)
  await idbSet('local', KEY, blob)
  publish(blob)
}

export async function forgetOwnBackdrop(): Promise<void> {
  await idbDel('local', KEY).catch(() => {})
  publish(null)
}
