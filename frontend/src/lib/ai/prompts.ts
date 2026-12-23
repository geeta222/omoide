/**
 * Writing prompts for an empty page. Simple on purpose: a few hand-written lists, picked by
 * how your recent pages felt and the time of day. (Written by people, not generated.)
 */
const ANY = [
  'Dear diary…',
  'What made you smile today?',
  'Something on your mind…',
  'Today I noticed…',
  'A little memory to keep…',
  'Three small good things from today…',
  'Who did you think about today?',
]
const MORNING = ['What would make today a good day?', 'How did you sleep, and what did you dream?', 'One thing you’re looking forward to…']
const NIGHT = ['What are you letting go of before sleep?', 'The best part of today was…', 'What would you tell yourself this morning?']
const BRIGHT = ['What’s going well that you want to remember?', 'Who would you like to thank today?', 'Capture this good feeling before it fades…']
const HEAVY = [
  'What’s weighing on you? You can just write it down here.',
  'One kind thing you could do for yourself tomorrow…',
  'Is there someone you could talk to about this?',
  'Write the thing you wish someone would say to you.',
]

/** `recent`: average valence of your last few pages (-1..+1), or null if unknown. */
export function promptsFor(recent: number | null, hour = new Date().getHours()): string[] {
  const mood = recent === null ? [] : recent <= -0.3 ? HEAVY : recent >= 0.4 ? BRIGHT : []
  const time = hour < 11 && hour >= 4 ? MORNING : hour >= 21 || hour < 4 ? NIGHT : []
  return [...mood, ...time, ...ANY]
}

export function promptFor(index: number, recent: number | null, hour?: number): string {
  const list = promptsFor(recent, hour)
  // Feelings first: on a heavy stretch, the first prompts are the gentle ones.
  return list[index % list.length]
}
