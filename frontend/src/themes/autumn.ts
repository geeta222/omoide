import type { ThemeConfig } from './types'

const maple = `
<svg viewBox="-50 -50 100 100" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round">
  <path d="M0 -42 L7 -24 L20 -30 L16 -12 L34 -16 L26 -2 L38 4 L18 10 L22 22 L4 16 L2 30 L0 40 L-2 30 L-4 16 L-22 22 L-18 10 L-38 4 L-26 -2 L-34 -16 L-16 -12 L-20 -30 L-7 -24 Z"/>
  <path d="M0 40 L0 -30 M0 8 L-20 -6 M0 8 L20 -6"/>
</svg>`

export const autumn: ThemeConfig = {
  id: 'autumn',
  name: 'Autumn',
  emoji: '🍁',
  tagline: 'Warm maple leaves drifting down',
  palette: {
    day: {
      bg: '#fbf3e8',
      bg2: '#f2dcc0',
      surface: 'rgba(255, 250, 242, 0.8)',
      paper: '#fffbf3',
      line: '#ebd2b2',
      text: '#4a3020',
      muted: '#8f6d53',
      accent: '#c0602a',
      'accent-text': '#ffffff',
      border: '#e8cfb0',
      'cover-a': '#b9602f',
      'cover-b': '#6e2f14',
      'cover-spine': '#55240f',
      'cover-text': '#fbecd6',
      'cover-emblem': '#f3c776',
    },
    night: {
      bg: '#1a1411',
      bg2: '#2a1e17',
      surface: 'rgba(42, 32, 25, 0.84)',
      paper: '#29211b',
      line: '#47382c',
      text: '#f2e4d4',
      muted: '#b89c82',
      accent: '#e8894a',
      'accent-text': '#2a1406',
      border: '#463628',
      'cover-a': '#5e2f17',
      'cover-b': '#2c140a',
      'cover-spine': '#200d05',
      'cover-text': '#f6dfc2',
      'cover-emblem': '#d9a25a',
    },
  },
  cover: {
    emblem: maple,
    texture:
      'repeating-linear-gradient(45deg, rgba(0,0,0,0.05) 0 2px, transparent 2px 6px), repeating-linear-gradient(-45deg, rgba(255,255,255,0.04) 0 2px, transparent 2px 7px)',
  },
  particles: {
    kind: 'leaf',
    colors: {
      day: ['#d2691e', '#c0392b', '#e59b2f', '#a0522d', '#e8b04a'],
      night: ['#8f4a1c', '#7d2a20', '#a26b23', '#6f3a20'],
    },
    density: 1.1,
    speed: 46,
  },
}
