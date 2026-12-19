import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useSyncExternalStore } from 'react'
import { useAuth } from '../store/auth'
import { useLocks } from '../store/locks'
import { usePrefs } from '../store/prefs'
import { api, type Book, type Me, type Page, type Quote, type Settings, type ThemeId } from './api'
import { localToday, styleOf } from './dates'
import { dropPageDoc, getPageDoc, subscribe } from './pageDocs'

export const keys = {
  me: ['me'] as const,
  books: ['books'] as const,
  book: (id: string) => ['books', id] as const,
  pages: (bookId: string) => ['books', bookId, 'pages'] as const,
}

// ---------- me + settings ----------
export function useMe() {
  const token = useAuth((s) => s.token)
  return useQuery({ queryKey: keys.me, queryFn: () => api<Me>('/me'), enabled: !!token, staleTime: 60_000 })
}

export function useUpdateSettings() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (patch: Partial<Settings>) => api<Settings>('/me/settings', { method: 'PATCH', json: patch }),
    onMutate: (patch) => {
      // Night/calm mode should feel instant.
      const prefs = usePrefs.getState()
      if (patch.night_mode !== undefined) prefs.setNightMode(patch.night_mode)
      if (patch.calm_mode !== undefined) prefs.setCalmMode(patch.calm_mode)
    },
    onSuccess: (settings) => qc.setQueryData<Me>(keys.me, (me) => (me ? { ...me, settings } : me)),
  })
}

// ---------- books ----------
export function useBooks() {
  return useQuery({ queryKey: keys.books, queryFn: () => api<Book[]>('/books') })
}

export function useBook(id: string) {
  return useQuery({ queryKey: keys.book(id), queryFn: () => api<Book>(`/books/${id}`) })
}

export function useCreateBook() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { title: string; theme: ThemeId; code?: string }) =>
      api<Book>('/books', { method: 'POST', json: body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.books }),
  })
}

export function useUpdateBook(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (patch: Partial<Pick<Book, 'title' | 'theme'>>) =>
      api<Book>(`/books/${id}`, { method: 'PATCH', json: patch }),
    onSuccess: (book) => {
      qc.setQueryData(keys.book(id), book)
      void qc.invalidateQueries({ queryKey: keys.books, exact: true })
    },
  })
}

export function useDeleteBook() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api<void>(`/books/${id}`, { method: 'DELETE', bookId: id }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.books }),
  })
}

/** Set, change or remove (code: null) a diary's lock code. */
export function useSetLock(bookId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (body: { code: string | null; current_code?: string; password?: string }) => {
      const book = await api<Book>(`/books/${bookId}/lock`, { method: 'PUT', json: body })
      // Keep the diary you're writing in open: get its unlock token before it shows as locked.
      if (body.code) {
        const { unlock_token } = await api<{ unlock_token: string }>(`/books/${bookId}/unlock`, {
          method: 'POST',
          json: { code: body.code },
          bookId,
        })
        useLocks.getState().setToken(bookId, unlock_token)
      }
      return book
    },
    onSuccess: (book) => {
      qc.setQueryData(keys.book(bookId), book)
      void qc.invalidateQueries({ queryKey: keys.books, exact: true })
    },
  })
}

/** Type the code, get an unlock token for this diary. */
export function useUnlock(bookId: string) {
  return useMutation({
    mutationFn: (code: string) =>
      api<{ unlock_token: string }>(`/books/${bookId}/unlock`, { method: 'POST', json: { code }, bookId }),
    onSuccess: ({ unlock_token }) => useLocks.getState().setToken(bookId, unlock_token),
  })
}

/** True when this diary's pages can be read: no lock, or we hold an unlock token. */
export function useIsUnlocked(book: Book | undefined): boolean {
  const token = useLocks((s) => (book ? s.tokens[book.id] : undefined))
  return !!book && (!book.locked || !!token)
}

