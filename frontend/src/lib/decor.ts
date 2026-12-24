/**
 * Decorating a diary: covers (per diary, chosen by its owner), paper (per page) and the
 * background behind the book (personal: each person picks their own).
 *
 * Pictures live in /public/art. Paper styles are drawn in CSS + small SVGs so they stay
 * sharp at any page size (see index.css, "paper styles").
 */
import type { BackdropId, CoverId, PaperStyle } from './api'

export interface CoverDef {
  id: CoverId
  name: string
  /** A picture, or a CSS background for fabric covers. */
  image?: string
  background?: string
  /** Which part of the picture shows on the (portrait) cover. */
  position?: string
  /** Pixel art: keep the pixels sharp when scaled up. */
  pixel?: boolean
  /** Where the title label sits. */
  label: 'top' | 'middle' | 'bottom'
  /** The binding colour down the left edge. */
  spine: string
}

export const COVERS: CoverDef[] = [
  { id: 'theme', name: 'Theme colours', label: 'middle', spine: '' },
  { id: 'kitty-stripes', name: 'Striped kitty', image: '/art/covers/kitty-stripes.jpg', position: '60% 50%', label: 'top', spine: '#d86a92' },
  { id: 'kitty-wine', name: 'Sleepy kitty', image: '/art/covers/kitty-wine.jpg', position: '30% 50%', label: 'top', spine: '#5a0f2c' },
  { id: 'starry-night', name: 'Starry night', image: '/art/backdrops/starry-night.jpg', position: '78% 50%', label: 'middle', spine: '#0d1a4a' },
  { id: 'cherry-pixel', name: 'Pixel blossom', image: '/art/backdrops/cherry-pixel.jpg', position: '24% 50%', pixel: true, label: 'bottom', spine: '#8d4a5c' },
  { id: 'pink-tiles', name: 'Pink tiles', image: '/art/backdrops/pink-tiles.jpg', label: 'middle', spine: '#b54a72' },
  { id: 'clover', name: 'Clover picnic', image: '/art/backdrops/clover-picnic.jpg', position: '0% 50%', label: 'middle', spine: '#8fae5a' },
  { id: 'meadow', name: 'Sunny meadow', image: '/art/backdrops/meadow.jpg', position: '40% 50%', label: 'middle', spine: '#4d5e2c' },
  { id: 'ocean', name: 'Sea waves', image: '/art/backdrops/ocean.jpg', position: '62% 50%', label: 'top', spine: '#26324a' },
  {
    id: 'denim',
    name: 'Denim',
    background:
      'repeating-linear-gradient(55deg, rgba(255,255,255,0.07) 0 2px, transparent 2px 5px), repeating-linear-gradient(-35deg, rgba(0,0,0,0.08) 0 1px, transparent 1px 4px), linear-gradient(150deg, #5b8cc2, #2f5583)',
    label: 'middle',
    spine: '#24456d',
  },
  {
    id: 'gingham',
    name: 'Gingham',
    background:
      'linear-gradient(90deg, rgba(51,92,150,0.55) 50%, transparent 50%) 0 0 / 34px 34px, linear-gradient(rgba(51,92,150,0.55) 50%, transparent 50%) 0 0 / 34px 34px, #f3eee2',
    label: 'middle',
    spine: '#2c4f80',
  },
  { id: 'own', name: 'Your picture', label: 'middle', spine: '' }, // the picture: lib/ownCover.ts
]

export function getCover(id: string | undefined): CoverDef {
  return COVERS.find((c) => c.id === id) ?? COVERS[0]
}

export interface PaperDef {
  id: PaperStyle
  label: string
  hint: string
}

export const PAPERS: PaperDef[] = [
  { id: 'lined', label: 'Lined', hint: 'Classic ruled lines' },
  { id: 'plain', label: 'Plain', hint: 'Nothing but paper' },
  { id: 'dotted', label: 'Dotted', hint: 'A soft dot grid' },
  { id: 'grid', label: 'Grid', hint: 'Squared, like a notebook' },
  { id: 'handmade', label: 'Handmade', hint: 'Textured cotton paper' },
  { id: 'kraft', label: 'Kraft', hint: 'Brown paper bag' },
  { id: 'sakura-frame', label: 'Sakura frame', hint: 'Flower border and binder rings' },
  { id: 'scrapbook', label: 'Scrapbook', hint: 'Denim stars and a gold clip' },
]

export interface BackdropDef {
  id: BackdropId
  name: string
  image?: string
  pixel?: boolean
  /** Dark pictures get light text on the bars. */
  dark?: boolean
}

export const BACKDROPS: BackdropDef[] = [
  { id: 'theme', name: 'Theme colours' },
  { id: 'starry-night', name: 'Starry night', image: '/art/backdrops/starry-night.jpg', dark: true },
  { id: 'cherry-pixel', name: 'Pixel blossom', image: '/art/backdrops/cherry-pixel.jpg', pixel: true },
  { id: 'meadow', name: 'Sunny meadow', image: '/art/backdrops/meadow.jpg' },
  { id: 'ocean', name: 'Sea waves', image: '/art/backdrops/ocean.jpg', dark: true },
  { id: 'clover-picnic', name: 'Clover picnic', image: '/art/backdrops/clover-picnic.jpg' },
  { id: 'scrapbook-desk', name: 'Scrapbook desk', image: '/art/backdrops/scrapbook-desk.jpg' },
  { id: 'clips-and-stars', name: 'Clips & stars', image: '/art/backdrops/clips-and-stars.jpg' },
  { id: 'pink-tiles', name: 'Pink tiles', image: '/art/backdrops/pink-tiles.jpg' },
  { id: 'sketch-stars', name: 'Sketched stars', image: '/art/backdrops/sketch-stars.jpg' },
  { id: 'sunshine', name: 'Sunshine', image: '/art/backdrops/sunshine.jpg' },
  { id: 'own', name: 'Your own picture' },
]

export function getBackdrop(id: string | undefined): BackdropDef {
  return BACKDROPS.find((b) => b.id === id) ?? BACKDROPS[0]
}
