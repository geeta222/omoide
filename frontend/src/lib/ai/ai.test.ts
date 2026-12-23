import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { needsCare } from './care'
import { docText } from './docText'
import type { PageMood } from './moodIndex'
import { moodByDay } from './moodIndex'
import { CALM_BELOW, chunkText, EMOTION_TO_MOOD, MOODS, moodScores, topMood, valenceOf, type MoodId, type MoodScores } from './moods'
import { promptFor, promptsFor } from './prompts'
import { rank } from './search'

const GO_EMOTIONS = [
  'admiration', 'amusement', 'anger', 'annoyance', 'approval', 'caring', 'confusion', 'curiosity', 'desire',
  'disappointment', 'disapproval', 'disgust', 'embarrassment', 'excitement', 'fear', 'gratitude', 'grief', 'joy',
  'love', 'nervousness', 'optimism', 'pride', 'realization', 'relief', 'remorse', 'sadness', 'surprise', 'neutral',
]

const only = (mood: MoodId): MoodScores => {
  const s: MoodScores = { happy: 0, loved: 0, calm: 0, sad: 0, anxious: 0, angry: 0 }
  s[mood] = 1
  return s
}

function page(date: string, mood: MoodId, text = 'some words written down', vec?: number[]): PageMood {
  const scores = only(mood)
  return {
    pageId: `${date}-${mood}-${Math.random()}`,
    bookId: 'b1',
    date,
    mood,
    confidence: 1,
    scores,
    valence: valenceOf(scores),
    chunks: [{ text, vec: new Float32Array(vec ?? [1, 0, 0]) }],
    hash: '',
    version: 1,
    at: 0,
  }
}

