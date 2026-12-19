import { create } from 'zustand'
import type { FontId } from '../lib/api'

interface BookUiState {
  /** The page the style panel edits (last one you touched, or the visible one). */
  activePageId: string | null
  /** Font being hovered in the picker: shown on the page before you commit. */
  previewFont: FontId | null
  quoteOpen: boolean
  setActivePage: (id: string | null) => void
  setPreviewFont: (id: FontId | null) => void
  setQuoteOpen: (open: boolean) => void
}

export const useBookUi = create<BookUiState>()((set) => ({
  activePageId: null,
  previewFont: null,
  quoteOpen: false,
  setActivePage: (activePageId) => set({ activePageId }),
  setPreviewFont: (previewFont) => set({ previewFont }),
  setQuoteOpen: (quoteOpen) => set({ quoteOpen }),
}))
