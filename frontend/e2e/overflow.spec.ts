import { expect, test, type Page } from '@playwright/test'

/** Writing that doesn't fit on a page carries on on the next one. Nothing is lost, doubled or reordered. */

async function openDiary(page: Page) {
  await page.goto('/')
  await page.getByLabel('Your name').fill('Hana')
  await page.getByLabel('Email').fill(`hana-${Date.now()}@example.com`)
  await page.getByLabel('Password').fill('sakura-pass-1')
  await page.getByRole('button', { name: 'Create my diary' }).click()
  await expect(page.getByTestId('recovery-key')).toBeVisible({ timeout: 30_000 })
  await page.getByLabel('I saved my recovery key somewhere safe.').check()
  await page.getByRole('button', { name: 'Open my diary' }).click()
  await page.getByRole('link', { name: /My Diary/ }).first().click()
  await page.getByRole('button', { name: 'Open My Diary' }).click()
  await expect(page.locator('.diary-text').first()).toBeVisible()
  await page.waitForTimeout(1500)
}
const paste = (page: Page, text: string, html = '') =>
  page.evaluate(([text, html]) => {
    const d = new DataTransfer()
    d.setData('text/plain', text)
    if (html) d.setData('text/html', html)
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }))
  }, [text, html])

/** Every page's lines of writing, in order. */
const pagesText = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.diary-page .diary-text')].map((t) =>
      [...t.querySelectorAll('p, h1, h2, h3')].map((p) => (p.textContent ?? '').trim()).filter(Boolean),
    ),
  )
/** The cursor has arrived, and no page on screen is too full. */
async function settled(page: Page) {
  let before = ''
  await expect
    .poll(
      async () => {
        const now = JSON.stringify(await pagesText(page))
        const same = now === before
        before = now
        const ok = await page.evaluate(
          () =>
            !!document.querySelector('.ProseMirror-focused') &&
            [...document.querySelectorAll('.paper-body')].every((b) => b.scrollHeight <= b.clientHeight + 1),
        )
        return same && ok
      },
      { timeout: 40_000, intervals: [2600] },
    )
    .toBe(true)
}
const lines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}`)
const writing = (page: Page, i: number) => page.locator('.diary-page .diary-text').nth(i)

test.beforeEach(async ({ page }) => {
  await openDiary(page)
  await writing(page, 0).click()
})

test('typing carries on over the pages', async ({ page }) => {
  for (const l of lines(30)) {
    await page.keyboard.type(l)
    await page.keyboard.press('Enter')
  }
  await page.keyboard.type('last')
  await settled(page)
  const got = await pagesText(page)
  expect(got.flat()).toEqual([...lines(30), 'last'])
  expect(got[1].length).toBeGreaterThan(3)
  await expect(writing(page, 1)).toBeFocused()
})

test('a line below the cursor does not stop you (empty or not)', async ({ page }) => {
  await paste(page, [...lines(21), 'below'].join('\n'))
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('End')
  await page.keyboard.type(' ' + '1'.repeat(200) + ' end')
  await settled(page)
  const all = (await pagesText(page)).flat().join('')
  expect(all).toBe(lines(21).join('') + ' ' + '1'.repeat(200) + ' endbelow')
  // The paragraph cut in two joins up on the next page, however often more is pushed over.
  await page.keyboard.type('X')
  expect((await pagesText(page)).flat().join('')).toContain(' endXbelow')
})

test('a long numbered list carries on, and goes on counting', async ({ page }) => {
  await page.keyboard.type('1. ')
  for (const l of lines(30)) {
    await page.keyboard.type(l)
    await page.keyboard.press('Enter')
  }
  await settled(page)
  const got = await pagesText(page)
  expect(got.flat()).toEqual(lines(30))
  await expect(writing(page, 1).locator('ol')).toHaveAttribute('start', String(got[0].length + 1))
})

test('a paste longer than the book adds pages and keeps its styling', async ({ page }) => {
  await page.keyboard.type('start end')
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft')
  const html = `<h2>Title</h2>${lines(70).map((l) => `<p><b>${l}</b></p>`).join('')}<ul><li>one</li><li>two</li></ul>`
  await paste(page, 'x', html)
  await settled(page)
  const got = await pagesText(page)
  expect(got.length).toBe(4)
  expect(got.flat().filter((l) => l.startsWith('line'))).toEqual(lines(70))
  expect(got.flat().join(' ')).toMatch(/^start.*Title line 1 .*line 70 one two\s*end$/)
  await expect(writing(page, 2).locator('strong').first()).toBeVisible()
  await page.keyboard.type('HERE') // the cursor is after the paste
  expect((await pagesText(page)).flat().join(' ')).toMatch(/two\s*HERE\s*end$/)
})

test('writing already on the next page moves down, and undo never doubles anything', async ({ page }) => {
  await writing(page, 1).click()
  await page.keyboard.type('already here')
  await writing(page, 0).click()
  await paste(page, lines(25).join('\n'))
  await settled(page)
  expect((await pagesText(page)).flat()).toEqual([...lines(25), 'already here'])
  await writing(page, 0).click()
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(500)
  const after = (await pagesText(page)).flat()
  expect(new Set(after).size).toBe(after.length)
  expect(after).toContain('already here')
})

test('typing in the middle of a full page keeps your cursor there', async ({ page }) => {
  await paste(page, lines(22).join('\n'))
  await settled(page)
  await writing(page, 0).locator('p').first().click()
  await page.keyboard.press('End')
  await page.waitForTimeout(100) // the browser reports a moved cursor a moment later
  await page.keyboard.press('Enter')
  await page.keyboard.type('new')
  await expect(writing(page, 0)).toBeFocused()
  expect((await pagesText(page)).flat()).toEqual(['line 1', 'new', ...lines(22).slice(1)])
})

test('arrow keys walk between pages', async ({ page }) => {
  await page.keyboard.type('one')
  await page.keyboard.press('ArrowDown')
  await expect(writing(page, 1)).toBeFocused()
  await page.keyboard.type('two')
  await page.keyboard.press('ArrowUp')
  await expect(writing(page, 0)).toBeFocused()
  await page.keyboard.type('!')
  expect(await pagesText(page)).toEqual([['one!'], ['two']])
})

test('offline on the last page, nothing is lost', async ({ page, context }) => {
  await writing(page, 1).click()
  await context.setOffline(true)
  await paste(page, lines(30).join('\n'))
  await page.waitForTimeout(1000)
  expect((await pagesText(page)).flat()).toEqual(lines(30))
  await context.setOffline(false)
  await page.waitForTimeout(500)
  await page.keyboard.type('!')
  await settled(page)
  const got = await pagesText(page)
  expect(got.length).toBe(4)
  expect(got.flat()).toEqual([...lines(29), 'line 30!'])
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })
  test('typing and a long paste turn the pages', async ({ page }) => {
    await page.keyboard.type('hello')
    await page.keyboard.press('Enter')
    await paste(page, lines(50).join('\n'))
    await page.keyboard.type(' done') // typed while the pages turn
    await settled(page)
    expect((await pagesText(page)).flat()).toEqual(['hello', ...lines(49), 'line 50 done'])
  })
})
