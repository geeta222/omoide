import { create } from 'zustand'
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
  setCarry: (carry) => set({ carry }),
  setPending: (pending) => set({ pending }),
  patchPending: (patch) => set((s) => (s.pending ? { pending: { ...s.pending, ...patch } } : {})),
  showNotice: (pageId, text) => set({ notice: { pageId, text, at: Date.now() } }),
  setActivePage: (activePageId) => set({ activePageId }),
  setPreviewFont: (previewFont) => set({ previewFont }),
  setQuoteOpen: (quoteOpen) => set({ quoteOpen }),
}))