// ---------- pages ----------
export function usePages(bookId: string, enabled = true) {
  return useQuery({
    queryKey: keys.pages(bookId),
    queryFn: () => api<Page[]>(`/books/${bookId}/pages`, { bookId }),
    enabled,
  })
}

/** Read one page's row from the cached list (pages are always loaded with their book). */
export function usePage(bookId: string, pageId: string): Page | undefined {
  const { data } = usePages(bookId)
  return data?.find((p) => p.id === pageId)
}

export function useAddPage(bookId: string) {
  const qc = useQueryClient()
  return useMutation({
    // count 2 = a whole spread (left + right page); 1 only to even out an odd book.
    mutationFn: ({ count = 2, ...body }: { count?: 1 | 2 } & Partial<Pick<Page, 'font' | 'ink_color' | 'paper_style' | 'entry_date'>>) =>
      api<Page[]>(`/books/${bookId}/pages?count=${count}`, { method: 'POST', json: body, bookId }),
    onSuccess: (pages) => {
      qc.setQueryData<Page[]>(keys.pages(bookId), (old) => [...(old ?? []), ...pages])
      void qc.invalidateQueries({ queryKey: keys.books, exact: true })
    },
  })
}

export function useUpdatePage(bookId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...patch }: { id: string } & Partial<Pick<Page, 'font' | 'ink_color' | 'paper_style'>>) =>
      api<Page>(`/pages/${id}`, { method: 'PATCH', json: patch, bookId }),
    onMutate: ({ id, ...patch }) => {
      // Optimistic: the page restyles the moment you pick something.
      const prev = qc.getQueryData<Page[]>(keys.pages(bookId))
      qc.setQueryData<Page[]>(keys.pages(bookId), (old) => old?.map((p) => (p.id === id ? { ...p, ...patch } : p)))
      return { prev }
    },
    onError: (_err, _vars, ctx) => ctx?.prev && qc.setQueryData(keys.pages(bookId), ctx.prev),
    onSuccess: (page) =>
      qc.setQueryData<Page[]>(keys.pages(bookId), (old) => old?.map((p) => (p.id === page.id ? page : p))),
  })
}

export function useDeletePage(bookId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api<void>(`/pages/${id}`, { method: 'DELETE', bookId }),
    onSuccess: (_v, id) => {
      qc.setQueryData<Page[]>(keys.pages(bookId), (old) => old?.filter((p) => p.id !== id))
      void qc.invalidateQueries({ queryKey: keys.books, exact: true })
    },
  })
}

/**
 * Throw a page away. If that leaves an odd number of pages, a blank one is added at the
 * end in the same step, so the diary still opens on two facing pages.
 */
export function useThrowAwayPage(bookId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (pageId: string) => {
      await api<void>(`/pages/${pageId}`, { method: 'DELETE', bookId })
      const remaining = (qc.getQueryData<Page[]>(keys.pages(bookId)) ?? []).filter((p) => p.id !== pageId)
      if (remaining.length > 0 && remaining.length % 2 === 0) return remaining
      const added = await api<Page[]>(`/books/${bookId}/pages?count=${remaining.length === 0 ? 2 : 1}`, {
        method: 'POST',
        json: { ...styleOf(remaining[remaining.length - 1]), entry_date: localToday() },
        bookId,
      })
      return [...remaining, ...added]
    },
    onSuccess: (pages, pageId) => {
      dropPageDoc(pageId)
      qc.setQueryData(keys.pages(bookId), pages)
      void qc.invalidateQueries({ queryKey: keys.books, exact: true })
    },
  })
}

// ---------- the page's Yjs doc + save status ----------
export function usePageDoc(pageId: string) {
  const sub = useCallback((fn: () => void) => subscribe(pageId, fn), [pageId])
  const get = useCallback(() => getPageDoc(pageId), [pageId])
  return useSyncExternalStore(sub, get)
}

// ---------- quotes ----------
export function fetchRandomQuote(mood?: string) {
  return api<Quote>(`/quotes/random${mood ? `?mood=${encodeURIComponent(mood)}` : ''}`)
}
