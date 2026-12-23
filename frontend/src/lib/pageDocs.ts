/**
 * One Yjs document per diary page, kept outside React.
 *
 * Why outside React? The flip book remounts its pages when pages are added. Keeping the
 * docs here means a remount just re-binds the editor: no reload, no lost keystrokes.
 *
 * Each page has:
 * - a Y.Doc (the text) and an Awareness (who's here, where their cursor is),
 * - a local copy in IndexedDB (y-indexeddb), so it opens and takes writing offline,
 * - a PageRelay: the live connection that sends and receives sealed updates.
 *
 * Only pages near the open spread keep a live connection. The rest disconnect after a short
 * pause and catch up (only what they missed) when you turn back to them.
 */
import { IndexeddbPersistence } from 'y-indexeddb'
import { Awareness } from 'y-protocols/awareness'
import * as Y from 'yjs'
import { useAuth } from '../store/auth'
import { useLocks } from '../store/locks'
import type { Book, Page, Role } from './api'
import { idbDel, idbGet, idbSet } from './idb'
import { pageKey } from './keys'
import { PageRelay } from './relay'

export type SyncStatus = 'saved' | 'saving' | 'offline' | 'connecting'

export interface PageDocEntry {
  doc: Y.Doc
  awareness: Awareness
  /** loading: nothing to show yet. error: can't be opened (see `error`). */
  status: 'loading' | 'error' | 'ready'
  error?: string
  sync: SyncStatus
  /** Your role on this page (from the server, live: it changes if the owner changes it). */
  role: Role | null
  /** Writing on this page is kept on this device too (not for locked diaries). */
  local: boolean
  closed?: 'revoked' | 'gone' | 'locked'
}

export interface PageContext {
  page: Page
  book: Book
}

interface Internal {
  pageId: string
  doc: Y.Doc
  awareness: Awareness
  relay: PageRelay
  persistence: IndexeddbPersistence | null
  status: PageDocEntry['status']
  error?: string
  role: Role | null
  closed?: PageDocEntry['closed']
  localLoaded: boolean
  idleTimer?: ReturnType<typeof setTimeout>
  offlineTimer?: ReturnType<typeof setTimeout>
  bookId?: string
}

const entries = new Map<string, Internal>()
const listeners = new Map<string, Set<() => void>>()
const snapshots = new Map<string, PageDocEntry>()
const anyListeners = new Set<() => void>()
let near = new Set<string>()

let resolver: (pageId: string) => Promise<PageContext | null> = async () => null
let refresher: (bookId: string) => Promise<void> = async () => {}
let localUser: { id: string; name: string; color: string } | null = null

/** How pageDocs finds a page's row and its book (from the query cache). */
export function setPageResolver(fn: typeof resolver, refresh: typeof refresher) {
  resolver = fn
  refresher = refresh
}

/** You, as others see you: name and colour on your cursor and your writing. */
export function setLocalUser(user: { id: string; name: string }) {
  localUser = { ...user, color: colorFor(user.id) }
  for (const e of entries.values()) e.awareness.setLocalStateField('user', localUser)
}

export function getLocalUser() {
  return localUser
}

/** A soft, readable colour per person, the same on every device (hex: the cursor plugin needs it). */
export function colorFor(id: string): string {
  let h = 0
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return hslToHex(h % 360, 0.65, 0.48)
}

function hslToHex(h: number, s: number, l: number): string {
  const k = (n: number) => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return `#${[0, 8, 4].map((n) => Math.round(f(n) * 255).toString(16).padStart(2, '0')).join('')}`
}

const LOCAL_DB = (pageId: string) => `omoide-page-${pageId}`

function syncOf(e: Internal): SyncStatus {
  const r = e.relay
  if (r.state === 'online') return r.unsent ? 'saving' : 'saved'
  if (r.state === 'connecting' && !navigator.onLine) return 'offline'
  return r.state === 'connecting' ? 'connecting' : 'offline'
}

function notify(e: Internal) {
  snapshots.set(e.pageId, {
    doc: e.doc,
    awareness: e.awareness,
    status: e.status,
    error: e.error,
    sync: syncOf(e),
    role: e.role,
    local: !!e.persistence,
    closed: e.closed,
  })
  listeners.get(e.pageId)?.forEach((l) => l())
  anyListeners.forEach((l) => l())
}

function becomeReady(e: Internal) {
  if (e.status === 'ready') return
  e.status = 'ready'
  e.error = undefined
  clearTimeout(e.offlineTimer)
  notify(e)
}

function fail(e: Internal, message: string) {
  e.status = 'error'
  e.error = message
  notify(e)
}

async function contextFor(e: Internal) {
  const ctx = await resolver(e.pageId)
  if (!ctx) throw new Error('page not loaded')
  e.bookId = ctx.book.id
  return ctx
}

