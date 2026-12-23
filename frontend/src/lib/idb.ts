/**
 * A tiny key-value wrapper over IndexedDB (no library).
 *
 * Stores:
 *   keys   your private key, per account (a CryptoKey: IndexedDB can hold it as-is)
 *   sync   per page: the last update number we have, and edits not yet confirmed by the server
 *   local  things kept only on this device (your own background picture)
 *   stickers  sticker pictures as downloaded: still encrypted, so they open offline
 *   ai     per page: its mood and search index (made on this device, never sent anywhere)
 *
 * The page text itself lives in y-indexeddb's own databases (one per page).
 */

const DB_NAME = 'omoide'
const STORES = ['keys', 'sync', 'local', 'stickers', 'ai'] as const
type Store = (typeof STORES)[number]

let dbPromise: Promise<IDBDatabase> | null = null

function db(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 4)
      req.onupgradeneeded = () => {
        for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s)
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  }
  return dbPromise
}

function run<T>(store: Store, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const tx = d.transaction(store, mode)
        const req = fn(tx.objectStore(store))
        tx.oncomplete = () => resolve(req.result as T)
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error)
      }),
  )
}

export const idbGet = <T>(store: Store, key: string) => run<T | undefined>(store, 'readonly', (s) => s.get(key))
export const idbSet = (store: Store, key: string, value: unknown) => run<void>(store, 'readwrite', (s) => s.put(value, key))
export const idbDel = (store: Store, key: string) => run<void>(store, 'readwrite', (s) => s.delete(key))
export const idbAll = <T>(store: Store) => run<T[]>(store, 'readonly', (s) => s.getAll())
export const idbClear = (store: Store) => run<void>(store, 'readwrite', (s) => s.clear())

export function idbAvailable(): boolean {
  return typeof indexedDB !== 'undefined'
}
