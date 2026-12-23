/**
 * End-to-end encryption, all with the browser's own Web Crypto API (no library).
 *
 * Key hierarchy:
 *   your key pair (RSA-OAEP 3072)       made at sign-up; the private key never leaves your devices
 *     └ book key (AES-GCM 256)         one per book, locked with your public key  -> books.owner_key
 *         └ page key (AES-GCM 256)     one per page, locked with the book key      -> pages.page_key
 *   sharing: the book or page key, locked with the friend's public key            -> shares.shared_key
 *
 * Every Yjs update and snapshot is sealed with its page key before it leaves the browser:
 *   0xE1 | key_version (u32) | iv (12 bytes) | AES-GCM ciphertext
 * The server reads only the first 5 bytes (to refuse data sealed with an old key).
 */

const subtle = globalThis.crypto.subtle

export const PLAIN = 0xe0
export const SEALED = 0xe1
const HEADER = 1 + 4 + 12

// ---------- bytes <-> text ----------
export function toB64(bytes: ArrayBuffer | Uint8Array): string {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let s = ''
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000))
  return btoa(s)
}

export function fromB64(text: string): Uint8Array<ArrayBuffer> {
  const s = atob(text)
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}

export const toB64Url = (b: ArrayBuffer | Uint8Array) => toB64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
export const fromB64Url = (t: string) => fromB64(t.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((t.length + 3) % 4))

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

const random = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n))
const asBuf = (u8: Uint8Array) => u8 as Uint8Array<ArrayBuffer>

// ---------- your key pair ----------
const RSA = { name: 'RSA-OAEP', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }

export async function makeKeyPair(): Promise<CryptoKeyPair> {
  // Extractable, so it can be backed up with the recovery key and handed to a new device.
  return subtle.generateKey(RSA, true, ['wrapKey', 'unwrapKey']) as Promise<CryptoKeyPair>
}

export async function exportPublicKey(key: CryptoKey): Promise<string> {
  return toB64(await subtle.exportKey('spki', key))
}

export async function importPublicKey(spki: string): Promise<CryptoKey> {
  return subtle.importKey('spki', fromB64(spki), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['wrapKey'])
}

export async function exportPrivateKey(key: CryptoKey): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await subtle.exportKey('pkcs8', key))
}

export async function importPrivateKey(pkcs8: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  return subtle.importKey('pkcs8', pkcs8, { name: 'RSA-OAEP', hash: 'SHA-256' }, true, ['unwrapKey'])
}

/** The public half of a private key (so a restored device doesn't need to fetch it). */
export async function publicFromPrivate(priv: CryptoKey): Promise<CryptoKey> {
  const jwk = await subtle.exportKey('jwk', priv)
  return subtle.importKey(
    'jwk',
    { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: jwk.alg, ext: true },
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    true,
    ['wrapKey'],
  )
}

// ---------- book and page keys ----------
export async function makeContentKey(): Promise<CryptoKey> {
  return subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt'])
}

/** Lock a book or page key for someone, with their public key. */
export async function lockForPerson(key: CryptoKey, publicKey: CryptoKey): Promise<string> {
  return toB64(await subtle.wrapKey('raw', key, publicKey, { name: 'RSA-OAEP' }))
}

export async function openWithPrivateKey(locked: string, privateKey: CryptoKey): Promise<CryptoKey> {
  return subtle.unwrapKey('raw', fromB64(locked), privateKey, { name: 'RSA-OAEP' }, { name: 'AES-GCM' }, true, [
    'encrypt',
    'decrypt',
  ])
}

/** Lock a key with another AES key (page key under the book key, or a key inside an invite link). */
export async function lockWithKey(key: CryptoKey, wrapping: CryptoKey): Promise<string> {
  const raw = new Uint8Array(await subtle.exportKey('raw', key))
  const iv = random(12)
  const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, wrapping, raw))
  return toB64(concat(iv, ct))
}

