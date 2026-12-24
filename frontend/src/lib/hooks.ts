import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useRef, useSyncExternalStore } from 'react'
import { useAuth } from '../store/auth'
import { useLocks } from '../store/locks'
import { usePrefs } from '../store/prefs'
import {
  api,
  type Access,
  type Book,
  type CoverId,
  type Invite,
  type InvitePreview,
  type Me,
  type Page,
  type Quote,
  type Settings,
  type Share,
  type ThemeId,
} from './api'
import { forgetBook, forgetPage } from './ai/moodIndex'
import { localToday, styleOf } from './dates'
import { newBookKey, newPageKeys } from './keys'
import { removeOwnCover, saveOwnCover } from './ownCover'
import { dropPageDoc, getPageDoc, presenceOn, subscribe, subscribeAll } from './pageDocs'
import { keyForMe, makeInvite } from './sharing'

export const keys = {
  me: ['me'] as const,
  books: ['books'] as const,
  book: (id: string) => ['books', id] as const,
  pages: (bookId: string) => ['books', bookId, 'pages'] as const,
  shares: (bookId: string) => ['books', bookId, 'shares'] as const,
  invites: (bookId: string) => ['books', bookId, 'invites'] as const,
  invite: (token: string) => ['invite', token] as const,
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
      if (patch.backdrop !== undefined || patch.backdrop_soften !== undefined) {
        prefs.setBackdrop(patch.backdrop ?? prefs.backdrop, patch.backdrop_soften)
      }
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
    // New diaries start encrypted: the book key is made here and locked with your public key.
    mutationFn: async (body: { title: string; theme: ThemeId; cover?: CoverId; code?: string }) =>
      api<Book>('/books', { method: 'POST', json: { ...body, owner_key: await newBookKey() } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.books }),
  })
}

export function useUpdateBook(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (patch: Partial<Pick<Book, 'title' | 'theme' | 'cover'>>) =>
      api<Book>(`/books/${id}`, { method: 'PATCH', json: patch }),
    onSuccess: (book) => {
      qc.setQueryData(keys.book(id), book)
      void qc.invalidateQueries({ queryKey: keys.books, exact: true })
    },
  })
}

/** Your own picture as the diary's cover (null takes it away). */
export function useSetOwnCover(book: Book) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (file: File | null) => (file ? saveOwnCover(book, file) : removeOwnCover(book)),
    onSuccess: (updated) => {
      qc.setQueryData(keys.book(book.id), updated)
      void qc.invalidateQueries({ queryKey: keys.books, exact: true })
    },
  })
}

export function useDeleteBook() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api<void>(`/books/${id}`, { method: 'DELETE', bookId: id }),
    onSuccess: (_, id) => {
      forgetBook(id)
      return qc.invalidateQueries({ queryKey: keys.books })
    },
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
    mutationFn: async ({
      count = 2,
      ...body
    }: { count?: 1 | 2 } & Partial<Pick<Page, 'font' | 'ink_color' | 'paper_style' | 'entry_date'>>) => {
      // New pages are born encrypted (one fresh page key each, locked with the book key).
      const page_keys = await newPageKeys(qc.getQueryData<Book>(keys.book(bookId)), count)
      return api<Page[]>(`/books/${bookId}/pages?count=${count}`, { method: 'POST', json: { ...body, page_keys }, bookId })
    },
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
 * Tear pages out (one side, or both sides of a sheet). If that leaves an odd number of pages,
 * a blank one is added at the end in the same step, so the diary still opens on two facing pages.
 */
export function useThrowAwayPage(bookId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (pageIds: string | string[]) => {
      const ids = typeof pageIds === 'string' ? [pageIds] : pageIds
      // Both sides of a sheet go together, so a reload in between never sees half a sheet.
      await qc.cancelQueries({ queryKey: keys.pages(bookId) })
      await Promise.all(ids.map((id) => api<void>(`/pages/${id}`, { method: 'DELETE', bookId })))
      const remaining = (qc.getQueryData<Page[]>(keys.pages(bookId)) ?? []).filter((p) => !ids.includes(p.id))
      if (remaining.length > 0 && remaining.length % 2 === 0) return remaining
      const count = remaining.length === 0 ? 2 : 1
      const page_keys = await newPageKeys(qc.getQueryData<Book>(keys.book(bookId)), count)
      const added = await api<Page[]>(`/books/${bookId}/pages?count=${count}`, {
        method: 'POST',
        json: { ...styleOf(remaining[remaining.length - 1]), entry_date: localToday(), page_keys },
        bookId,
      })
      return [...remaining, ...added]
    },
    onSuccess: (pages, pageIds) => {
      for (const id of typeof pageIds === 'string' ? [pageIds] : pageIds) {
        dropPageDoc(id, true)
        forgetPage(id)
      }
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

/** Everyone else on these pages right now ("Rahul is here"). */
export function usePresence(pageIds: string[]) {
  const key = pageIds.join(',')
  const last = useRef<{ key: string; value: ReturnType<typeof presenceOn> }>({ key: '', value: [] })
  const get = useCallback(() => {
    const value = presenceOn(key ? key.split(',') : [])
    const sig = `${key}|${value.map((p) => p.id + p.name).join(',')}`
    if (sig !== last.current.key) last.current = { key: sig, value }
    return last.current.value
  }, [key])
  return useSyncExternalStore(subscribeAll, get)
}

// ---------- sharing ----------
export function useShares(bookId: string, enabled = true) {
  return useQuery({ queryKey: keys.shares(bookId), queryFn: () => api<Share[]>(`/books/${bookId}/shares`), enabled })
}

export function useInvites(bookId: string, enabled = true) {
  return useQuery({ queryKey: keys.invites(bookId), queryFn: () => api<Invite[]>(`/books/${bookId}/invites`), enabled })
}

export function useCreateInvite(book: Book) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { page: Page | null; access: Access; expires_hours: number }) =>
      makeInvite(book, v.page, { access: v.access, expires_hours: v.expires_hours }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.invites(book.id) }),
  })
}

export function useRevokeInvite(bookId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api<void>(`/invites/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.invites(bookId) }),
  })
}

export function useChangeAccess(bookId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, access }: { id: string; access: Access }) =>
      api<Share>(`/shares/${id}`, { method: 'PATCH', json: { access } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.shares(bookId) }),
  })
}

/** Remove a friend (owner) or leave a shared diary (friend). */
export function useRemoveShare(bookId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api<void>(`/shares/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.shares(bookId) })
      void qc.invalidateQueries({ queryKey: keys.book(bookId) })
      void qc.invalidateQueries({ queryKey: keys.pages(bookId) })
      void qc.invalidateQueries({ queryKey: keys.books, exact: true })
    },
  })
}

export function useInvitePreview(token: string) {
  return useQuery({ queryKey: keys.invite(token), queryFn: () => api<InvitePreview>(`/invites/${token}`), retry: false })
}

export function useAcceptInvite(token: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ preview, fragment }: { preview: InvitePreview; fragment: string }) =>
      api<{ book_id: string; page_id: string | null }>(`/invites/${token}/accept`, {
        method: 'POST',
        json: { shared_key: await keyForMe(preview, fragment) },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.books }),
  })
}

// ---------- quotes ----------
export function fetchRandomQuote(mood?: string) {
  return api<Quote>(`/quotes/random${mood ? `?mood=${encodeURIComponent(mood)}` : ''}`)
}
