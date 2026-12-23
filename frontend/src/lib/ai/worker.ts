/// <reference lib="webworker" />
/**
 * The AI, in its own thread so typing never waits for it.
 *
 * Runs the mood model and the search model with Transformers.js (ONNX Runtime on WebAssembly).
 * The runtime files are served by the app itself; the models come from Hugging Face once and
 * are then kept in the browser's cache. Diary text only ever goes in and out of this worker.
 */
import { env, pipeline, type FeatureExtractionPipeline, type TextClassificationPipeline } from '@huggingface/transformers'
import ortMjs from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url'
import ortWasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { EMBED_MODEL, MOOD_MODEL } from './models'
import { chunkText, mergeScores, moodScores, type MoodScores } from './moods'

env.allowLocalModels = false
env.useBrowserCache = true
// The plain (CPU) WebAssembly runtime, from our own server: no third-party CDN, and the
// service worker can keep it for offline use.
env.backends.onnx.wasm!.wasmPaths = { mjs: ortMjs, wasm: ortWasm }

export type Request =
  | { id: number; type: 'load' }
  | { id: number; type: 'analyze'; text: string }
  | { id: number; type: 'embed'; text: string }

export type Response =
  | { id: number; type: 'done'; result: unknown }
  | { id: number; type: 'error'; message: string }
  | { type: 'progress'; loaded: number; total: number }

export interface Analysis {
  scores: MoodScores
  chunks: { text: string; vec: Float32Array }[]
}

let mood: Promise<TextClassificationPipeline> | null = null
let embed: Promise<FeatureExtractionPipeline> | null = null
const files = new Map<string, { loaded: number; total: number }>()

function progress(p: { status: string; file?: string; loaded?: number; total?: number }) {
  if (p.status !== 'progress' || !p.file || !p.total) return
  files.set(p.file, { loaded: p.loaded ?? 0, total: p.total })
  let loaded = 0
  let total = 0
  for (const f of files.values()) {
    loaded += f.loaded
    total += f.total
  }
  post({ type: 'progress', loaded, total })
}

function load() {
  mood ??= pipeline('text-classification', MOOD_MODEL.id, { dtype: MOOD_MODEL.dtype, progress_callback: progress })
  embed ??= pipeline('feature-extraction', EMBED_MODEL.id, { dtype: EMBED_MODEL.dtype, progress_callback: progress })
  return Promise.all([mood, embed]).catch((err) => {
    // e.g. offline before the first download finished: try again next time.
    mood = embed = null
    files.clear()
    throw err
  })
}

async function vectorOf(text: string): Promise<Float32Array> {
  const [, e] = await load()
  const out = await e(text, { pooling: 'mean', normalize: true })
  return new Float32Array(out.data as Float32Array)
}

async function analyze(text: string): Promise<Analysis> {
  const [m] = await load()
  const parts: { scores: MoodScores; weight: number }[] = []
  const chunks: Analysis['chunks'] = []
  for (const piece of chunkText(text)) {
    const emotions = (await m(piece, { top_k: null })) as { label: string; score: number }[]
    parts.push({ scores: moodScores(emotions), weight: piece.length })
    chunks.push({ text: piece, vec: await vectorOf(piece) })
  }
  return { scores: mergeScores(parts), chunks }
}

function post(msg: Response) {
  ;(self as unknown as DedicatedWorkerGlobalScope).postMessage(msg)
}

self.onmessage = async (e: MessageEvent<Request>) => {
  const req = e.data
  try {
    const result =
      req.type === 'load' ? (await load(), true) : req.type === 'analyze' ? await analyze(req.text) : await vectorOf(req.text)
    post({ id: req.id, type: 'done', result })
  } catch (err) {
    post({ id: req.id, type: 'error', message: err instanceof Error ? err.message : String(err) })
  }
}