const day = (base: Date, back: number) => {
  const d = new Date(base)
  d.setDate(d.getDate() - back)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

describe('moods', () => {
  it('maps every GoEmotions label to a mood', () => {
    expect(Object.keys(EMOTION_TO_MOOD).sort()).toEqual([...GO_EMOTIONS].sort())
    for (const m of Object.values(EMOTION_TO_MOOD)) expect(MOODS.map((x) => x.id)).toContain(m)
  })

  it('adds emotions up into moods that sum to 1', () => {
    const s = moodScores([
      { label: 'joy', score: 0.5 },
      { label: 'excitement', score: 0.2 },
      { label: 'sadness', score: 0.1 },
    ])
    expect(Object.values(s).reduce((a, b) => a + b, 0)).toBeCloseTo(1)
    expect(topMood(s).mood).toBe('happy')
    expect(s.happy).toBeCloseTo(0.7 / 0.8)
  })

  it('reads weak, mixed feelings as calm', () => {
    const weak = CALM_BELOW - 0.01
    const s = moodScores([
      { label: 'sadness', score: weak },
      { label: 'joy', score: weak / 2 },
    ])
    expect(topMood(s).mood).toBe('calm')
  })

  it('gives bright moods positive valence and heavy ones negative', () => {
    expect(valenceOf(only('happy'))).toBeGreaterThan(0)
    expect(valenceOf(only('loved'))).toBeGreaterThan(0)
    for (const m of ['sad', 'angry', 'anxious'] as const) expect(valenceOf(only(m))).toBeLessThan(0)
  })

  it('splits text into pieces without breaking sentences', () => {
    const sentence = 'One two three four five six seven eight nine ten.'
    const chunks = chunkText(Array(13).fill(sentence).join('  \n'), 60)
    expect(chunks).toHaveLength(3) // 6 + 6 + 1 sentences
    for (const c of chunks) expect(c.endsWith('.')).toBe(true)
    expect(chunkText('   ')).toEqual([])
    // One very long sentence still comes back whole.
    expect(chunkText(Array(100).fill('word').join(' '))).toHaveLength(1)
  })
})

describe('moodByDay', () => {
  it('groups pages by date and finds the day’s mood', () => {
    const days = moodByDay([
      page('2026-12-01', 'happy', 'a long and happy page about the day out'),
      page('2026-12-01', 'sad', 'short'),
      page('2026-12-02', 'angry'),
    ])
    expect(days.get('2026-12-01')!.mood).toBe('happy')
    expect(days.get('2026-12-01')!.pages).toHaveLength(2)
    expect(days.get('2026-12-02')!.mood).toBe('angry')
  })
})

describe('gentle care', () => {
  const today = new Date(2026, 11, 20)

  it('stays quiet with too few days, however heavy', () => {
    expect(needsCare([0, 1, 2].map((b) => page(day(today, b), 'sad')), today)).toBe(false)
  })

  it('shows after a heavy stretch', () => {
    const pages = [0, 2, 4, 6, 8].map((b) => page(day(today, b), b === 6 ? 'happy' : 'sad'))
    expect(needsCare(pages, today)).toBe(true)
  })

  it('stays quiet when the latest day was a good one', () => {
    const pages = [1, 2, 3, 4, 5].map((b) => page(day(today, b), 'anxious'))
    expect(needsCare([...pages, page(day(today, 0), 'happy')], today)).toBe(false)
  })

  it('ignores days older than the window', () => {
    const old = [20, 21, 22, 23].map((b) => page(day(today, b), 'sad'))
    expect(needsCare([...old, page(day(today, 0), 'sad')], today)).toBe(false)
  })

  it('stays quiet when only some days are heavy', () => {
    const pages = [0, 1, 2, 3, 4, 5].map((b) => page(day(today, b), b % 2 ? 'happy' : 'sad'))
    expect(needsCare(pages, today)).toBe(false)
  })
})

describe('smart search', () => {
  it('ranks by meaning, keeps the best piece of each page, and drops weak matches', () => {
    const exams = page('2026-12-01', 'anxious', 'Worried about my maths exam tomorrow', [0.9, 0.1, 0])
    const beach = page('2026-12-02', 'happy', 'A day at the beach', [0, 1, 0])
    const close = page('2026-12-03', 'calm', 'Studying at the library', [0.6, 0.4, 0])
    const hits = rank(new Float32Array([1, 0, 0]), 'exam', [beach, close, exams])
    expect(hits.map((h) => h.page)).toEqual([exams, close])
    expect(hits[0].snippet).toContain('exam')
  })

  it('nudges exact word matches up', () => {
    const a = page('2026-12-01', 'calm', 'went to Kyoto with Mei', [0.5, 0.5, 0])
    const b = page('2026-12-02', 'calm', 'went somewhere with someone', [0.52, 0.5, 0])
    expect(rank(new Float32Array([1, 0, 0]), 'Kyoto trip', [b, a])[0].page).toBe(a)
  })
})

describe('prompts', () => {
  it('starts with gentle prompts on a heavy stretch and bright ones on a good one', () => {
    expect(promptsFor(-0.8, 14)[0]).toMatch(/weighing on you/)
    expect(promptsFor(0.9, 14)[0]).toMatch(/going well/)
    expect(promptsFor(null, 14)[0]).toBe('Dear diary…')
  })

  it('follows the time of day', () => {
    expect(promptsFor(null, 7)[0]).toMatch(/good day/)
    expect(promptsFor(null, 23)[0]).toMatch(/letting go/)
    expect(promptsFor(null, 2)[0]).toMatch(/letting go/)
  })

  it('always gives a prompt, whatever the page number', () => {
    for (let i = 0; i < 40; i++) expect(promptFor(i, -1, 12)).toBeTruthy()
  })
})

describe('docText', () => {
  it('reads a page’s writing, one line per paragraph', () => {
    const doc = new Y.Doc()
    const body = doc.getXmlFragment('body')
    const para = (t: string) => {
      const p = new Y.XmlElement('paragraph')
      const x = new Y.XmlText()
      x.insert(0, t)
      x.insert(t.length, '!', { bold: true })
      p.insert(0, [x])
      return p
    }
    body.insert(0, [para('First'), new Y.XmlElement('paragraph'), new Y.XmlElement('paragraph'), para('Second')])
    expect(docText(doc)).toBe('First!\n\nSecond!')
    expect(docText(new Y.Doc())).toBe('')
  })
})