function create(pageId: string): Internal {
  const doc = new Y.Doc()
  const awareness = new Awareness(doc)
  if (localUser) awareness.setLocalStateField('user', localUser)
  const e = { pageId, doc, awareness, persistence: null, status: 'loading', role: null, localLoaded: false } as Omit<
    Internal,
    'relay'
  > as Internal

  e.relay = new PageRelay(pageId, doc, awareness, {
    context: async () => {
      const { page, book } = await contextFor(e)
      const token = useAuth.getState().token
      if (!token) throw new Error('signed out')
      return {
        token,
        unlock: book.locked ? useLocks.getState().tokens[book.id] : undefined,
        keyVersion: page.key_version,
        keyFor: async (v) => (v === page.key_version ? pageKey(page, book) : null),
      }
    },
    refresh: async () => {
      if (e.bookId) await refresher(e.bookId)
    },
    onChange: () => {
      if (e.relay.everSynced) becomeReady(e)
      notify(e)
    },
    onRole: (role) => {
      e.role = role
      notify(e)
    },
    onClosed: (why) => {
      if (why === 'logged-out') {
        useAuth.getState().logout()
        return
      }
      if (why === 'locked') {
        if (e.bookId) useLocks.getState().forget(e.bookId)
        e.closed = 'locked'
        notify(e)
        return
      }
      e.closed = why
      fail(e, why === 'revoked' ? 'You no longer have access to this page.' : 'This page was thrown away.')
      if (e.bookId) void refresher(e.bookId)
    },
    persist: (since, pending) => {
      if (!e.persistence) return
      void idbSet('sync', pageId, { since, pending }).catch(() => {})
    },
  })
  return e
}

async function start(e: Internal) {
  let ctx: PageContext
  try {
    ctx = await contextFor(e)
  } catch {
    return fail(e, 'Could not open this page')
  }
  const { page, book } = ctx
  e.role = page.role

  if (page.key_version > 0 && !(await pageKey(page, book))) {
    return fail(e, 'This page is encrypted with a key this device doesn’t have.')
  }

  // Locked diaries stay off the disk: a lock code wouldn't mean much if the text sat in IndexedDB.
  if (!book.locked && typeof indexedDB !== 'undefined') {
    try {
      e.persistence = new IndexeddbPersistence(LOCAL_DB(e.pageId), e.doc)
      await e.persistence.whenSynced
      const saved = await idbGet<{ since: number; pending: Uint8Array | null }>('sync', e.pageId)
      const hasText = Y.encodeStateVector(e.doc).length > 1 // an empty doc encodes as [0]
      if (hasText) {
        e.localLoaded = true
        // `since` only means something if the text it describes is really here.
        if (saved) e.relay.restore(saved.since, saved.pending)
        becomeReady(e)
      }
    } catch {
      e.persistence = null // private browsing etc.: carry on online only
    }
  }

  if (near.has(e.pageId)) e.relay.connect()
  // Offline, and nothing saved on this device yet: say so instead of spinning forever.
  e.offlineTimer = setTimeout(() => {
    if (e.status === 'loading') {
      // Still loading (and still trying): explain why meanwhile.
      e.error = navigator.onLine
        ? 'Still trying to reach the server…'
        : 'You’re offline, and this page isn’t saved on this device yet.'
      notify(e)
    }
  }, 6000)
  notify(e)
}

/** Pages open in memory right now. */
export function openPageIds(): string[] {
  return [...entries.keys()]
}

/** A page's row and its book, from the query cache (null if not loaded). */
export function contextOf(pageId: string): Promise<PageContext | null> {
  return resolver(pageId).catch(() => null)
}

/**
 * Open a page just to read it (the mood index reads pages you haven't opened on this device).
 * Connects even though the page isn't on screen; resolves once it's ready, or null.
 */
export async function openToRead(pageId: string, timeoutMs = 20000): Promise<Y.Doc | null> {
  getPageDoc(pageId)
  const e = entries.get(pageId)!
  if (!e.closed) e.relay.connect()
  const deadline = Date.now() + timeoutMs
  while (e.status === 'loading' && Date.now() < deadline) await new Promise((r) => setTimeout(r, 150))
  return e.status === 'ready' ? e.doc : null
}

/** Let go of a page opened only to read it (unless it's on screen now). */
export function closeReader(pageId: string) {
  const e = entries.get(pageId)
  if (e && !near.has(pageId) && !e.relay.unsent) dropPageDoc(pageId)
}

/** Get (or create and start loading) the Y.Doc for a page. */
export function getPageDoc(pageId: string): PageDocEntry {
  let e = entries.get(pageId)
  if (!e) {
    e = create(pageId)
    entries.set(pageId, e)
    notify(e)
    void start(e)
  }
  return snapshots.get(pageId)!
}

