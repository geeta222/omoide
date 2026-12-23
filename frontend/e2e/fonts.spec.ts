import { expect, test, type Page } from '@playwright/test'

/** The font menu changes only the picked words, or what you type next, unless you choose "Whole page". */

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
  await page.waitForTimeout(1500) // the cover finishes opening
}

const fontButton = (page: Page) => page.getByRole('button', { name: /^Font:/ })
const pageFont = (page: Page) =>
  page.locator('.diary-text').first().evaluate((el) => getComputedStyle(el).fontFamily.split(',')[0])

test.beforeEach(async ({ page }) => {
  await openDiary(page)
  await page.locator('.diary-text').first().click()
  await page.keyboard.type('first line')
  await page.keyboard.press('Enter')
  await page.keyboard.type('second line')
  await page.getByRole('button', { name: 'Tools', exact: true }).click()
  await page.waitForTimeout(500)
})

test('a font changes only the selected line', async ({ page }) => {
  const before = await pageFont(page)
  await page.locator('.diary-text p').nth(1).click({ clickCount: 3 })
  await fontButton(page).click()
  const times = page.getByRole('option', { name: /Times New Roman/ })
  await times.hover()
  expect(await pageFont(page)).toBe(before)
  await times.click()
  await expect(page.locator('.diary-text [data-font="times"]')).toHaveText('second line')
  expect(await pageFont(page)).toBe(before)
})

test('words selected before opening the tools stay selected', async ({ page }) => {
  const cord = page.getByRole('button', { name: 'Tools', exact: true })
  await cord.click() // put them away
  await page.waitForTimeout(500)
  await page.locator('.diary-text p').nth(0).click({ clickCount: 3 })
  await cord.click()
  await page.waitForTimeout(500)
  await fontButton(page).click()
  await page.getByRole('option', { name: /Times New Roman/ }).click()
  await expect(page.locator('.diary-text [data-font="times"]')).toHaveText('first line')
})

test('with nothing selected, a font is for what you type next', async ({ page }) => {
  const before = await pageFont(page)
  await fontButton(page).click()
  const times = page.getByRole('option', { name: /Times New Roman/ })
  await times.hover()
  expect(await pageFont(page)).toBe(before)
  await times.click()
  await page.waitForTimeout(200) // the cursor returns to the page
  await page.keyboard.type(' formal')
  await expect(page.locator('.diary-text [data-font="times"]')).toHaveText(' formal')
  expect(await pageFont(page)).toBe(before)
})

test('"Whole page" still changes the page', async ({ page }) => {
  await fontButton(page).click()
  await page.getByRole('radio', { name: 'Whole page' }).click()
  await page.getByRole('option', { name: /Times New Roman/ }).click()
  await expect.poll(() => pageFont(page)).toContain('Times New Roman')
  await expect(page.locator('.diary-text [data-font]')).toHaveCount(0)
})
