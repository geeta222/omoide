import type { BinPage } from '../components/Dustbin'

/**
 * A page and the other side of its sheet. The book opens on pages 1 and 2; turning page 2
 * shows page 3 on its back, so sheets are 2+3, 4+5, ... Page 1 is glued to the front cover
 * and the last page to the back cover, so they're single sides.
 */
export function binPage(list: { id: string }[], i: number, twoPages: boolean): BinPage {
  const back = i % 2 === 1 ? i + 1 : i - 1
  const other = back >= 1 && back < list.length ? list[back] : null
  return {
    id: list[i].id,
    number: i + 1,
    spine: twoPages && i % 2 === 0 ? 'right' : 'left',
    backOf: other ? { id: other.id, number: back + 1 } : null,
  }
}
