import { expect, test, type Locator, type Page } from '@playwright/test'

/** On a phone, every menu fits on the screen (taller ones scroll inside themselves). */

const SHOTS = process.env.E2E_SHOTS // set to a folder to save screenshots for a visual check

async function signUp(page: Page) {
  await page.goto('/')
  await page.getByLabel('Your name').fill('Hana')
  await page.getByLabel('Email').fill(`hana-${Date.now()}@example.com`)
  await page.getByLabel('Password').fill('sakura-pass-1')
  await page.getByRole('button', { name: 'Create my diary' }).click()
  await expect(page.getByTestId('recovery-key')).toBeVisible({ timeout: 30_000 })
  await page.getByLabel('I saved my recovery key somewhere safe.').check()
  await page.getByRole('button', { name: 'Open my diary' }).click()
  await expect(page.getByRole('link', { name: /My Diary/ }).first()).toBeVisible()
}

/** What sticks out of the screen, or is cut off with no way to scroll to it. */
async function problems(menu: Locator, name: string) {
  await menu.page().waitForTimeout(100)
  // Wait for it (and whatever it sits in) to finish opening.
  await menu.evaluate(async (el) => {
    const moving: Animation[] = []
    for (let n: Element | null = el; n; n = n.parentElement) moving.push(...n.getAnimations())
    await Promise.all(moving.map((a) => a.finished.catch(() => {})))
  })
  if (SHOTS) await menu.page().screenshot({ path: `${SHOTS}/${menu.page().viewportSize()!.width}-${name}.png` })
  return menu.evaluate((el, name) => {
    const r = el.getBoundingClientRect()
    const out: string[] = []
    if (r.left < 0 || r.top < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1)
      out.push(`${name}: ${[r.left, r.top, r.right, r.bottom].map(Math.round)} in ${innerWidth}x${innerHeight}`)
    if (el.scrollWidth > el.clientWidth + 1) out.push(`${name}: too wide inside (${el.scrollWidth} > ${el.clientWidth})`)
    if (el.scrollHeight > el.clientHeight + 6 && !/auto|scroll/.test(getComputedStyle(el).overflowY))
      out.push(`${name}: cut off, no scrolling (${el.scrollHeight} > ${el.clientHeight})`)
    return out
  }, name)
}

for (const [width, height] of [[360, 640], [390, 844], [740, 360]]) {
  test(`menus fit on a ${width}x${height} phone`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await signUp(page)
    const bad: string[] = []

    const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    if ((await sideways()) > 0) bad.push('library scrolls sideways')
    await page.getByRole('button', { name: /settings/i }).first().click()
    bad.push(...(await problems(page.locator('.rise.absolute.top-full').first(), 'settings')))
    await page.keyboard.press('Escape')
    await page.mouse.click(3, height - 3)

    await page.getByRole('link', { name: /My Diary/ }).first().click()
    for (const name of ['Decorate', 'Diary settings', 'Share']) {
      await page.getByRole('button', { name, exact: true }).click()
      const pop = page.locator('.tool-pop')
      bad.push(...(await problems(pop, `cover-${name.replace(' ', '-').toLowerCase()}`)))
      await page.keyboard.press('Escape')
      await expect(pop).toHaveCount(0)
    }
    if ((await sideways()) > 0) bad.push('cover scrolls sideways')
    await page.getByRole('button', { name: 'Open My Diary' }).click()
    await expect(page.locator('.diary-text').first()).toBeVisible()
    await page.waitForTimeout(1500)

    await page.getByRole('button', { name: 'Tools', exact: true }).click()
    const blind = page.locator('.tool-blind-panel')
    bad.push(...(await problems(blind, 'tools')))
    const openers = blind.locator('button[aria-expanded]')
    const names = await openers.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? e.textContent ?? ''))
    expect(names.length).toBeGreaterThanOrEqual(7)
    for (const [i, name] of names.entries()) {
      await openers.nth(i).click()
      const pop = page.locator('.tool-pop')
      await expect(pop, name).toHaveCount(1)
      bad.push(...(await problems(pop, name.replace(/\W+/g, '-').toLowerCase())))
      await page.evaluate(() => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))
      await expect(pop, name).toHaveCount(0)
    }
    await page.getByRole('button', { name: 'Draw', exact: false }).first().click()
    bad.push(...(await problems(page.getByRole('toolbar', { name: 'Drawing tools' }), 'drawing')))
    await page.getByRole('button', { name: 'Tools', exact: true }).click()
    await page.waitForTimeout(500)
    await page.getByRole('button', { name: 'Done' }).click()
    await page.locator('.fixed.right-2 button').first().click()
    const bin = page.locator('.rise.absolute.bottom-full')
    bad.push(...(await problems(bin.first(), 'dustbin')))
    expect(bad).toEqual([])
  })
}