export function retryLoad(pageId: string) {
  const e = entries.get(pageId)
  if (e && e.status === 'error' && !e.closed) {
    e.status = 'loading'
    notify(e)
    void start(e)
  }
}

export function subscribe(pageId: string, fn: () => void): () => void {
  let set = listeners.get(pageId)
  if (!set) listeners.set(pageId, (set = new Set()))
  set.add(fn)
  return () => set.delete(fn)
}

export function subscribeAll(fn: () => void): () => void {
  anyListeners.add(fn)
  return () => anyListeners.delete(fn)
}

export function peekPageDoc(pageId: string): PageDocEntry | undefined {
  return snapshots.get(pageId)
}

/**
 * The pages on screen (and the ones either side). They stay connected; the others let go
 * after a short pause, unless they still have edits to send.
 */
export function setNearPages(ids: string[]) {
  near = new Set(ids)
  for (const e of entries.values()) {
    if (near.has(e.pageId)) {
      clearTimeout(e.idleTimer)
      if (!e.closed) e.relay.connect()
    } else {
      clearTimeout(e.idleTimer)
      const letGo = () => {
        if (near.has(e.pageId)) return
        if (e.relay.unsent) e.idleTimer = setTimeout(letGo, 2000)
        else e.relay.disconnect()
      }
      e.idleTimer = setTimeout(letGo, 8000)
    }
  }
}

/** Send everything unsent and save snapshots (closing the book). Waits up to a few seconds. */
export async function flushAll(): Promise<void> {
  const busy = [...entries.values()].filter((e) => e.relay.unsent && !e.closed)
  busy.forEach((e) => e.relay.connect())
  const deadline = Date.now() + 4000
  while (busy.some((e) => e.relay.unsent) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100))
  await Promise.all([...entries.values()].map((e) => e.relay.compact(true)))
}

/** Writing that exists only in this tab's memory (not sent, and not kept on this device). */
export function hasUnsaved(): boolean {
  for (const e of entries.values()) if (e.relay.unsent && !e.persistence) return true
  return false
}

/** Forget a page in memory. `wipe` also deletes this device's copy (page deleted, sign out). */
export function dropPageDoc(pageId: string, wipe = false) {
  const e = entries.get(pageId)
  if (!e) {
    if (wipe) void wipeLocal(pageId)
    return
  }
  clearTimeout(e.idleTimer)
  clearTimeout(e.offlineTimer)
  e.relay.destroy()
  e.awareness.destroy()
  const persistence = e.persistence
  if (persistence) void (wipe ? persistence.clearData() : persistence.destroy()).catch(() => {})
  if (wipe) void idbDel('sync', pageId).catch(() => {})
  e.doc.destroy()
  entries.delete(pageId)
  snapshots.delete(pageId)
}

async function wipeLocal(pageId: string) {
  await new Promise((r) => {
    const req = indexedDB.deleteDatabase(LOCAL_DB(pageId))
    req.onsuccess = req.onerror = req.onblocked = r
  })
  await idbDel('sync', pageId).catch(() => {})
}

/** Forget everything in memory. With `wipe` (sign out) also delete every page kept on this device. */
export async function dropAll(wipe = false) {
  for (const id of [...entries.keys()]) dropPageDoc(id, wipe)
  if (!wipe || typeof indexedDB === 'undefined' || !indexedDB.databases) return
  const dbs = await indexedDB.databases().catch(() => [])
  await Promise.all(dbs.filter((d) => d.name?.startsWith('omoide-page-')).map((d) => wipeLocal(d.name!.slice(12))))
}

/** Everyone else on these pages right now (one entry per person, even with several tabs). */
export function presenceOn(pageIds: string[]): { id: string; name: string; color: string }[] {
  const seen = new Map<string, { id: string; name: string; color: string }>()
  for (const id of pageIds) {
    const e = entries.get(id)
    if (!e) continue
    e.awareness.getStates().forEach((state, clientId) => {
      const user = state.user as { id?: string; name?: string; color?: string } | undefined
      if (clientId === e.doc.clientID || !user?.id || user.id === localUser?.id) return
      seen.set(user.id, { id: user.id, name: user.name ?? 'A friend', color: user.color ?? colorFor(user.id) })
    })
  }
  return [...seen.values()]
}

/** Everything known about a page's live state, for features that rebuild it (re-encryption). */
export function liveState(pageId: string): { doc: Y.Doc; since: number; synced: boolean; unsent: number } | null {
  const e = entries.get(pageId)
  if (!e) return null
  return { doc: e.doc, since: e.relay.since, synced: e.relay.synced, unsent: e.relay.unsent }
}