export async function openWithKey(locked: string, wrapping: CryptoKey): Promise<CryptoKey> {
  const data = fromB64(locked)
  const raw = await subtle.decrypt({ name: 'AES-GCM', iv: data.subarray(0, 12) }, wrapping, data.subarray(12))
  return subtle.importKey('raw', raw, { name: 'AES-GCM' }, true, ['encrypt', 'decrypt'])
}

export async function keyFromRaw(raw: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  return subtle.importKey('raw', raw, { name: 'AES-GCM' }, true, ['encrypt', 'decrypt'])
}

// ---------- sealing page data ----------
export async function seal(data: Uint8Array, key: CryptoKey | null, version: number): Promise<Uint8Array<ArrayBuffer>> {
  if (!key || version === 0) return concat(new Uint8Array([PLAIN]), data)
  const iv = random(12)
  const head = new Uint8Array(5)
  head[0] = SEALED
  new DataView(head.buffer).setUint32(1, version)
  // The header is bound to the ciphertext, so the version byte can't be swapped.
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: head }, key, asBuf(data))
  return concat(head, iv, new Uint8Array(ct))
}

export function versionOf(data: Uint8Array): number | 'legacy' {
  if (data[0] === PLAIN) return 0
  if (data[0] === SEALED && data.length > HEADER) return new DataView(data.buffer, data.byteOffset).getUint32(1)
  return 'legacy' // a raw Yjs snapshot from before Milestone 4
}

/** Undo seal(). ``keyFor`` returns the page key for a version (null if we don't have it). */
export async function open(
  data: Uint8Array,
  keyFor: (version: number) => Promise<CryptoKey | null>,
): Promise<Uint8Array<ArrayBuffer>> {
  const v = versionOf(data)
  if (v === 'legacy') return asBuf(data)
  if (v === 0) return asBuf(data.subarray(1))
  const key = await keyFor(v)
  if (!key) throw new Error(`No key for version ${v}`)
  const head = asBuf(data.subarray(0, 5))
  const iv = asBuf(data.subarray(5, HEADER))
  const pt = await subtle.decrypt({ name: 'AES-GCM', iv, additionalData: head }, key, asBuf(data.subarray(HEADER)))
  return new Uint8Array(pt)
}

// ---------- keys of your own, derived from your private key ----------
/**
 * Two keys only you can make, on any of your devices: one locks the keys in your "My stickers"
 * tray, one makes a fingerprint of a picture (so the same picture isn't stored twice). They
 * come from your private key, so a linked or recovered device gets them too.
 */
export async function personalKeys(priv: CryptoKey): Promise<{ lock: CryptoKey; mac: CryptoKey }> {
  const base = await subtle.importKey('raw', await exportPrivateKey(priv), 'HKDF', false, ['deriveKey'])
  const params = (info: string) => ({
    name: 'HKDF',
    hash: 'SHA-256',
    salt: new TextEncoder().encode('omoide-personal-v1'),
    info: new TextEncoder().encode(info),
  })
  const lock = await subtle.deriveKey(params('sticker-tray'), base, { name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ])
  const mac = await subtle.deriveKey(params('sticker-digest'), base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, [
    'sign',
  ])
  return { lock, mac }
}

