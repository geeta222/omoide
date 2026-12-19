import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useSyncExternalStore } from 'react'
import { useAuth } from '../store/auth'
import { usePrefs } from '../store/prefs'
import { api, type Book, type Me, type Page, type Quote, type Settings, type ThemeId } from './api'
import { getPageDoc, subscribe } from './pageDocs'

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
    mutationFn: (body: { title: string; theme: ThemeId }) => api<Book>('/books', { method: 'POST', json: body }),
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
    mutationFn: (id: string) => api<void>(`/books/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.books }),
  })
}

// ---------- pages ----------
export function usePages(bookId: string) {
  return useQuery({ queryKey: keys.pages(bookId), queryFn: () => api<Page[]>(`/books/${bookId}/pages`) })
}

/** Read one page's row from the cached list (pages are always loaded with their book). */
export function usePage(bookId: string, pageId: string): Page | undefined {
  const { data } = usePages(bookId)
  return data?.find((p) => p.id === pageId)
}

export function useAddPage(bookId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: Partial<Pick<Page, 'font' | 'ink_color' | 'paper_style' | 'entry_date'>>) =>
      api<Page>(`/books/${bookId}/pages`, { method: 'POST', json: body }),
    onSuccess: (page) => {
      qc.setQueryData<Page[]>(keys.pages(bookId), (old) => [...(old ?? []), page])
      void qc.invalidateQueries({ queryKey: keys.books, exact: true })
    },
  })
}

export function useUpdatePage(bookId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...patch }: { id: string } & Partial<Pick<Page, 'font' | 'ink_color' | 'paper_style'>>) =>
      api<Page>(`/pages/${id}`, { method: 'PATCH', json: patch }),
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
    mutationFn: (id: string) => api<void>(`/pages/${id}`, { method: 'DELETE' }),
    onSuccess: (_v, id) => {
      qc.setQueryData<Page[]>(keys.pages(bookId), (old) => old?.filter((p) => p.id !== id))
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
