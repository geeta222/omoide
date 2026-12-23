/**
 * Stickers: pictures you stick on a page, and move, resize and turn.
 *
 * Where they live:
 * - A sticker on a page is an entry in the page's Yjs document (map "stickers"): where it
 *   sits, how big, which way it turns, and which picture. So it syncs live, works offline and
 *   is encrypted with the page key like the writing.
 * - Starter-pack pictures are files of the app (/art/stickers). Nothing to upload.
 * - Your own pictures are shrunk, cleaned (no location data) and converted to WebP in the
 *   browser, then encrypted with a new random key and uploaded. That key goes into the page's
 *   document next to the sticker, so anyone who can read the page can see the picture, and
 *   the server never can.
 */
import { useQuery } from '@tanstack/react-query'
import * as Y from 'yjs'
import { useKeys } from './keys'
import { api, request } from './api'
import { fromB64, keyFromRaw, lockWithKey, macHex, makeContentKey, open, openWithKey, personalKeys, rawKey, seal } from './crypto'
import { idbClear, idbGet, idbSet } from './idb'
import { LOCAL_INK, newId, newUndoStep, UNIT } from './ink'
import { getLocalUser, peekPageDoc } from './pageDocs'
import { useBookUi } from '../store/bookUi'
import type { Pixels } from './cutout'

/** Where a sticker's picture comes from. */
export type StickerSrc = { pack: string } | { img: string; key: string }

export interface Placed {
  s: StickerSrc
  /** Centre, in 1/10000 of the page width (see ink.ts). */
  x: number
  y: number
  /** Width, same units. */
  w: number
  /** Height ÷ width × 1000. */
  a: number
  /** Turn, in degrees. */
  r: number
  /** Stacking order: higher is on top. */
  z: number
  by: string
}

export const MAX_ON_PAGE = 60
export const MIN_WIDTH = 0.06 * UNIT
export const MAX_WIDTH = 0.95 * UNIT

export const stickerMap = (doc: Y.Doc) => doc.getMap<Placed>('stickers')

// ---------- the starter pack ----------
export const PACK = [
  { id: 'glass-heart', label: 'Glass heart' },
  { id: 'jelly-star', label: 'Jelly star' },
  { id: 'cherries', label: 'Cherries' },
  { id: 'strawberry', label: 'Strawberry' },
  { id: 'flower-button', label: 'Flower button' },
  { id: 'heart-bubble', label: 'Heart bubble' },
  { id: 'love-letter', label: 'Love letter' },
  { id: 'heart-folder', label: 'Heart folder' },
  { id: 'star-folder', label: 'Star folder' },
  { id: 'music-cd', label: 'Music CD' },
  { id: 'latte-mug', label: 'Latte mug' },
  { id: 'pushpin', label: 'Pushpin' },
] as const

export const packUrl = (id: string) => `/art/stickers/${id}.svg`
export const isPackId = (id: string) => PACK.some((p) => p.id === id)

/** Is this a sticker we can show? (It came from someone else's browser: don't trust it.) */
export function isPlaced(v: unknown): v is Placed {
  if (!v || typeof v !== 'object') return false
  const p = v as Placed
  const num = (n: unknown, lo: number, hi: number) => typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi
  if (!p.s || typeof p.s !== 'object') return false
  const src = p.s as Record<string, unknown>
  const okSrc =
    (typeof src.pack === 'string' && isPackId(src.pack)) ||
    (typeof src.img === 'string' && /^[0-9a-f-]{36}$/.test(src.img) && typeof src.key === 'string' && src.key.length === 44)
  return (
    okSrc &&
    num(p.x, -2 * UNIT, 3 * UNIT) && // room to be dragged across onto the facing page
    num(p.y, -UNIT, 3 * UNIT) &&
    num(p.w, MIN_WIDTH, MAX_WIDTH) &&
    num(p.a, 50, 20000) &&
    num(p.r, -360, 360) &&
    num(p.z, -1e9, 1e9)
  )
}

/** The next "on top" number for a page. */
export function topZ(doc: Y.Doc): number {
  let z = 0
  stickerMap(doc).forEach((p) => {
    if (typeof p?.z === 'number' && p.z > z) z = p.z
  })
  return z + 1
}