export async function macHex(key: CryptoKey, data: Uint8Array): Promise<string> {
  const sig = new Uint8Array(await subtle.sign('HMAC', key, asBuf(data)))
  return [...sig].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function rawKey(key: CryptoKey): Promise<string> {
  return toB64(await subtle.exportKey('raw', key))
}

// ---------- recovery key ----------
// 160 random bits, shown as 8 groups of 4 letters/digits (Crockford base32: no I, L, O, U).
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

export function makeRecoveryKey(): string {
  const bytes = random(20)
  let bits = 0
  let value = 0
  let out = ''
  for (const b of bytes) {
    value = (value << 8) | b
    bits += 8
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  return out.match(/.{4}/g)!.join('-')
}

export function parseRecoveryKey(text: string): Uint8Array<ArrayBuffer> | null {
  const clean = text
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
  if (!/^[0-9A-HJKMNP-TV-Z]{32}$/.test(clean)) return null
  const out = new Uint8Array(20)
  let bits = 0
  let value = 0
  let i = 0
  for (const ch of clean) {
    value = (value << 5) | ALPHABET.indexOf(ch)
    bits += 5
    if (bits >= 8) {
      out[i++] = (value >>> (bits - 8)) & 255
      bits -= 8
    }
  }
  return out
}

async function hkdf(secret: Uint8Array<ArrayBuffer>, info: string) {
  const base = await subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey', 'deriveBits'])
  const params = { name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode('omoide-recovery-v1'), info: new TextEncoder().encode(info) }
  return { base, params }
}

/** Two unrelated values from one recovery key: one opens the backup, one proves you have it. */
export async function recoveryKeys(secret: Uint8Array<ArrayBuffer>): Promise<{ backupKey: CryptoKey; proof: string }> {
  const a = await hkdf(secret, 'backup')
  const backupKey = await subtle.deriveKey(a.params, a.base, { name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ])
  const b = await hkdf(secret, 'proof')
  const bits = new Uint8Array(await subtle.deriveBits(b.params, b.base, 256))
  return { backupKey, proof: [...bits].map((x) => x.toString(16).padStart(2, '0')).join('') }
}

export async function backUpPrivateKey(priv: CryptoKey, backupKey: CryptoKey): Promise<string> {
  const iv = random(12)
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv }, backupKey, await exportPrivateKey(priv))
  return toB64(concat(iv, new Uint8Array(ct)))
}

export async function restorePrivateKey(backup: string, backupKey: CryptoKey): Promise<CryptoKey> {
  const data = fromB64(backup)
  const pkcs8 = await subtle.decrypt({ name: 'AES-GCM', iv: data.subarray(0, 12) }, backupKey, data.subarray(12))
  return importPrivateKey(new Uint8Array(pkcs8))
}

// ---------- linking a new device (ECDH, one-time keys) ----------
const ECDH = { name: 'ECDH', namedCurve: 'P-256' }

export async function makeLinkKeys(): Promise<{ pair: CryptoKeyPair; publicRaw: string }> {
  const pair = (await subtle.generateKey(ECDH, false, ['deriveKey'])) as CryptoKeyPair
  return { pair, publicRaw: toB64Url(await subtle.exportKey('raw', pair.publicKey)) }
}

async function linkSecret(myPrivate: CryptoKey, theirPublicRaw: string): Promise<CryptoKey> {
  const theirs = await subtle.importKey('raw', fromB64Url(theirPublicRaw), ECDH, false, [])
  return subtle.deriveKey({ name: 'ECDH', public: theirs }, myPrivate, { name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ])
}

/** Old device: encrypt the private key for the new device whose public key was in the QR code. */
export async function sendPrivateKey(priv: CryptoKey, newDevicePublic: string): Promise<string> {
  const mine = await makeLinkKeys()
  const secret = await linkSecret(mine.pair.privateKey, newDevicePublic)
  const iv = random(12)
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv }, secret, await exportPrivateKey(priv))
  return JSON.stringify({ epk: mine.publicRaw, iv: toB64(iv), ct: toB64(ct) })
}

/** New device: open what the old device sent. */
export async function receivePrivateKey(payload: string, myLinkPrivate: CryptoKey): Promise<CryptoKey> {
  const { epk, iv, ct } = JSON.parse(payload) as { epk: string; iv: string; ct: string }
  const secret = await linkSecret(myLinkPrivate, epk)
  const pkcs8 = await subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv) }, secret, fromB64(ct))
  return importPrivateKey(new Uint8Array(pkcs8))
}

/** A short code both screens show, so you can check you linked the right device. */
export async function fingerprint(text: string): Promise<string> {
  const h = new Uint8Array(await subtle.digest('SHA-256', new TextEncoder().encode(text)))
  return [...h.subarray(0, 3)].map((b) => b.toString().padStart(3, '0')).join(' ')
}
