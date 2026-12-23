/**
 * The mood and search index: per page, its mood and its text in small pieces with their
 * search vectors. Made on this device, kept in IndexedDB, never sent anywhere.
 *
 * Only your own diaries are read: a friend's diary is their feelings, not yours.
 * Locked diaries are indexed in memory only (like their text, they stay off the disk).
 */
import { create } from 'zustand'
import type * as Y from 'yjs'
import { useLocks } from '../../store/locks'
import type { Book, Page } from '../api'
import { idbAll, idbClear, idbDel, idbSet } from '../idb'
import { closeReader, contextOf, openPageIds, openToRead, peekPageDoc, subscribeAll } from '../pageDocs'
import { analyzeText, useAi } from './client'
import { docText } from './docText'
import { mergeScores, topMood, valenceOf, type MoodId, type MoodScores } from './moods'

/** Bump when the models or the scoring change, so old results are worked out again. */
const VERSION = 1

export interface PageMood {
  pageId: string
  bookId: string
  /** The page's date, YYYY-MM-DD. */
  date: string
  mood: MoodId
  confidence: number
  scores: MoodScores
  valence: number
  chunks: { text: string; vec: Float32Array }[]
  hash: string
  version: number
  at: number
}

interface IndexState {
  pages: Record<string, PageMood>
  loaded: boolean
  /** "Read all my pages": how far along. */
  scan: { done: number; total: number } | null
}

export const useMoodIndex = create<IndexState>()(() => ({ pages: {}, loaded: false, scan: null }))

const persisted = new Set<string>()

export async function loadIndex(): Promise<void> {
  if (useMoodIndex.getState().loaded) return
  const rows = await idbAll<PageMood>('ai').catch(() => [] as PageMood[])
  const pages: Record<string, PageMood> = {}
  for (const r of rows) {
    if (r.version !== VERSION) continue
    pages[r.pageId] = r
    persisted.add(r.pageId)
  }
  useMoodIndex.setState((s) => ({ pages: { ...pages, ...s.pages }, loaded: true }))
}

function save(rec: PageMood, keepOnDisk: boolean) {
  useMoodIndex.setState((s) => ({ pages: { ...s.pages, [rec.pageId]: rec } }))
  if (keepOnDisk) {
    persisted.add(rec.pageId)
    void idbSet('ai', rec.pageId, rec).catch(() => {})
  } else if (persisted.has(rec.pageId)) {
    persisted.delete(rec.pageId)
    void idbDel('ai', rec.pageId).catch(() => {})
  }
}

export function forgetPage(pageId: string) {
  if (!useMoodIndex.getState().pages[pageId]) return
  useMoodIndex.setState((s) => {
    const pages = { ...s.pages }
    delete pages[pageId]
    return { pages }
  })
  persisted.delete(pageId)
  void idbDel('ai', pageId).catch(() => {})
}

/** A diary was deleted (or you left it): drop what was read from it. */
export function forgetBook(bookId: string) {
  for (const rec of Object.values(useMoodIndex.getState().pages)) if (rec.bookId === bookId) forgetPage(rec.pageId)
}

/** Sign out, or switching the feature off: forget everything. */
export async function forgetIndex(): Promise<void> {
  stopIndexing()
  useMoodIndex.setState({ pages: {}, loaded: false, scan: null })
  persisted.clear()
  await idbClear('ai').catch(() => {})
}

function hash(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return `${(h >>> 0).toString(36)}:${text.length}`
}

/** Shorter than this, there's nothing to read a mood from. */
const MIN_CHARS = 12

/** Work out one page's mood and search pieces (if its writing changed). */
async function indexPage(pageId: string, doc: Y.Doc): Promise<void> {
  const ctx = await contextOf(pageId)
  if (!ctx || ctx.book.role !== 'owner') return
  const text = docText(doc)
  if (text.length < MIN_CHARS) return forgetPage(pageId)
  const before = useMoodIndex.getState().pages[pageId]
  const h = hash(text)
  const keep = !ctx.book.locked
  if (before && before.hash === h && before.version === VERSION) {
    // Same writing; the date may have been changed, or the diary locked.
    if (before.date !== ctx.page.entry_date || persisted.has(pageId) !== keep) {
      save({ ...before, date: ctx.page.entry_date, bookId: ctx.book.id }, keep)
    }
    return
  }
  const { scores, chunks } = await analyzeText(text)
  const top = topMood(scores)
  save(
    {
      pageId,
      bookId: ctx.book.id,
      date: ctx.page.entry_date,
      mood: top.mood,
      confidence: top.confidence,
      scores,
      valence: valenceOf(scores),
      chunks,
      hash: h,
      version: VERSION,
      at: Date.now(),
    },
    keep,
  )
}

// ---------- keeping up with what you write ----------
/** Read a page this long after the last keystroke (a pause, like "after each save"). */
const AFTER_TYPING_MS = 4000

