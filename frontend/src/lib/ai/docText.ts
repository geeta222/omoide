import * as Y from 'yjs'

/** The plain text of a page (its writing), one line per paragraph. */
export function docText(doc: Y.Doc): string {
  return textOf(doc.getXmlFragment('body')).replace(/\n{3,}/g, '\n\n').trim()
}

function textOf(node: Y.XmlFragment | Y.XmlElement | Y.XmlText | Y.XmlHook): string {
  if (node instanceof Y.XmlText) {
    return (node.toDelta() as { insert: unknown }[]).map((d) => (typeof d.insert === 'string' ? d.insert : '')).join('')
  }
  if (node instanceof Y.XmlElement || node instanceof Y.XmlFragment) {
    const kids = node.toArray() as (Y.XmlElement | Y.XmlText)[]
    // Blocks (paragraphs, list items) go on their own lines; text inside a block runs on.
    const blocks = kids.some((k) => k instanceof Y.XmlElement)
    return kids.map(textOf).join(blocks ? '\n' : '')
  }
  return ''
}
