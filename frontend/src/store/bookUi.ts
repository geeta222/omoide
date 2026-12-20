import { create } from 'zustand'
import type { Author } from '../lib/authorship'
import type { FontId } from '../lib/api'

interface BookUiState {
  /** The page the style panel edits (last one you touched, or the visible one). */
  activePageId: string | null
  /** Font being hovered in the picker: shown on the page before you commit. */
  previewFont: FontId | null
  quoteOpen: boolean
  /** A full page asks for its overflow to continue on the next page. */
  carry: { fromPageId: string; text: string } | null
  /** The page that should receive carried text and the cursor, once it's on screen. */
  /** Writing on its way to the next page. pageId is null while that page is still being created. */
  pending: { pageId: string | null; text: string; ready: boolean; from: string } | null
  /** A short message on one page's footer (e.g. "This page is full"). */
  notice: { pageId: string; text: string; at: number } | null
  /** You may add pages to this book (owner, or whole-book write access). */
  canAddPages: boolean
  /** The pages you can see, in order (for "is this the last page?"). */
  pageOrder: string[]
  /** Who wrote on each page, when more than one person did. */
  authors: Record<string, Author[]>
  /** The laser pen is out: dragging on a page draws a fading line instead of selecting text. */
  laserOn: boolean
  setLaserOn: (on: boolean) => void
  setBookAccess: (canAddPages: boolean, pageOrder: string[]) => void
  setAuthors: (pageId: string, authors: Author[]) => void
  setCarry: (carry: BookUiState['carry']) => void
  setPending: (pending: BookUiState['pending']) => void
  /** Change the pending hand-off without losing keys typed meanwhile. */
  patchPending: (patch: Partial<NonNullable<BookUiState['pending']>>) => void
  showNotice: (pageId: string, text: string) => void
  setActivePage: (id: string | null) => void
  setPreviewFont: (id: FontId | null) => void
  setQuoteOpen: (open: boolean) => void
}

export const useBookUi = create<BookUiState>()((set) => ({
  activePageId: null,
  previewFont: null,
  quoteOpen: false,
  carry: null,
  pending: null,
  notice: null,
  canAddPages: true,
  pageOrder: [],
  authors: {},
  laserOn: false,
  setLaserOn: (laserOn) => set({ laserOn }),
  setBookAccess: (canAddPages, pageOrder) => set({ canAddPages, pageOrder }),
  setAuthors: (pageId, authors) =>
    set((s) => {
      const before = s.authors[pageId] ?? []
      const same = before.length === authors.length && before.every((a, i) => a.id === authors[i].id && a.name === authors[i].name)
      return same ? {} : { authors: { ...s.authors, [pageId]: authors } }
    }),
  setCarry: (carry) => set({ carry }),
  setPending: (pending) => set({ pending }),
  patchPending: (patch) => set((s) => (s.pending ? { pending: { ...s.pending, ...patch } } : {})),
  showNotice: (pageId, text) => set({ notice: { pageId, text, at: Date.now() } }),
  setActivePage: (activePageId) => set({ activePageId }),
  setPreviewFont: (previewFont) => set({ previewFont }),
  setQuoteOpen: (quoteOpen) => set({ quoteOpen }),
}))
