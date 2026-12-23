/**
 * Talking to the AI worker. The worker starts only when mood & search are switched on,
 * so nobody downloads the models without asking for them.
 */
import { create } from 'zustand'
import { fakeWorker } from './fakeAi'
import type { Analysis, Request, Response } from './worker'

type DistributiveOmit<T, K extends keyof never> = T extends unknown ? Omit<T, K> : never

interface AiState {
  /** off: not started. loading: downloading / starting the models. */
  status: 'off' | 'loading' | 'ready' | 'error'
  /** Download progress, 0..1 (only while loading). */
  progress: number
  error: string | null
}

export const useAi = create<AiState>()(() => ({ status: 'off', progress: 0, error: null }))

let worker: Worker | null = null
let nextId = 1
const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
let starting: Promise<void> | null = null

function ensureWorker(): Worker {
  if (worker) return worker
  // End-to-end tests use a stand-in that downloads no models. In a real build this flag is
  // empty, so the stand-in isn't even in the bundle.
  worker = import.meta.env.VITE_AI_FAKE ? fakeWorker() : new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (e: MessageEvent<Response>) => {
    const msg = e.data
    if (msg.type === 'progress') {
      if (useAi.getState().status === 'loading') useAi.setState({ progress: msg.total ? msg.loaded / msg.total : 0 })
      return
    }
    const w = waiting.get(msg.id)
    if (!w) return
    waiting.delete(msg.id)
    if (msg.type === 'done') w.resolve(msg.result)
    else w.reject(new Error(msg.message))
  }
  return worker
}

function ask<T>(req: DistributiveOmit<Request, 'id'>): Promise<T> {
  const w = ensureWorker()
  const id = nextId++
  return new Promise<T>((resolve, reject) => {
    waiting.set(id, { resolve: resolve as (v: unknown) => void, reject })
    w.postMessage({ ...req, id } as Request)
  })
}

/** Download (first time) and start the models. Safe to call many times. */
export function startAi(): Promise<void> {
  if (useAi.getState().status === 'ready') return Promise.resolve()
  starting ??= (async () => {
    useAi.setState({ status: 'loading', progress: 0, error: null })
    try {
      await ask<boolean>({ type: 'load' })
      useAi.setState({ status: 'ready', progress: 1 })
    } catch (err) {
      useAi.setState({
        status: 'error',
        error: navigator.onLine ? 'The mood and search models couldn’t be loaded.' : 'You’re offline. The models download the first time you’re online.',
      })
      console.warn('AI models failed to load', err)
    } finally {
      starting = null
    }
  })()
  return starting
}

/** Switch off: stop the worker (the downloaded models stay cached for next time). */
export function stopAi() {
  worker?.terminate()
  worker = null
  for (const w of waiting.values()) w.reject(new Error('stopped'))
  waiting.clear()
  starting = null
  useAi.setState({ status: 'off', progress: 0, error: null })
}

export async function analyzeText(text: string): Promise<Analysis> {
  await startAi()
  if (useAi.getState().status !== 'ready') throw new Error('AI not ready')
  return ask<Analysis>({ type: 'analyze', text })
}

export async function embedText(text: string): Promise<Float32Array> {
  await startAi()
  if (useAi.getState().status !== 'ready') throw new Error('AI not ready')
  return ask<Float32Array>({ type: 'embed', text })
}
