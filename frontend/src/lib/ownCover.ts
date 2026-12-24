/**
 * "Your own picture" as a diary's cover.
 *
 * A cover belongs to the diary, so it shows on all your devices and to friends who have the
 * whole diary. It's shrunk and encrypted in the browser with its own random key. That key is
 * locked with the book key (friends) and for the owner, so the server never sees the picture.
 * A friend with only some pages doesn't hold the book key and sees the theme's cover.
 */
import { useEffect, useState } from 'react'
import { api, request, type Book } from './api'
import { lockForPerson, lockWithKey, makeContentKey, open, openWithKey, openWithPrivateKey, seal, toB64 } from './crypto'
import { idbDel, idbGet, idbSet } from './idb'
import { bookKey, ensureBookKey, useKeys } from './keys'
import { shrinkPhoto } from './ownBackdrop'

/** Sharp on the big closed cover, small enough to load quickly on the shelf. */
const MAX_SIDE = 1400
/** The server takes 2 MB, sealed. */
const MAX_BYTES = 2 * 1024 * 1024 - 64

const urls = new Map<string, Promise<string>>()
// Kept (still sealed) with the sticker pictures, which are cleared when you sign out.
const stored = (id: string) => `cover:${id}`

async function pictureKey(book: Book): Promise<CryptoKey> {
  const own = book.own_cover!
  const { privateKey } = useKeys.getState()
  if (own.owner_key && privateKey) return openWithPrivateKey(own.owner_key, privateKey)
  const bk = own.key_version === book.key_version ? await bookKey(book) : null
  if (!bk) throw new Error('No key for this cover')
  return openWithKey(own.book_key, bk)
}

function coverUrl(book: Book): Promise<string> {
  const { id } = book.own_cover!
  let p = urls.get(id)
  if (!p) {
    p = (async () => {
      const key = await pictureKey(book)
      let sealed = await idbGet<Uint8Array>('stickers', stored(id)).catch(() => undefined)
      if (!sealed) {
        sealed = new Uint8Array(await (await request(`/books/${book.id}/own-cover/${id}`)).arrayBuffer())
        void idbSet('stickers', stored(id), sealed).catch(() => {})
      }
      return URL.createObjectURL(new Blob([await open(sealed, async () => key)], { type: 'image/jpeg' }))
    })()
    p.catch(() => urls.delete(id)) // try again next time (offline, or the key isn't here yet)
    urls.set(id, p)
  }
  return p
}

/** The diary's own cover picture (an object URL), or null while it loads or if you can't see it. */
export function useOwnCover(book: Book): string | null {
  const [shown, setShown] = useState<{ id: string; url: string } | null>(null)
  const keysReady = useKeys((s) => s.status === 'ready')
  const id = book.own_cover?.id
  useEffect(() => {
    if (!id || !keysReady) return
    let live = true
    coverUrl(book).then(
      (url) => live && setShown({ id, url }),
      () => {},
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the picture, and the key that opens it
  }, [id, keysReady, book.key_version, book.own_cover?.key_version, book.my_key])
  return shown && shown.id === id ? shown.url : null
}

/** Shrink, encrypt and upload a picture, and make it the cover. Returns the updated diary. */
export async function saveOwnCover(book: Book, file: File): Promise<Book> {
  const { publicKey } = useKeys.getState()
  if (!publicKey) throw new Error('This device needs your keys first. Link it to another device.')
  let blob = await shrinkPhoto(file, MAX_SIDE)
  if (blob.size > MAX_BYTES) blob = await shrinkPhoto(file, 1000, 0.75)
  if (blob.size > MAX_BYTES) throw new Error('That picture is too big, even after shrinking it.')

  const current = await ensureBookKey(book)
  const bk = await bookKey(current)
  if (!bk) throw new Error('This diary’s key isn’t on this device.')
  const key = await makeContentKey()
  const sealed = await seal(new Uint8Array(await blob.arrayBuffer()), key, 1)
  const updated = await api<Book>(`/books/${book.id}/own-cover`, {
    method: 'PUT',
    json: {
      key_version: current.key_version,
      book_key: await lockWithKey(key, bk),
      owner_key: await lockForPerson(key, publicKey),
      data: toB64(sealed),
    },
  })
  const { id } = updated.own_cover!
  urls.set(id, Promise.resolve(URL.createObjectURL(blob)))
  void idbSet('stickers', stored(id), sealed).catch(() => {})
  if (book.own_cover) drop(book.own_cover.id)
  return updated
}

export async function removeOwnCover(book: Book): Promise<Book> {
  const updated = await api<Book>(`/books/${book.id}/own-cover`, { method: 'DELETE' })
  if (book.own_cover) drop(book.own_cover.id)
  return updated
}

export const coverNeedsRelock = (book: Book) => !!book.own_cover && book.own_cover.key_version !== book.key_version

/** (Owner) The book key changed: lock the picture's key with the new one, for friends. */
export async function relockOwnCover(book: Book): Promise<void> {
  const bk = await bookKey(book)
  if (!bk) return
  await api(`/books/${book.id}/own-cover/key`, {
    method: 'PUT',
    json: { key_version: book.key_version, book_key: await lockWithKey(await pictureKey(book), bk) },
  })
}

function drop(id: string) {
  void urls.get(id)?.then((u) => setTimeout(() => URL.revokeObjectURL(u), 5000)).catch(() => {}) // may still be on screen
  urls.delete(id)
  void idbDel('stickers', stored(id)).catch(() => {})
}

/** Signing out: forget the opened pictures. (The stored ones go with the stickers.) */
export function forgetOwnCovers() {
  for (const id of [...urls.keys()]) drop(id)
}
