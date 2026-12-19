import type { Page } from './api'

/** Today's date in the user's own time zone, as YYYY-MM-DD. */
export function localToday(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** New pages keep the look of the page before them. */
export function styleOf(page: Page | undefined) {
  return page ? { font: page.font, ink_color: page.ink_color, paper_style: page.paper_style } : {}
}
