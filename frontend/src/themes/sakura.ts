import type { ThemeConfig } from './types'

const petal = (deg: number) =>
  `<path transform="rotate(${deg})" d="M0 -8 C-12 -18 -14 -34 -6 -42 L0 -36 L6 -42 C14 -34 12 -18 0 -8Z"/>`

const blossom = `
<svg viewBox="-50 -50 100 100" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="2.2">
  ${[0, 72, 144, 216, 288].map(petal).join('')}
  <circle r="5" fill="currentColor"/>
</svg>`

export const sakura: ThemeConfig = {
  id: 'sakura',
  name: 'Sakura',
  emoji: '🌸',
  tagline: 'Cherry blossoms, slowly falling',
  palette: {
    day: {
      bg: '#fdf1f4',
      bg2: '#f7dbe5',
      surface: 'rgba(255, 255, 255, 0.78)',
      paper: '#fffaf7',
      line: '#f1cbd7',
      text: '#4a2e38',
      muted: '#93707c',
      accent: '#d9668c',
      'accent-text': '#ffffff',
      border: '#f0cdd9',
      'cover-a': '#f4a3bc',
      'cover-b': '#c95c82',
      'cover-spine': '#a8476b',
      'cover-text': '#fff8ef',
      'cover-emblem': '#fff1c9',
    },
    night: {
      bg: '#1b1420',
      bg2: '#2b1d2d',
      surface: 'rgba(43, 31, 46, 0.82)',
      paper: '#2a2230',
      line: '#46374d',
      text: '#f3e4eb',
      muted: '#b398a6',
      accent: '#f29bb5',
      'accent-text': '#2b1620',
      border: '#45344b',
      'cover-a': '#6a3352',
      'cover-b': '#3b1a2e',
      'cover-spine': '#2c1222',
      'cover-text': '#fbe3ec',
      'cover-emblem': '#f2b8cb',
    },
  },
  cover: {
    emblem: blossom,
    texture:
      'radial-gradient(circle at 20% 30%, rgba(255,255,255,0.18) 0 1px, transparent 2px), radial-gradient(circle at 70% 80%, rgba(255,255,255,0.12) 0 1px, transparent 2px)',
  },
  particles: {
    kind: 'petal',
    colors: {
      day: ['#f9c5d5', '#f4a6bf', '#fbd9e3', '#ef8fae'],
      night: ['#c97a98', '#a85f7e', '#e2a2b9'],
    },
    density: 1.6,
    speed: 38,
  },
}
