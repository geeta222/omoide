import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'

/** Pull the tools cord, unless the tools are already down (they roll up after each pick). */
async function pullTools(page: Page) {
  await page.waitForTimeout(250) // let a roll-up from the last pick finish
  const cord = page.getByRole('button', { name: 'Tools' })
  if ((await cord.getAttribute('aria-expanded')) !== 'true') await cord.click()
  await expect(cord).toHaveAttribute('aria-expanded', 'true')
}


/**
 * Decorating: a cover from the collection, paper styles per page, and a personal
 * background picture (a built-in one, or your own kept on this device).
 */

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
}

/** The background saved in your account settings. */
async function savedBackdrop(page: Page) {
  const me = await page.evaluate(async () => {
    const token = JSON.parse(localStorage.getItem('omoide-auth')!).state.token
    return (await fetch('/api/me', { headers: { Authorization: `Bearer ${token}` } })).json()
  })
  return [me.settings.backdrop, me.settings.backdrop_soften]
}

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` })
}

test('pick a cover, paper and background for your writing space', async ({ page }) => {
  await signUp(page)

  // A new diary can start with a cover from the collection.
  await page.getByRole('button', { name: 'New diary' }).click()
  await page.getByLabel('Name your diary').fill('Night thoughts')
  await page.getByRole('radio', { name: 'Starry night cover' }).click()
  await page.getByRole('button', { name: 'Create' }).click()
  await expect(page.locator('[data-cover="starry-night"]')).toBeVisible()
  await shot(page, 'shelf')

  // Change the first diary's cover from inside it.
  await page.getByRole('link', { name: /My Diary/ }).first().click()
  await page.getByRole('button', { name: 'Decorate' }).click()
  await page.getByRole('tab', { name: 'Cover' }).click()
  await shot(page, 'covers')
  await page.getByRole('radio', { name: 'Striped kitty cover' }).click()
  await expect(page.locator('.cover-swing [data-cover="kitty-stripes"]')).toBeVisible()
  await page.keyboard.press('Escape')

  // Background: a picture behind the book, kept in your account settings (picked on the cover).
  await page.getByRole('button', { name: 'Decorate' }).click()
  await page.getByRole('tab', { name: 'Background' }).click()
  await shot(page, 'backgrounds')
  await page.getByRole('radio', { name: 'Starry night background' }).click()
  await expect(page.getByTestId('backdrop')).toBeVisible()
  await page.getByLabel('Soften the background').fill('10')
  await page.keyboard.press('Escape')
  await expect.poll(() => savedBackdrop(page)).toEqual(['starry-night', 10])

  await page.getByRole('button', { name: 'Open My Diary' }).click()
  await expect(page.locator('.diary-text').first()).toBeVisible()

  // Paper: the sakura frame on this page, then on every page.
  await pullTools(page)
  await page.getByRole('button', { name: /^Paper style/ }).click()
  await page.getByRole('radio', { name: 'Sakura frame paper' }).click()
  await expect(page.locator('.diary-page .paper.paper-sakura-frame')).toHaveCount(1)
  await shot(page, 'papers')
  // Picking a paper puts the tools away; open them again to use it everywhere.
  await pullTools(page)
  await page.getByRole('button', { name: /^Paper style/ }).click()
  await page.getByRole('button', { name: 'Use on every page' }).click()
  await expect(page.locator('.diary-page .paper.paper-sakura-frame')).toHaveCount(2)
  await page.keyboard.press('Escape')

  // Writing still works on decorated paper.
  await page.locator('.diary-text').first().click()
  await page.keyboard.type('Writing under the stars.')
  await expect(page.locator('.diary-text').first()).toContainText('Writing under the stars.')
  await shot(page, 'starry-sakura')

  // Scrapbook paper, then a different background (back on the cover).
  await pullTools(page)
  await page.getByRole('button', { name: /^Paper style/ }).click()
  await page.getByRole('radio', { name: 'Scrapbook paper' }).click()
  await page.keyboard.press('Escape')
  await shot(page, 'scrapbook')
  await page.getByRole('button', { name: 'Close book' }).click()
  await page.getByRole('button', { name: 'Decorate' }).click()
  await page.getByRole('radio', { name: 'Clips & stars background' }).click()
  await page.keyboard.press('Escape')

  // Your own picture: stays on this device, survives a reload.
  await page.getByRole('button', { name: 'Decorate' }).click()
  const icon = fileURLToPath(new URL('../public/icon-512.png', import.meta.url))
  await page.getByLabel('Choose your own background picture').setInputFiles(icon)
  await expect(page.getByRole('radio', { name: 'Your own picture background' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.locator('.backdrop-picture')).toHaveAttribute('style', /blob:/)
  // Once the choice is saved (account + this device), it survives a reload.
  await expect.poll(() => savedBackdrop(page)).toEqual(['own', 10])
  await page.waitForTimeout(1500)
  await page.reload()
  await page.getByRole('button', { name: 'Open My Diary' }).click()
  await expect(page.locator('.backdrop-picture')).toHaveAttribute('style', /blob:/)
  await expect(page.locator('.diary-page .paper.paper-scrapbook')).toHaveCount(1)
})