const watched = new WeakSet<Y.Doc>()
const timers = new Map<string, ReturnType<typeof setTimeout>>()
let queue: Promise<void> = Promise.resolve()
let stopWatching: (() => void) | null = null

function schedule(pageId: string, ms: number) {
  clearTimeout(timers.get(pageId))
  timers.set(
    pageId,
    setTimeout(() => {
      timers.delete(pageId)
      // One page at a time; the worker would queue them anyway.
      queue = queue.then(async () => {
        const entry = peekPageDoc(pageId)
        if (!entry || entry.status !== 'ready' || useAi.getState().status === 'off') return
        await indexPage(pageId, entry.doc).catch((err) => console.warn('mood: page skipped', err))
      })
    }, ms),
  )
}

function watchOpenPages() {
  for (const id of openPageIds()) {
    const entry = peekPageDoc(id)
    if (!entry || entry.status !== 'ready' || watched.has(entry.doc)) continue
    watched.add(entry.doc)
    entry.doc.on('update', () => schedule(id, AFTER_TYPING_MS))
    schedule(id, 1500) // opened: check it once
  }
}

/** Start reading pages as they're opened and written. */
export function startIndexing() {
  if (stopWatching) return
  void loadIndex()
  watchOpenPages()
  stopWatching = subscribeAll(watchOpenPages)
}

export function stopIndexing() {
  stopWatching?.()
  stopWatching = null
  for (const t of timers.values()) clearTimeout(t)
  timers.clear()
}

/**
 * Read every page of your own diaries, including ones never opened on this device. Locked
 * diaries are read only while they're unlocked. Pages already read are skipped unless `all`.
 */
export async function readAllPages(books: Book[], pagesOf: (bookId: string) => Promise<Page[]>, all = false) {
  if (useMoodIndex.getState().scan) return
  await loadIndex()
  const tokens = useLocks.getState().tokens
  const todo: Page[] = []
  const owned = new Set(books.filter((b) => b.role === 'owner').map((b) => b.id))
  for (const book of books) {
    if (book.role !== 'owner' || (book.locked && !tokens[book.id])) continue
    const pages = await pagesOf(book.id).catch(() => null)
    if (!pages) continue
    const ids = new Set(pages.map((p) => p.id))
    // Pages thrown away since: forget them.
    for (const rec of Object.values(useMoodIndex.getState().pages)) {
      if (rec.bookId === book.id && !ids.has(rec.pageId)) forgetPage(rec.pageId)
    }
    for (const page of pages) {
      const known = useMoodIndex.getState().pages[page.id]
      if (all || !known || known.version !== VERSION) todo.push(page)
    }
  }
  // Diaries deleted since: forget their pages.
  for (const rec of Object.values(useMoodIndex.getState().pages)) if (!owned.has(rec.bookId)) forgetPage(rec.pageId)
  useMoodIndex.setState({ scan: { done: 0, total: todo.length } })
  try {
    for (const page of todo) {
      const wasOpen = openPageIds().includes(page.id)
      const doc = await openToRead(page.id)
      if (doc) await indexPage(page.id, doc).catch((err) => console.warn('mood: page skipped', err))
      if (!wasOpen) closeReader(page.id)
      useMoodIndex.setState((s) => ({ scan: s.scan && { ...s.scan, done: s.scan.done + 1 } }))
    }
  } finally {
    useMoodIndex.setState({ scan: null })
  }
}

// ---------- reading the index ----------
function isoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** How a set of pages felt together (longer pages count more). */
export function moodOfPages(pages: PageMood[]): { mood: MoodId; valence: number } | null {
  if (!pages.length) return null
  const scores = mergeScores(pages.map((p) => ({ scores: p.scores, weight: p.chunks.reduce((n, c) => n + c.text.length, 0) || 1 })))
  return { mood: topMood(scores).mood, valence: valenceOf(scores) }
}

/** Each day's pages and overall mood, by date (YYYY-MM-DD). */
export function moodByDay(pages: PageMood[]): Map<string, { mood: MoodId; valence: number; pages: PageMood[] }> {
  const byDay = new Map<string, PageMood[]>()
  for (const p of pages) byDay.set(p.date, [...(byDay.get(p.date) ?? []), p])
  const out = new Map<string, { mood: MoodId; valence: number; pages: PageMood[] }>()
  for (const [day, list] of byDay) out.set(day, { ...moodOfPages(list)!, pages: list })
  return out
}

/** How your last few days of writing felt (for quotes and prompts), or null if unknown. */
export function recentMood(days = 3, today = new Date()): { mood: MoodId; valence: number } | null {
  const from = new Date(today)
  from.setDate(from.getDate() - (days - 1))
  const start = isoDay(from)
  const end = isoDay(today)
  return moodOfPages(Object.values(useMoodIndex.getState().pages).filter((p) => p.date >= start && p.date <= end))
}