/**
 * Stick a sticker on a page, near the middle, a little askew like a real one. It comes out
 * picked up (selected), ready to move. Returns false if the page can't take it.
 */
export function placeSticker(pageId: string, src: StickerSrc, aspect: number): boolean {
  const entry = peekPageDoc(pageId)
  const ui = useBookUi.getState()
  if (!entry || entry.status !== 'ready' || entry.role === 'read' || entry.closed) return false
  const map = stickerMap(entry.doc)
  if (map.size >= MAX_ON_PAGE) {
    ui.showNotice(pageId, 'This page has all the stickers it can hold')
    return false
  }
  const paper = document.querySelector(`.diary-page[data-page-id="${pageId}"] .paper`)
  const ratio = paper && paper.clientWidth ? paper.clientHeight / paper.clientWidth : 1.2
  const a = Math.min(20, Math.max(0.05, aspect))
  const jitter = () => Math.random() - 0.5
  // Wide pictures start a little narrower, tall ones a little wider, so they look about the same size.
  const w = Math.round(UNIT * Math.min(0.5, Math.max(0.2, 0.3 / Math.sqrt(a))))
  const placed: Placed = {
    s: src,
    x: Math.round(UNIT * (0.5 + jitter() * 0.25)),
    y: Math.round(UNIT * ratio * (0.42 + jitter() * 0.2)),
    w,
    a: Math.round(a * 1000),
    r: Math.round(jitter() * 14),
    z: topZ(entry.doc),
    by: getLocalUser()?.id ?? '',
  }
  const id = newId()
  newUndoStep(entry.doc)
  entry.doc.transact(() => map.set(id, placed), LOCAL_INK)
  ui.setDrawTool(null)
  ui.setSelectedSticker(`${pageId}/${id}`)
  return true
}

// ---------- turning a picture into sticker-ready pixels ----------
export const MAX_INPUT_BYTES = 25 * 1024 * 1024
/** Longest side kept. Big enough to look sharp on a page, small enough to upload quickly. */
export const MAX_SIDE = 1024
/** Must match the server's limit (encrypted size; a little under to leave room for the header). */
const MAX_UPLOAD = 2 * 1024 * 1024 - 64

/**
 * Read any picture the browser can (PNG, JPEG, WebP, GIF, AVIF...), shrunk to MAX_SIDE.
 * Decoding it is the real file-type check: a file that only claims to be a picture fails here.
 */
export async function readPicture(file: Blob): Promise<Pixels> {
  if (file.size > MAX_INPUT_BYTES) throw new Error('That picture is too big (over 25 MB).')
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(file)
  } catch {
    throw new Error('That file isn’t a picture this browser can open.')
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height))
  const w = Math.max(1, Math.round(bmp.width * scale))
  const h = Math.max(1, Math.round(bmp.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(bmp, 0, 0, w, h)
  bmp.close()
  const { data } = ctx.getImageData(0, 0, w, h)
  return { data, width: w, height: h }
}

/**
 * Pixels to a small file. Drawing onto a canvas and saving again keeps only the pixels: no
 * location, camera or other hidden data from the original file survives.
 */
export async function encodePicture(px: Pixels): Promise<Blob> {
  let current = px
  for (let attempt = 0; attempt < 5; attempt++) {
    const canvas = document.createElement('canvas')
    canvas.width = current.width
    canvas.height = current.height
    canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(current.data), current.width, current.height), 0, 0)
    const quality = attempt === 0 ? 0.9 : 0.8
    let blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/webp', quality))
    // Browsers that can't write WebP hand back a PNG instead; that's fine.
    if (!blob) blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'))
    if (!blob) throw new Error('Could not save the sticker.')
    if (blob.size <= MAX_UPLOAD) return blob
    current = shrink(current, 0.75) // still too big: make it smaller and try again
  }
  throw new Error('That sticker is too big, even after shrinking it.')
}

