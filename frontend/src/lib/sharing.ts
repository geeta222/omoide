/**
 * Sharing with end-to-end encryption.
 *
 * Invite links: the owner's browser makes a random secret, locks the book (or page) key with
 * it, and puts the secret in the link's #fragment. Browsers never send the fragment to a
 * server, so the server stores a locked key it can't open. The friend's browser opens it
 * with the fragment and re-locks it with the friend's own public key.
 *
 * Key changes: when a friend is removed, they still know the old keys. The owner's browser
 * makes new ones and re-encrypts the page (or every page of the book) from scratch.
 */
import * as Y from 'yjs'
import { api, request, type Book, type InvitePreview, type Page, type Share } from './api'
import {
  fromB64Url,
  keyFromRaw,
  lockForPerson,
  lockWithKey,
  makeContentKey,
  open,
  openWithKey,
  seal,
  toB64,
  toB64Url,
} from './crypto'
import { bookKey, ensureBookKey, lockForFriend, pageKey, rememberPageKey, useKeys } from './keys'
import { coverNeedsRelock, relockOwnCover } from './ownCover'

// ---------- invite links ----------
export async function makeInvite(
  book: Book,
  page: Page | null,
  opts: { access: 'read' | 'write'; expires_hours: number },
): Promise<string> {
  const key = page ? await pageKey(page, book) : await bookKey(book)
  const secretRaw = globalThis.crypto.getRandomValues(new Uint8Array(32))
  let wrapped: string | undefined
  if (key) wrapped = await lockWithKey(key, await keyFromRaw(secretRaw))
  const invite = await api<{ token: string }>(`/books/${book.id}/invites`, {
    method: 'POST',
    json: {
      ...opts,
      page_id: page?.id ?? null,
      wrapped_key: wrapped ?? null,
      key_version: page ? page.key_version : book.key_version,
    },
  })
  const fragment = wrapped ? `#k=${toB64Url(secretRaw)}` : ''
  return `${window.location.origin}/invite/${invite.token}${fragment}`
}

/** The friend's copy of the key, from the invite and the secret in the link. */
export async function keyForMe(preview: InvitePreview, fragment: string): Promise<string | null> {
  if (!preview.wrapped_key) return null
  const secret = new URLSearchParams(fragment.replace(/^#/, '')).get('k')
  if (!secret) throw new Error('This link is missing its last part (after the #). Ask for the whole link again.')
  const { publicKey } = useKeys.getState()
  if (!publicKey) throw new Error('Set up this device first, so the diary’s key can be kept safe.')
  let key: CryptoKey
  try {
    key = await openWithKey(preview.wrapped_key, await keyFromRaw(fromB64Url(secret)))
  } catch {
    throw new Error('This link’s last part (after the #) doesn’t match. Ask for the whole link again.')
  }
  return lockForPerson(key, publicKey)
}

// ---------- rebuilding a page from the server (to re-encrypt it) ----------
interface FullState {
  state: Uint8Array
  coversSeq: number
}

/** Snapshot + every update after it, opened with the current key. Retries if it changed meanwhile. */
async function fullState(page: Page, oldKey: CryptoKey | null): Promise<FullState> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const snapRes = await request(`/pages/${page.id}/snapshot`)
    const snapSeq = Number(snapRes.headers.get('X-Snapshot-Seq') ?? 0)
    const snapshot = snapRes.status === 204 ? null : new Uint8Array(await snapRes.arrayBuffer())
    const updRes = await request(`/pages/${page.id}/updates?after=${snapSeq}`)
    const lastSeq = Number(updRes.headers.get('X-Last-Seq') ?? 0)
    const body = new Uint8Array(await updRes.arrayBuffer())

    const updates: Uint8Array[] = []
    const view = new DataView(body.buffer, body.byteOffset)
    let at = 0
    let expect = snapSeq + 1
    let gap = false
    while (at < body.length) {
      const seq = Number(view.getBigUint64(at))
      const n = view.getUint32(at + 8)
      if (seq !== expect++) gap = true
      updates.push(body.subarray(at + 12, at + 12 + n))
      at += 12 + n
    }
    if (gap || expect - 1 !== lastSeq) continue // someone saved a snapshot between our two reads

    const keyFor = async (v: number) => (v === page.key_version ? oldKey : null)
    const doc = new Y.Doc()
    if (snapshot) Y.applyUpdate(doc, await open(snapshot, keyFor))
    for (const u of updates) Y.applyUpdate(doc, await open(u, keyFor))
    const state = Y.encodeStateAsUpdate(doc)
    doc.destroy()
    return { state, coversSeq: lastSeq }
  }
  throw new Error('The page kept changing. Try again in a moment.')
}

