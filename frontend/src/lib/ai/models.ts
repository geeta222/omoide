/**
 * The two models, both run in the browser (Transformers.js, ONNX Runtime on WebAssembly).
 * Downloaded once from Hugging Face, then kept in the browser's cache.
 */
export const MOOD_MODEL = {
  // DistilBERT fine-tuned on GoEmotions (28 emotions). MIT licence. ~68 MB quantized.
  id: 'Cohee/distilbert-base-uncased-go-emotions-onnx',
  dtype: 'q8',
  megabytes: 68,
} as const

export const EMBED_MODEL = {
  // Sentence embeddings for smart search (384 numbers per piece of text). Apache-2.0. ~23 MB.
  id: 'Xenova/all-MiniLM-L6-v2',
  dtype: 'q8',
  megabytes: 23,
} as const

export const TOTAL_MB = MOOD_MODEL.megabytes + EMBED_MODEL.megabytes
