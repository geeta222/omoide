/**
 * One Yjs document per diary page, kept outside React.
 *
 * Why Yjs already in Milestone 1? Live collaboration (Milestone 3) and offline mode
 * (Milestone 4) both plug straight into a Y.Doc, so the editor never has to be rewritten.
 *
 * Why outside React? The flip book remounts its pages when pages are added. Keeping the
 * docs here means a remount just re-binds the editor: no reload, no lost keystrokes.
 *
 * Autosave: every local change marks the page dirty; we PUT the full encoded state after
 * a short pause. The server stores those bytes and never reads them.
 */
import * as Y from 'yjs'
import { request } from './api'

export type SaveStatus = 'loading' | 'error' | 'idle' | 'dirty' | 'saving' | 'saved' | 'save-error'

export interface PageDocEntry {
  doc: Y.Doc
  status: SaveStatus
  error?: string
}

const SAVE_DELAY_MS = 900
const RETRY_DELAY_MS = 5000
const LOAD_ORIGIN = Symbol('load')

interface Internal extends PageDocEntry {
  pageId: string
  timer?: ReturnType<typeof setTimeout>
  inFlight: boolean
  dirty: boolean
}

const entries = new Map<string, Internal>()
const listeners = new Map<string, Set<() => void>>()
let onSaved: ((pageId: string, page: unknown) => void) | undefined

/** Called after each successful save with the updated page row from the server. */
export function setOnSaved(fn: (pageId: string, page: unknown) => void) {
  onSaved = fn
}

// Immutable copies handed to React; a new object per change so useSyncExternalStore re-renders.
const snapshots = new Map<string, PageDocEntry>()

function notify(e: Internal) {
  snapshots.set(e.pageId, { doc: e.doc, status: e.status, error: e.error })
  listeners.get(e.pageId)?.forEach((l) => l())
}

function setStatus(e: Internal, status: SaveStatus, error?: string) {
  e.status = status
  e.error = error
  notify(e)
}

async function load(e: Internal) {
  setStatus(e, 'loading')
  try {
    const res = await request(`/pages/${e.pageId}/snapshot`)
    if (res.status !== 204) {
      const bytes = new Uint8Array(await res.arrayBuffer())
      if (bytes.length) Y.applyUpdate(e.doc, bytes, LOAD_ORIGIN)
    }
    setStatus(e, 'idle')
  } catch (err) {
    // Never let someone type into a page we failed to load: saving it would wipe the real one.
    setStatus(e, 'error', err instanceof Error ? err.message : 'Could not load this page')
  }
}

async function save(e: Internal) {
  clearTimeout(e.timer)
  if (e.inFlight || !e.dirty) return
  e.inFlight = true
  e.dirty = false
  setStatus(e, 'saving')
  try {
    const state = Y.encodeStateAsUpdate(e.doc)
    const res = await request(`/pages/${e.pageId}/snapshot`, { method: 'PUT', body: state as BodyInit })
    onSaved?.(e.pageId, await res.json())
    e.inFlight = false
    if (e.dirty) scheduleSave(e) // more typing happened while we were saving
    else setStatus(e, 'saved')
  } catch (err) {
    e.inFlight = false
    e.dirty = true
    setStatus(e, 'save-error', err instanceof Error ? err.message : 'Could not save')
    e.timer = setTimeout(() => save(e), RETRY_DELAY_MS)
  }
}

function scheduleSave(e: Internal, delay = SAVE_DELAY_MS) {
  clearTimeout(e.timer)
  e.timer = setTimeout(() => save(e), delay)
}

/** Get (or create and start loading) the Y.Doc for a page. */
export function getPageDoc(pageId: string): PageDocEntry {
  let e = entries.get(pageId)
  if (!e) {
    const doc = new Y.Doc()
    e = { pageId, doc, status: 'loading', inFlight: false, dirty: false }
    entries.set(pageId, e)
    const entry = e
    doc.on('update', (_update: Uint8Array, origin: unknown) => {
      if (origin === LOAD_ORIGIN) return
      entry.dirty = true
      if (entry.status !== 'saving') setStatus(entry, 'dirty')
      scheduleSave(entry)
    })
    void load(e) // sets the first snapshot synchronously
  }
  return snapshots.get(pageId)!
}

export function retryLoad(pageId: string) {
  const e = entries.get(pageId)
  if (e && e.status === 'error') void load(e)
}

export function subscribe(pageId: string, fn: () => void): () => void {
  let set = listeners.get(pageId)
  if (!set) listeners.set(pageId, (set = new Set()))
  set.add(fn)
  return () => set.delete(fn)
}

/** Save every page with unsaved changes right now (e.g. before closing the book). */
export async function flushAll(): Promise<void> {
  await Promise.all([...entries.values()].filter((e) => e.dirty).map((e) => save(e)))
}

/** Last-chance save when the tab closes. keepalive lets the request outlive the page. */
export function flushOnUnload() {
  for (const e of entries.values()) {
    if (!e.dirty) continue
    const state = Y.encodeStateAsUpdate(e.doc)
    void request(`/pages/${e.pageId}/snapshot`, { method: 'PUT', body: state as BodyInit, keepalive: true }).catch(
      () => {},
    )
  }
}

export function hasUnsaved(): boolean {
  for (const e of entries.values()) if (e.dirty || e.inFlight) return true
  return false
}

/** Forget a deleted page. */
export function dropPageDoc(pageId: string) {
  const e = entries.get(pageId)
  if (!e) return
  clearTimeout(e.timer)
  e.doc.destroy()
  entries.delete(pageId)
  snapshots.delete(pageId)
}

/** Forget everything (on logout). */
export function dropAll() {
  for (const id of [...entries.keys()]) dropPageDoc(id)
}
