/**
 * A stand-in for the AI worker, for end-to-end tests only (VITE_AI_FAKE=1): same messages,
 * but moods come from a few word lists and "meaning" is shared words. It downloads nothing,
 * so the tests check the app around the models; ai-eval/ checks the models themselves.
 * Never part of a production build (the branch that loads it is removed).
 */
import { chunkText, mergeScores, type MoodId, type MoodScores } from './moods'
import type { Analysis, Request, Response } from './worker'

const WORDS: Record<Exclude<MoodId, 'calm'>, string[]> = {
  happy: ['happy', 'fun', 'great', 'laughed', 'excited', 'yay'],
  loved: ['love', 'grateful', 'thankful'],
  sad: ['sad', 'cried', 'lonely', 'miss'],
  anxious: ['worried', 'nervous', 'scared', 'stressed'],
  angry: ['angry', 'furious', 'unfair'],
}
const DIMS = 64
const words = (t: string) => t.toLowerCase().match(/[a-z']{3,}/g) ?? []

function scoresOf(text: string): MoodScores {
  const out: MoodScores = { happy: 0, loved: 0, calm: 0.5, sad: 0, anxious: 0, angry: 0 }
  for (const w of words(text)) for (const [mood, list] of Object.entries(WORDS)) if (list.includes(w)) out[mood as MoodId] += 1
  const total = Object.values(out).reduce((a, b) => a + b, 0)
  for (const k of Object.keys(out) as MoodId[]) out[k] /= total
  return out
}

function vectorOf(text: string): Float32Array {
  const v = new Float32Array(DIMS)
  for (const w of words(text)) {
    let h = 0
    for (const c of w) h = (h * 31 + c.charCodeAt(0)) >>> 0
    v[h % DIMS] += 1
  }
  const n = Math.hypot(...v) || 1
  return v.map((x) => x / n)
}

function answer(req: Request): Response {
  if (req.type === 'load') return { id: req.id, type: 'done', result: true }
  if (req.type === 'embed') return { id: req.id, type: 'done', result: vectorOf(req.text) }
  const pieces = chunkText(req.text)
  const result: Analysis = {
    scores: mergeScores(pieces.map((p) => ({ scores: scoresOf(p), weight: p.length }))),
    chunks: pieces.map((text) => ({ text, vec: vectorOf(text) })),
  }
  return { id: req.id, type: 'done', result }
}

/** Looks enough like a Worker for client.ts. */
export function fakeWorker(): Worker {
  const shim = {
    onmessage: null as ((e: MessageEvent<Response>) => void) | null,
    postMessage(req: Request) {
      setTimeout(() => shim.onmessage?.({ data: answer(req) } as MessageEvent<Response>), 50)
    },
    terminate() {
      shim.onmessage = null
    },
  }
  return shim as unknown as Worker
}
