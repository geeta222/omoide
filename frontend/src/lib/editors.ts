/**
 * The open pages' editors, so the toolbar above the book can style the writing on the page
 * you're on. `tick` changes whenever that editor's text or selection does, so the toolbar
 * shows what's under the cursor (bold on, which colour, which size).
 */
import type { Editor } from '@tiptap/core'
import { create } from 'zustand'

const editors = new Map<string, Editor>()
export const useEditorTick = create<{ tick: number }>(() => ({ tick: 0 }))
const bump = () => useEditorTick.setState((s) => ({ tick: s.tick + 1 }))

export function registerEditor(pageId: string, editor: Editor): () => void {
  editors.set(pageId, editor)
  editor.on('transaction', bump)
  editor.on('focus', bump)
  bump()
  return () => {
    editor.off('transaction', bump)
    editor.off('focus', bump)
    if (editors.get(pageId) === editor) editors.delete(pageId)
    bump()
  }
}

export const editorFor = (pageId: string | null | undefined): Editor | null => (pageId ? (editors.get(pageId) ?? null) : null)
