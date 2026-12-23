/**
 * Moods: six simple ones for a diary, made from the 28 emotions the model knows (GoEmotions).
 *
 * Shared by the app and by the accuracy check (ai-eval/), so both score moods the same way.
 * No imports, so Node can run it directly.
 */

export type MoodId = 'happy' | 'loved' | 'calm' | 'sad' | 'anxious' | 'angry'

export interface Mood {
  id: MoodId
  label: string
  emoji: string
  /** -1 (heavy) .. +1 (bright): for trends and gentle care. */
  valence: number
  /** The quote mood to ask the server for (quotes are tagged calm, happy, sad or stressed). */
  quote: 'calm' | 'happy' | 'sad' | 'stressed'
  /** Chart colours for day and night. Checked as a set for colour-blind safety, in this order. */
  color: { day: string; night: string }
}

/** In this order everywhere (bright → calm → heavy): it's the order the colours were checked in. */
export const MOODS: Mood[] = [
  { id: 'loved', label: 'Loved', emoji: '🥰', valence: 1, quote: 'happy', color: { day: '#ee7fac', night: '#e24d8b' } },
  { id: 'happy', label: 'Happy', emoji: '😊', valence: 1, quote: 'happy', color: { day: '#f2a600', night: '#d28e05' } },
  { id: 'calm', label: 'Calm', emoji: '😌', valence: 0.2, quote: 'calm', color: { day: '#00b894', night: '#00a888' } },
  { id: 'sad', label: 'Sad', emoji: '😢', valence: -1, quote: 'sad', color: { day: '#257de0', night: '#338ced' } },
  { id: 'angry', label: 'Angry', emoji: '😠', valence: -0.8, quote: 'stressed', color: { day: '#ec4647', night: '#eb6263' } },
  { id: 'anxious', label: 'Anxious', emoji: '😟', valence: -0.8, quote: 'stressed', color: { day: '#6a4ce2', night: '#9887ef' } },
]

export const moodOf = (id: string): Mood | undefined => MOODS.find((m) => m.id === id)

/** Which mood each GoEmotions label counts towards. */
export const EMOTION_TO_MOOD: Record<string, MoodId> = {
  joy: 'happy',
  amusement: 'happy',
  excitement: 'happy',
  optimism: 'happy',
  pride: 'happy',
  relief: 'happy',
  desire: 'happy',
  surprise: 'happy',
  love: 'loved',
  gratitude: 'loved',
  admiration: 'loved',
  caring: 'loved',
  neutral: 'calm',
  approval: 'calm',
  realization: 'calm',
  curiosity: 'calm',
  sadness: 'sad',
  grief: 'sad',
  disappointment: 'sad',
  remorse: 'sad',
  fear: 'anxious',
  nervousness: 'anxious',
  confusion: 'anxious',
  embarrassment: 'anxious',
  anger: 'angry',
  annoyance: 'angry',
  disapproval: 'angry',
  disgust: 'angry',
}

/** How much the model's own "neutral" counts towards calm. */
export const NEUTRAL_WEIGHT = 1

/**
 * When no single emotion stands out (the model's strongest is below this), the writing has no
 * clear feeling: plain, everyday entries. Those count as calm. (0.12 scored best on the starter
 * set, see decisions.md: 71% exact mood, 92% bright-vs-heavy right.)
 */
export const CALM_BELOW = 0.12

export type MoodScores = Record<MoodId, number>

/** Add up emotion scores into mood scores (each 0..1, summing to 1). */
export function moodScores(emotions: { label: string; score: number }[]): MoodScores {
  const out: MoodScores = { happy: 0, loved: 0, calm: 0, sad: 0, anxious: 0, angry: 0 }
  for (const { label, score } of emotions) {
    const mood = EMOTION_TO_MOOD[label]
    if (mood) out[mood] += label === 'neutral' ? score * NEUTRAL_WEIGHT : score
  }
  if (Math.max(...emotions.map((e) => e.score)) < CALM_BELOW) out.calm += 1
  const total = Object.values(out).reduce((a, b) => a + b, 0) || 1
  for (const k of Object.keys(out) as MoodId[]) out[k] /= total
  return out
}

/** Average several pieces' scores, longer pieces counting more. */
export function mergeScores(parts: { scores: MoodScores; weight: number }[]): MoodScores {
  const out: MoodScores = { happy: 0, loved: 0, calm: 0, sad: 0, anxious: 0, angry: 0 }
  const total = parts.reduce((a, p) => a + p.weight, 0) || 1
  for (const { scores, weight } of parts) for (const k of Object.keys(out) as MoodId[]) out[k] += (scores[k] * weight) / total
  return out
}

export function topMood(scores: MoodScores): { mood: MoodId; confidence: number } {
  let best: MoodId = 'calm'
  for (const k of Object.keys(scores) as MoodId[]) if (scores[k] > scores[best]) best = k
  return { mood: best, confidence: scores[best] }
}

/** -1..+1 for a set of scores. */
export function valenceOf(scores: MoodScores): number {
  return MOODS.reduce((v, m) => v + m.valence * scores[m.id], 0)
}

/**
 * Split writing into pieces the models can read (they see ~512 tokens at most), keeping
 * sentences whole. Also the pieces smart search matches against.
 */
export function chunkText(text: string, maxWords = 60): string[] {
  const sentences = text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
  const out: string[] = []
  let cur: string[] = []
  let words = 0
  for (const s of sentences) {
    const n = s.split(' ').length
    if (words + n > maxWords && cur.length) {
      out.push(cur.join(' '))
      cur = []
      words = 0
    }
    cur.push(s)
    words += n
  }
  if (cur.length) out.push(cur.join(' '))
  return out
}