async function pageRekeyBody(page: Page, book: Book, newBookKey: CryptoKey, pageShares: Share[]) {
  const oldKey = await pageKey(page, book)
  if (page.key_version > 0 && !oldKey) throw new Error('Missing the current page key')
  const { state, coversSeq } = await fullState(page, oldKey)
  const newKey = await makeContentKey()
  const version = page.key_version + 1
  const shares: Record<string, string | null> = {}
  for (const s of pageShares) shares[s.id] = s.user.public_key ? await lockForFriend(newKey, s.user.public_key) : null
  return {
    newKey,
    version,
    body: {
      key_version: version,
      page_key: await lockWithKey(newKey, newBookKey),
      snapshot: toB64(await seal(state, newKey, version)),
      covers_seq: coversSeq,
      shares,
    },
  }
}

/** Encrypt a page for the first time, or give it a fresh key after a friend left it. */
export async function rekeyPage(page: Page, book: Book, shares: Share[]): Promise<void> {
  const bk = await bookKey(book)
  if (!bk) throw new Error('Missing the book key')
  const { newKey, version, body } = await pageRekeyBody(
    page,
    book,
    bk,
    shares.filter((s) => s.page_id === page.id),
  )
  await api(`/pages/${page.id}/rekey`, { method: 'POST', json: body, bookId: book.id })
  rememberPageKey(page.id, version, newKey)
}

/** A whole-book share was removed: new book key, new keys for every page. */
export async function rotateBook(book: Book, pages: Page[], shares: Share[]): Promise<void> {
  const { publicKey } = useKeys.getState()
  if (!publicKey) throw new Error('No keys on this device')
  const newBookKey = await makeContentKey()
  const remembered: [string, number, CryptoKey][] = []
  const pageBodies: Record<string, unknown> = {}
  for (const page of pages) {
    const { newKey, version, body } = await pageRekeyBody(
      page,
      book,
      newBookKey,
      shares.filter((s) => s.page_id === page.id),
    )
    pageBodies[page.id] = body
    remembered.push([page.id, version, newKey])
  }
  const wholeShares: Record<string, string | null> = {}
  for (const s of shares.filter((x) => x.page_id === null)) {
    wholeShares[s.id] = s.user.public_key ? await lockForFriend(newBookKey, s.user.public_key) : null
  }
  await api(`/books/${book.id}/rekey`, {
    method: 'POST',
    bookId: book.id,
    json: {
      key_version: book.key_version + 1,
      owner_key: await lockForPerson(newBookKey, publicKey),
      shares: wholeShares,
      pages: pageBodies,
    },
  })
  for (const [id, v, k] of remembered) rememberPageKey(id, v, k)
}

/**
 * The owner's housekeeping when a diary opens (runs quietly in the background):
 * 1. books and pages from before Milestone 4 get their first keys (encrypted from now on);
 * 2. if a friend was removed, change the keys they knew;
 * 3. friends shared with before encryption (or before they had keys) get their copy.
 * Returns true if anything changed (so the caller reloads the book and pages).
 */
export async function ownerUpkeep(
  book: Book,
  pages: Page[],
  reload: () => Promise<{ book: Book; pages: Page[] }>,
): Promise<boolean> {
  if (book.role !== 'owner' || useKeys.getState().status !== 'ready') return false
  let changed = false
  if (book.key_version === 0) {
    await ensureBookKey(book)
    ;({ book, pages } = await reload())
    changed = true
  }
  let shares = await api<Share[]>(`/books/${book.id}/shares`)

  if (book.needs_rekey) {
    await rotateBook(book, pages, shares)
    ;({ book, pages } = await reload())
    shares = await api<Share[]>(`/books/${book.id}/shares`)
    changed = true
  }
  for (const page of pages) {
    if (page.key_version === 0 || page.needs_rekey) {
      await rekeyPage(page, book, shares)
      changed = true
    }
  }
  if (coverNeedsRelock(book)) {
    await relockOwnCover(book)
    changed = true
  }
  if (changed) ({ book, pages } = await reload())

  for (const s of shares) {
    if (s.has_key || !s.user.public_key) continue
    const key = s.page_id ? await pageKeyById(s.page_id, pages, book) : await bookKey(book)
    if (!key) continue
    await api(`/shares/${s.id}/key`, { method: 'PUT', json: { shared_key: await lockForFriend(key, s.user.public_key) } })
    changed = true
  }
  return changed
}

async function pageKeyById(id: string, pages: Page[], book: Book) {
  const page = pages.find((p) => p.id === id)
  return page ? pageKey(page, book) : null
}
