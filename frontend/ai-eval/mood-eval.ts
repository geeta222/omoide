/**
 * How accurate is mood detection? Runs the same model and the same scoring as the app over
 * labelled entries and prints accuracy and a confusion table.
 *
 *   node ai-eval/mood-eval.ts                      # the starter set (ai-eval/entries.jsonl)
 *   node ai-eval/mood-eval.ts my-entries.jsonl     # your own: one {"text": ..., "mood": ...} per line
 *
 * Moods: happy, loved, calm, sad, anxious, angry.
 */
import { pipeline } from '@huggingface/transformers'
import { readFileSync } from 'node:fs'
import { chunkText, mergeScores, MOODS, moodScores, topMood, type MoodId } from '../src/lib/ai/moods.ts'
import { MOOD_MODEL } from '../src/lib/ai/models.ts'

const file = process.argv[2] ?? new URL('./entries.jsonl', import.meta.url)
const rows = readFileSync(file, 'utf8')
  .split('\n')
  .filter((l) => l.trim())
  .map((l) => JSON.parse(l) as { text: string; mood: MoodId })

const classify = await pipeline('text-classification', MOOD_MODEL.id, { dtype: MOOD_MODEL.dtype })

const ids = MOODS.map((m) => m.id)
const confusion: Record<string, Record<string, number>> = Object.fromEntries(ids.map((a) => [a, Object.fromEntries(ids.map((b) => [b, 0]))]))
let right = 0
let adjacent = 0
const misses: string[] = []
const started = performance.now()
for (const row of rows) {
  const parts = []
  for (const piece of chunkText(row.text)) {
    const emotions = (await classify(piece, { top_k: null })) as { label: string; score: number }[]
    parts.push({ scores: moodScores(emotions), weight: piece.length })
  }
  const { mood } = topMood(mergeScores(parts))
  confusion[row.mood][mood]++
  if (mood === row.mood) right++
  else {
    // Same side (bright vs heavy) still tells the right story on a calendar.
    const v = (id: string) => MOODS.find((m) => m.id === id)!.valence
    if (Math.sign(v(mood)) === Math.sign(v(row.mood))) adjacent++
    misses.push(`  ${row.mood.padEnd(8)} → ${mood.padEnd(8)} ${row.text.slice(0, 70)}`)
  }
}
const ms = (performance.now() - started) / rows.length

console.log(`\n${rows.length} entries · exact mood ${((100 * right) / rows.length).toFixed(0)}% · bright/heavy side right ${((100 * (right + adjacent)) / rows.length).toFixed(0)}% · ${ms.toFixed(0)} ms per entry (this machine, Node)\n`)
console.log(`${'labelled ↓ / detected →'.padEnd(24)}${ids.map((i) => i.padStart(8)).join('')}`)
for (const a of ids) console.log(`${a.padEnd(24)}${ids.map((b) => String(confusion[a][b]).padStart(8)).join('')}`)
if (misses.length) console.log(`\nMissed:\n${misses.join('\n')}`)
