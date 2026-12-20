import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import {
  backUpPrivateKey,
  exportPublicKey,
  fingerprint,
  importPublicKey,
  lockForPerson,
  lockWithKey,
  makeContentKey,
  makeKeyPair,
  makeLinkKeys,
  makeRecoveryKey,
  open,
  openWithKey,
  openWithPrivateKey,
  parseRecoveryKey,
  receivePrivateKey,
  recoveryKeys,
  restorePrivateKey,
  seal,
  sendPrivateKey,
  versionOf,
} from './crypto'

const text = (s: string) => new TextEncoder().encode(s)

describe('sealing page data', () => {
  it('round-trips a Yjs update and hides the content', async () => {
    const doc = new Y.Doc()
    doc.getText('body').insert(0, 'Dear diary, today I met Rahul')
    const update = Y.encodeStateAsUpdate(doc)
    const key = await makeContentKey()

    const sealed = await seal(update, key, 3)
    expect(sealed[0]).toBe(0xe1)
    expect(versionOf(sealed)).toBe(3)
    expect(new TextDecoder().decode(sealed)).not.toContain('Rahul')

    const back = await open(sealed, async (v) => (v === 3 ? key : null))
    const copy = new Y.Doc()
    Y.applyUpdate(copy, back)
    expect(copy.getText('body').toString()).toBe('Dear diary, today I met Rahul')
  })

  it('refuses tampering, including a swapped key version', async () => {
    const key = await makeContentKey()
    const sealed = await seal(text('secret'), key, 1)
    const flipped = sealed.slice()
    flipped[flipped.length - 1] ^= 1
    await expect(open(flipped, async () => key)).rejects.toThrow()
    const relabeled = sealed.slice()
    relabeled[4] = 2 // claim version 2, same ciphertext
    await expect(open(relabeled, async () => key)).rejects.toThrow()
  })

  it('reads plaintext and pre-encryption snapshots', async () => {
    const plain = await seal(text('hi'), null, 0)
    expect(plain[0]).toBe(0xe0)
    expect(new TextDecoder().decode(await open(plain, async () => null))).toBe('hi')
    const legacy = new Uint8Array([1, 2, 3])
    expect(versionOf(legacy)).toBe('legacy')
    expect(await open(legacy, async () => null)).toEqual(legacy)
  })
})

describe('keys', () => {
  it('locks a book key for a friend that only their private key opens', async () => {
    const friend = await makeKeyPair()
    const stranger = await makeKeyPair()
    const bookKey = await makeContentKey()
    const published = await importPublicKey(await exportPublicKey(friend.publicKey))
    const locked = await lockForPerson(bookKey, published)

    const opened = await openWithPrivateKey(locked, friend.privateKey)
    const sealed = await seal(text('shared page'), bookKey, 1)
    expect(new TextDecoder().decode(await open(sealed, async () => opened))).toBe('shared page')
    await expect(openWithPrivateKey(locked, stranger.privateKey)).rejects.toThrow()
  }, 30_000)

  it('locks a page key under a book key', async () => {
    const book = await makeContentKey()
    const page = await makeContentKey()
    const opened = await openWithKey(await lockWithKey(page, book), book)
    const sealed = await seal(text('x'), page, 1)
    expect(new TextDecoder().decode(await open(sealed, async () => opened))).toBe('x')
  })
})

describe('recovery key', () => {
  it('formats, parses (forgiving typos) and opens the backup', async () => {
    const rk = makeRecoveryKey()
    expect(rk).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/)
    const secret = parseRecoveryKey(rk)!
    expect(parseRecoveryKey(rk.toLowerCase().replace(/-/g, ' '))).toEqual(secret)
    expect(parseRecoveryKey('not a key')).toBeNull()

    const pair = await makeKeyPair()
    const { backupKey, proof } = await recoveryKeys(secret)
    expect(proof).toMatch(/^[0-9a-f]{64}$/)
    const backup = await backUpPrivateKey(pair.privateKey, backupKey)
    const restored = await restorePrivateKey(backup, (await recoveryKeys(secret)).backupKey)
    const bookKey = await makeContentKey()
    expect(await openWithPrivateKey(await lockForPerson(bookKey, pair.publicKey), restored)).toBeTruthy()

    // A different recovery key opens nothing.
    const other = await recoveryKeys(parseRecoveryKey(makeRecoveryKey())!)
    await expect(restorePrivateKey(backup, other.backupKey)).rejects.toThrow()
    expect(other.proof).not.toBe(proof)
  }, 30_000)
})

describe('linking a new device', () => {
  it('moves the private key between devices through ciphertext only', async () => {
    const old = await makeKeyPair()
    const fresh = await makeLinkKeys() // shown in the QR code
    const payload = await sendPrivateKey(old.privateKey, fresh.publicRaw)
    expect(payload).not.toContain('PRIVATE')
    const received = await receivePrivateKey(payload, fresh.pair.privateKey)

    const bookKey = await makeContentKey()
    expect(await openWithPrivateKey(await lockForPerson(bookKey, old.publicKey), received)).toBeTruthy()
    // Someone else's one-time key can't open it.
    const eve = await makeLinkKeys()
    await expect(receivePrivateKey(payload, eve.pair.privateKey)).rejects.toThrow()
    expect(await fingerprint(fresh.publicRaw)).toMatch(/^\d{3} \d{3} \d{3}$/)
  }, 30_000)
})
