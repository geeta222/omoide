/**
 * Smart search: find pages by meaning, not just words ("when was I stressed about exams?").
 * Your question is turned into a vector on this device and compared with every piece of your
 * writing in the index (cosine similarity; the vectors are already normalised).
 */
import { embedText } from './client'
import type { PageMood } from './moodIndex'

export interface Hit {
  page: PageMood
  snippet: string
  score: number
}

/** Below this, a match is more noise than meaning (all-MiniLM-L6-v2 scale). */
const MIN_SCORE = 0.3

function dot(a: Float32Array, b: Float32Array): number {
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i] * b[i]
  return s
}

const words = (t: string) => new Set(t.toLowerCase().match(/[\p{L}\p{N}']{3,}/gu) ?? [])

export function rank(query: Float32Array, queryText: string, pages: PageMood[], limit = 20): Hit[] {
  const asked = words(queryText)
  const hits: Hit[] = []
  for (const page of pages) {
    let best: Hit | null = null
    for (const c of page.chunks) {
      let score = dot(query, c.vec)
      // A little nudge when the exact words are there too (names, places).
      const w = words(c.text)
      for (const a of asked) if (w.has(a)) score += 0.04
      if (!best || score > best.score) best = { page, snippet: c.text, score }
    }
    if (best && best.score >= MIN_SCORE) hits.push(best)
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit)
}

export async function searchDiary(queryText: string, pages: PageMood[]): Promise<Hit[]> {
  const q = queryText.trim()
  if (!q) return []
  return rank(await embedText(q), q, pages)
}
