import { expect, test, type Browser, type Page } from '@playwright/test'

/**
 * Milestone 4 account safety, in real browsers:
 * - the recovery key resets a forgotten password and opens the diaries on a new device;
 * - a new device is linked with the code from an old one, and reads the encrypted diary.
 */

const PASSWORD = 'sakura-pass-1'

async function signUp(browser: Browser, name: string) {
  const ctx = await browser.newContext()
  const page = await ctx.newPage()
  const email = `${name.toLowerCase()}-${Date.now()}@example.com`
  await page.goto('/')
  await page.getByLabel('Your name').fill(name)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Create my diary' }).click()
  const key = page.getByTestId('recovery-key')
  await expect(key).toHaveText(/-/, { timeout: 30_000 })
  const recoveryKey = (await key.textContent())!.trim()
  await page.getByLabel('I saved my recovery key somewhere safe.').check()
  await page.getByRole('button', { name: 'Open my diary' }).click()
  return { ctx, page, email, recoveryKey }
}

async function writeInDiary(page: Page, text: string) {
  await page.getByRole('link', { name: /My Diary/ }).first().click()
  await page.getByRole('button', { name: 'Open My Diary' }).click()
  const editor = page.locator('[data-page-id] .diary-text').first()
  await editor.click()
  await page.keyboard.type(text, { delay: 10 })
  await expect(page.getByText('Saved', { exact: true }).first()).toBeVisible()
}

async function readDiary(page: Page) {
  await page.getByRole('link', { name: /My Diary/ }).first().click()
  await page.getByRole('button', { name: 'Open My Diary' }).click()
  return page.locator('[data-page-id] .diary-text').first()
}

test('the recovery key resets a forgotten password and opens the diary on a new device', async ({ browser }) => {
  const aiko = await signUp(browser, 'Aiko')
  await writeInDiary(aiko.page, 'Only I can read this.')

  const laptop = await (await browser.newContext()).newPage()
  await laptop.goto('/')
  await laptop.getByRole('tab', { name: 'Log in' }).click()
  await laptop.getByRole('button', { name: 'Forgot your password?' }).click()
  await laptop.getByLabel('Email').fill(aiko.email)
  await laptop.getByLabel('Recovery key').fill(aiko.recoveryKey.toLowerCase()) // typing it sloppily is fine
  await laptop.getByLabel('New password').fill('brand-new-pass-2')
  await laptop.getByRole('button', { name: 'Set new password' }).click()

  await expect(await readDiary(laptop)).toContainText('Only I can read this.')
})

test('a new device is linked with the code from an old one', async ({ browser }) => {
  const aiko = await signUp(browser, 'Aiko')
  await writeInDiary(aiko.page, 'Linked devices read this.')

  // New device: logging in is not enough, the diary is encrypted.
  const tablet = await (await browser.newContext()).newPage()
  await tablet.goto('/')
  await tablet.getByRole('tab', { name: 'Log in' }).click()
  await tablet.getByLabel('Email').fill(aiko.email)
  await tablet.getByLabel('Password').fill(PASSWORD)
  await tablet.getByRole('button', { name: 'Open my diary' }).click()
  await expect(tablet.getByText('Open your diaries here')).toBeVisible()
  const qr = tablet.getByAltText('QR code to link this device')
  await expect(qr).toHaveAttribute('data-link', /\/link#id=.+&k=.+/)
  const link = (await qr.getAttribute('data-link'))!
  const code = (await tablet.getByTestId('link-code').textContent())!.trim()

  // Old device: Settings → Link a new device → paste the link → check the code → yes.
  await aiko.page.goto('/')
  await aiko.page.getByRole('button', { name: 'Settings' }).click()
  await aiko.page.getByRole('button', { name: /Link a new device/ }).click()
  await aiko.page.getByPlaceholder('…or paste the link').fill(link)
  await aiko.page.getByRole('button', { name: 'Use' }).click()
  await expect(aiko.page.getByTestId('link-code')).toHaveText(code)
  await aiko.page.getByRole('button', { name: 'Yes, link it' }).click()
  await expect(aiko.page.getByText('Your other device can open your diaries now.')).toBeVisible()

  // The new device picks up the key and reads the diary.
  await expect(tablet.getByText('Open your diaries here')).toHaveCount(0, { timeout: 15_000 })
  await expect(await readDiary(tablet)).toContainText('Linked devices read this.')
})
