import { create } from 'zustand'
import type { Author } from '../lib/authorship'
import type { FontId } from '../lib/api'
import type { InkTool } from '../lib/ink'
import type { Placed } from '../lib/stickers'

interface BookUiState {
  /** The page the style panel edits (last one you touched, or the visible one). */
  activePageId: string | null
  /** Font being hovered in the picker: shown on the page before you commit. */
  previewFont: FontId | null
  quoteOpen: boolean
  /** The cursor on its way to another page (it may still have to be turned to), with anything typed meanwhile. */
  pending: { pageId: string; head: number; text: string; ready: boolean } | null
  /** The last page is full and two more are being added. */
  adding: boolean
  setAdding: (adding: boolean) => void
  /** The pages on screen now. */
  shown: string[]
  setShown: (shown: string[]) => void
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
  /** The drawing tool in your hand (null: writing). Only one of pen, laser and writing at a time. */
  drawTool: InkTool | null
  setDrawTool: (tool: InkTool | null) => void
  /** The sticker you last tapped (shows its handles), as "pageId/stickerId". */
  selectedSticker: string | null
  setSelectedSticker: (id: string | null) => void
  /** The two facing pages on screen, left then right (empty when one page shows at a time). */
  spread: string[]
  setSpread: (spread: string[]) => void
  /**
   * The line being drawn right now, in screen pixels. It's shown over the whole spread, so it
   * runs across the middle of the book; when it's done it's saved to each page it crossed.
   */
  liveInk: { points: number[][]; color: string; width: number; marker: boolean; pageWidth: number } | null
  /** The eraser's spot, in screen pixels (radius too), shown over the whole spread. */
  eraserAt: { x: number; y: number; r: number; color: string } | null
  /** A sticker being dragged, so the facing page can show the part that's over it. */
  dragSticker: { pageId: string; id: string; p: Placed } | null
  /** A picture waiting in the cut-out editor, and the page it's going on. */
  cutout: { file: Blob; pageId: string } | null
  setCutout: (cutout: BookUiState['cutout']) => void
  setBookAccess: (canAddPages: boolean, pageOrder: string[]) => void
  setAuthors: (pageId: string, authors: Author[]) => void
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
  pending: null,
  adding: false,
  setAdding: (adding) => set({ adding }),
  shown: [],
  setShown: (shown) => set({ shown }),
  notice: null,
  canAddPages: true,
  pageOrder: [],
  authors: {},
  laserOn: false,
  setLaserOn: (laserOn) => set(laserOn ? { laserOn, drawTool: null } : { laserOn }),
  drawTool: null,
  setDrawTool: (drawTool) => set(drawTool ? { drawTool, laserOn: false, selectedSticker: null } : { drawTool }),
  selectedSticker: null,
  setSelectedSticker: (selectedSticker) => set({ selectedSticker }),
  spread: [],
  setSpread: (spread) => set((s) => (s.spread.join() === spread.join() ? {} : { spread })),
  liveInk: null,
  eraserAt: null,
  dragSticker: null,
  cutout: null,
  setCutout: (cutout) => set({ cutout }),
  setBookAccess: (canAddPages, pageOrder) => set({ canAddPages, pageOrder }),
  setAuthors: (pageId, authors) =>
    set((s) => {
      const before = s.authors[pageId] ?? []
      const same = before.length === authors.length && before.every((a, i) => a.id === authors[i].id && a.name === authors[i].name)
      return same ? {} : { authors: { ...s.authors, [pageId]: authors } }
    }),
  setPending: (pending) => set({ pending }),
  patchPending: (patch) => set((s) => (s.pending ? { pending: { ...s.pending, ...patch } } : {})),
  showNotice: (pageId, text) => set({ notice: { pageId, text, at: Date.now() } }),
  setActivePage: (activePageId) => set({ activePageId }),
  setPreviewFont: (previewFont) => set({ previewFont }),
  setQuoteOpen: (quoteOpen) => set({ quoteOpen }),
}))
