/**
 * Your keys on this device, and the book / page keys they open.
 *
 * The private key lives in IndexedDB on each of your devices (never on the server in a
 * readable form). Book and page keys are opened on demand and kept in memory only.
 */
import { create } from 'zustand'
import { api, type Book, type Me, type Page } from './api'
import {
  backUpPrivateKey,
  exportPublicKey,
  importPublicKey,
  lockForPerson,
  lockWithKey,
  makeContentKey,
  makeKeyPair,
  makeRecoveryKey,
  openWithKey,
  openWithPrivateKey,
  parseRecoveryKey,
  publicFromPrivate,
  recoveryKeys,
} from './crypto'
import { idbClear, idbGet, idbSet } from './idb'

/**
 * loading  reading this device's key store
 * ready    this device holds your private key
 * missing  your account has keys, but not on this device (link it, or use the recovery key)
 * none     your account has no keys yet (made before encryption existed)
 */
export type KeyStatus = 'loading' | 'ready' | 'missing' | 'none'

interface KeysState {
  status: KeyStatus
  userId: string | null
  privateKey: CryptoKey | null
  publicKey: CryptoKey | null
}

export const useKeys = create<KeysState>()(() => ({ status: 'loading', userId: null, privateKey: null, publicKey: null }))

const bookKeys = new Map<string, Promise<CryptoKey | null>>()
const pageKeys = new Map<string, Promise<CryptoKey | null>>()

/** Check this device's key store for the signed-in account. */
export async function loadKeys(me: Me): Promise<void> {
  const s = useKeys.getState()
  if (s.userId === me.id && s.status === 'ready') return
  const priv = await idbGet<CryptoKey>('keys', me.id).catch(() => undefined)
  if (priv) {
    useKeys.setState({ status: 'ready', userId: me.id, privateKey: priv, publicKey: await publicFromPrivate(priv) })
  } else {
    useKeys.setState({ status: me.has_keys ? 'missing' : 'none', userId: me.id, privateKey: null, publicKey: null })
  }
}

/** Keep the private key on this device (after sign-up, recovery or linking). */
export async function storeKeys(userId: string, priv: CryptoKey): Promise<void> {
  await idbSet('keys', userId, priv)
  useKeys.setState({ status: 'ready', userId, privateKey: priv, publicKey: await publicFromPrivate(priv) })
}

export async function forgetKeys(): Promise<void> {
  bookKeys.clear()
  pageKeys.clear()
  useKeys.setState({ status: 'loading', userId: null, privateKey: null, publicKey: null })
  await idbClear('keys').catch(() => {})
}

export interface NewKeys {
  privateKey: CryptoKey
  recoveryKey: string
  body: { public_key: string; key_backup: string; recovery_proof: string }
}

/** A new key pair and recovery key. The recovery key is shown once and never sent anywhere. */
export async function makeAccountKeys(): Promise<NewKeys> {
  const pair = await makeKeyPair()
  const recoveryKey = makeRecoveryKey()
  const { backupKey, proof } = await recoveryKeys(parseRecoveryKey(recoveryKey)!)
  return {
    privateKey: pair.privateKey,
    recoveryKey,
    body: {
      public_key: await exportPublicKey(pair.publicKey),
      key_backup: await backUpPrivateKey(pair.privateKey, backupKey),
      recovery_proof: proof,
    },
  }
}

/** A new recovery key for the private key you already have. */
export async function makeNewRecovery(priv: CryptoKey) {
  const recoveryKey = makeRecoveryKey()
  const { backupKey, proof } = await recoveryKeys(parseRecoveryKey(recoveryKey)!)
  return { recoveryKey, key_backup: await backUpPrivateKey(priv, backupKey), recovery_proof: proof }
}

// ---------- book and page keys ----------
function requirePrivate(): CryptoKey | null {
  return useKeys.getState().privateKey
}

/** The book key, if you hold it (owner, or a whole-book share). */
export function bookKey(book: Pick<Book, 'id' | 'key_version' | 'my_key'>): Promise<CryptoKey | null> {
  const priv = requirePrivate()
  if (!priv || !book.my_key || book.key_version === 0) return Promise.resolve(null)
  const id = `${book.id}:${book.key_version}:${book.my_key.slice(0, 16)}`
  let p = bookKeys.get(id)
  if (!p) {
    p = openWithPrivateKey(book.my_key, priv).catch(() => null)
    bookKeys.set(id, p)
  }
  return p
}

/** The page key for the page's current version. */
export function pageKey(page: Page, book: Book | undefined): Promise<CryptoKey | null> {
  if (page.key_version === 0) return Promise.resolve(null)
  const id = `${page.id}:${page.key_version}`
  let p = pageKeys.get(id)
  if (!p) {
    p = (async () => {
      const priv = requirePrivate()
      if (page.my_key && priv) return openWithPrivateKey(page.my_key, priv) // a page share
      if (!page.page_key || !book) return null
      const bk = await bookKey(book)
      return bk ? openWithKey(page.page_key, bk) : null
    })().catch(() => null)
    p.then((k) => k === null && pageKeys.delete(id)) // don't cache a miss: the key may arrive later
    pageKeys.set(id, p)
  }
  return p
}

export function rememberPageKey(pageId: string, version: number, key: CryptoKey) {
  pageKeys.set(`${pageId}:${version}`, Promise.resolve(key))
}

/** The owner's first book key (books from before Milestone 4). */
export async function ensureBookKey(book: Book): Promise<Book> {
  if (book.role !== 'owner' || book.key_version > 0) return book
  const { publicKey } = useKeys.getState()
  if (!publicKey) return book
  const key = await makeContentKey()
  const updated = await api<Book>(`/books/${book.id}/key`, {
    method: 'PUT',
    json: { owner_key: await lockForPerson(key, publicKey) },
  })
  bookKeys.set(`${updated.id}:${updated.key_version}:${updated.my_key!.slice(0, 16)}`, Promise.resolve(key))
  return updated
}

/** A locked owner key for a brand-new book, so it starts encrypted. */
export async function newBookKey(): Promise<string | undefined> {
  const { publicKey } = useKeys.getState()
  if (!publicKey) return undefined
  return lockForPerson(await makeContentKey(), publicKey)
}

/** New page keys (locked with the book key), so new pages start encrypted. */
export async function newPageKeys(book: Book | undefined, n: number): Promise<string[] | undefined> {
  if (!book || book.key_version === 0) return undefined
  const bk = await bookKey(book)
  if (!bk) return undefined
  return Promise.all(Array.from({ length: n }, async () => lockWithKey(await makeContentKey(), bk)))
}

export async function lockForFriend(key: CryptoKey, friendPublicKey: string): Promise<string> {
  return lockForPerson(key, await importPublicKey(friendPublicKey))
}
