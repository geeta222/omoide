/**
 * Each person's writing is marked with their name.
 *
 * Every piece of text you type gets an `author` mark (your id and name). The mark is part of
 * the Yjs document, so it travels (encrypted) with the text and survives reloads. Text that
 * arrives from friends already carries their mark. When a page has more than one author,
 * each person's writing gets a soft underline in their colour and their name on hover.
 */
import { Extension, Mark, mergeAttributes } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Mapping, ReplaceStep } from '@tiptap/pm/transform'
import { ySyncPluginKey } from '@tiptap/y-tiptap'
import { colorFor } from './pageDocs'

export interface Author {
  id: string
  name: string
}

export const AuthorMark = Mark.create({
  name: 'author',
  inclusive: true,
  excludes: 'author',
  addAttributes() {
    return {
      id: { default: null, parseHTML: (el) => el.getAttribute('data-author') },
      name: { default: null, parseHTML: (el) => el.getAttribute('data-author-name') },
    }
  },
  parseHTML: () => [{ tag: 'span[data-author]' }],
  renderHTML({ HTMLAttributes, mark }) {
    const id = String(mark.attrs.id ?? '')
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        'data-author': id,
        'data-author-name': mark.attrs.name,
        title: mark.attrs.name ? `Written by ${mark.attrs.name}` : undefined,
        class: 'by-author',
        style: `--author: ${colorFor(id)}`,
      }),
      0,
    ]
  },
})

/** Set as meta on a transaction to leave its text's authors as they are. */
export const authorshipKey = new PluginKey('authorship')
const key = authorshipKey

/** Marks text you insert with your name. Remote changes (Yjs) already carry theirs. */
export const Authorship = Extension.create<{ author: () => Author | null }>({
  name: 'authorship',
  addOptions: () => ({ author: () => null }),
  addProseMirrorPlugins() {
    const getAuthor = this.options.author
    return [
      new Plugin({
        key,
        appendTransaction(trs, _old, state) {
          const me = getAuthor()
          const type = state.schema.marks.author
          if (!me || !type) return null
          let tr = null
          for (let k = 0; k < trs.length; k++) {
            const t = trs[k]
            if (!t.docChanged || t.getMeta(ySyncPluginKey)?.isChangeOrigin || t.getMeta(key)) continue
            for (let i = 0; i < t.steps.length; i++) {
              const step = t.steps[i]
              if (!(step instanceof ReplaceStep) || step.slice.size === 0) continue
              // Where the inserted text ended up after everything that came later.
              const map = new Mapping()
              map.appendMapping(t.mapping.slice(i + 1))
              for (const later of trs.slice(k + 1)) map.appendMapping(later.mapping)
              const from = map.map(step.from, 1)
              const to = map.map(step.from + step.slice.size, -1)
              if (to <= from) continue
              tr ??= state.tr
              tr.addMark(from, Math.min(to, state.doc.content.size), type.create({ id: me.id, name: me.name }))
            }
          }
          if (tr) tr.setMeta(key, true).setMeta('addToHistory', true)
          return tr
        },
      }),
    ]
  },
})

/** Everyone who wrote on this page (from the marks in the document). */
export function authorsIn(doc: import('@tiptap/pm/model').Node): Author[] {
  const found = new Map<string, Author>()
  doc.descendants((node) => {
    for (const m of node.marks) {
      if (m.type.name === 'author' && m.attrs.id) found.set(m.attrs.id, { id: m.attrs.id, name: m.attrs.name ?? '' })
    }
  })
  return [...found.values()]
}