function shrink(px: Pixels, by: number): Pixels {
  const src = document.createElement('canvas')
  src.width = px.width
  src.height = px.height
  src.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(px.data), px.width, px.height), 0, 0)
  const w = Math.max(1, Math.round(px.width * by))
  const h = Math.max(1, Math.round(px.height * by))
  const dst = document.createElement('canvas')
  dst.width = w
  dst.height = h
  const ctx = dst.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(src, 0, 0, w, h)
  return { data: ctx.getImageData(0, 0, w, h).data, width: w, height: h }
}

// ---------- your own stickers: encrypt, upload, download ----------
export interface StickerRow {
  id: string
  digest: string
  width: number
  height: number
  locked_key: string
  size: number
  created_at: string
  uploaded: boolean
}

let personal: { userId: string; keys: Promise<{ lock: CryptoKey; mac: CryptoKey }> } | null = null

function myKeys() {
  const { privateKey, userId } = useKeys.getState()
  if (!privateKey || !userId) throw new Error('This device doesn’t have your keys yet, so it can’t add your own pictures.')
  if (personal?.userId !== userId) personal = { userId, keys: personalKeys(privateKey) }
  return personal.keys
}

/** Upload a finished sticker (once: the same picture again reuses the stored one). */
export async function uploadSticker(file: Blob, width: number, height: number): Promise<{ img: string; key: string }> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const { lock, mac } = await myKeys()
  const key = await makeContentKey()
  const row = await api<StickerRow>('/stickers', {
    method: 'POST',
    json: { digest: await macHex(mac, bytes), width, height, locked_key: await lockWithKey(key, lock) },
  })
  if (row.uploaded) {
    // Already stored (and encrypted with the key from back then).
    return { img: row.id, key: await rawKey(await openWithKey(row.locked_key, lock)) }
  }
  const sealed = await seal(bytes, key, 1)
  await request(`/stickers/${row.id}/image`, { method: 'PUT', body: sealed })
  void idbSet('stickers', row.id, sealed).catch(() => {})
  const raw = await rawKey(key)
  urls.set(urlKey(row.id, raw), Promise.resolve(URL.createObjectURL(file)))
  return { img: row.id, key: raw }
}

const urls = new Map<string, Promise<string>>()
const urlKey = (id: string, key: string) => `${id}:${key}`

/** A picture you can show (an object URL), fetched and decrypted once per session. */
export function stickerUrl(src: StickerSrc): Promise<string> {
  if ('pack' in src) return Promise.resolve(packUrl(src.pack))
  const k = urlKey(src.img, src.key)
  let p = urls.get(k)
  if (!p) {
    p = (async () => {
      let sealed = await idbGet<Uint8Array>('stickers', src.img).catch(() => undefined)
      if (!sealed) {
        const res = await request(`/stickers/${src.img}/image`)
        sealed = new Uint8Array(await res.arrayBuffer())
        void idbSet('stickers', src.img, sealed).catch(() => {})
      }
      const key = await keyFromRaw(fromB64(src.key))
      const plain = await open(sealed, async () => key)
      return URL.createObjectURL(new Blob([plain], { type: sniff(plain) }))
    })()
    p.catch(() => urls.delete(k)) // try again next time (e.g. offline now)
    urls.set(k, p)
  }
  return p
}

function sniff(b: Uint8Array): string {
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57) return 'image/webp' // RIFF....WEBP
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png'
  return 'application/octet-stream'
}

/** Your "My stickers" tray. */
export function useMyStickers(enabled: boolean) {
  return useQuery({ queryKey: ['stickers'], queryFn: () => api<StickerRow[]>('/stickers'), enabled, staleTime: 30_000 })
}

/** The key of a tray sticker (opened on this device). */
export async function trayKey(row: StickerRow): Promise<string> {
  const { lock } = await myKeys()
  return rawKey(await openWithKey(row.locked_key, lock))
}

/** Signing out: forget the pictures kept on this device. */
export async function forgetStickers(): Promise<void> {
  personal = null
  for (const p of urls.values()) void p.then((u) => u.startsWith('blob:') && URL.revokeObjectURL(u)).catch(() => {})
  urls.clear()
  await idbClear('stickers').catch(() => {})
}
