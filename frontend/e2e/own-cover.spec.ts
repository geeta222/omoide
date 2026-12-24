import { expect, test, type Browser, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'

/**
 * Your own picture as a diary's cover: encrypted, on your shelf after a reload, and seen by
 * friends who have the whole diary, also after someone is removed (which changes the keys).
 */
const PICTURE = fileURLToPath(new URL('../public/art/covers/kitty-wine.jpg', import.meta.url))
const SHOTS = process.env.E2E_SHOTS
let n = 0

async function person(browser: Browser, name: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage()
  await page.goto('/')
  await page.getByLabel('Your name').fill(name)
  await page.getByLabel('Email').fill(`${name.toLowerCase()}-cover-${Date.now()}-${n++}@example.com`)
  await page.getByLabel('Password').fill('sakura-pass-1')
  await page.getByRole('button', { name: 'Create my diary' }).click()
  await expect(page.getByTestId('recovery-key')).toBeVisible({ timeout: 30_000 })
  await page.getByLabel('I saved my recovery key somewhere safe.').check()
  await page.getByRole('button', { name: 'Open my diary' }).click()
  await expect(page.getByRole('link', { name: /My Diary/ }).first()).toBeVisible()
  return page
}
const ownCover = (page: Page) => page.locator('[data-cover="own"]').first()
const hasPicture = (page: Page) =>
  expect.poll(() => ownCover(page).evaluate((el) => getComputedStyle(el).backgroundImage), { timeout: 20_000 }).toContain('blob:')

async function invite(owner: Page): Promise<string> {
  if (!(await owner.getByRole('button', { name: 'Make invite link' }).isVisible()))
    await owner.getByRole('button', { name: 'Share', exact: true }).click()
  await owner.getByRole('button', { name: 'Make invite link' }).click()
  const link = await owner.getByLabel('Invite link').inputValue()
  await owner.keyboard.press('Escape')
  return link
}
async function accept(friend: Page, link: string) {
  await friend.goto(link)
  await friend.getByRole('button', { name: 'Open the diary' }).click()
  await expect(friend).toHaveURL(/\/books\//)
}

test('your own picture as a cover', async ({ browser }) => {
  test.setTimeout(150_000)
  const aiko = await person(browser, 'Aiko')
  await aiko.getByRole('link', { name: /My Diary/ }).first().click()
  await expect(aiko.locator('[data-cover="theme"]').first()).toBeVisible()
  const sent: Buffer[] = []
  aiko.on('request', (r) => r.url().endsWith('/own-cover') && r.method() === 'PUT' && sent.push(r.postDataBuffer()!))
  await aiko.getByRole('button', { name: 'Decorate' }).click()
  await aiko.getByRole('tab', { name: 'Cover' }).click()

  // Not a picture: a clear message, and the cover stays.
  await aiko.getByLabel('Choose your own cover picture').setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') })
  await expect(aiko.getByText(/isn’t a picture/)).toBeVisible()

  const chooser = aiko.waitForEvent('filechooser')
  await aiko.getByRole('radio', { name: 'Your picture cover' }).click()
  await (await chooser).setFiles(PICTURE)
  await expect(aiko.locator('.cover-swing [data-cover="own"]')).toBeVisible()
  if (SHOTS) await aiko.screenshot({ path: `${SHOTS}/cover-panel.png` })
  const data = Buffer.from(JSON.parse(sent[0].toString()).data, 'base64')
  expect(data[0]).toBe(0xe1) // sealed, not a JPEG
  await aiko.keyboard.press('Escape')

  await aiko.reload()
  await hasPicture(aiko)
  await aiko.getByRole('button', { name: 'Back to shelf' }).click()
  await hasPicture(aiko)
  if (SHOTS) await aiko.screenshot({ path: `${SHOTS}/cover-shelf.png` })
  await aiko.getByRole('link', { name: /My Diary/ }).first().click()

  // Two friends with the whole diary see it.
  const mei = await person(browser, 'Mei')
  await accept(mei, await invite(aiko))
  await hasPicture(mei)
  const rahul = await person(browser, 'Rahul')
  await accept(rahul, await invite(aiko))
  await hasPicture(rahul)

  // Rahul is removed: the diary's keys change. Mei still sees the cover, fetched afresh.
  await aiko.reload()
  await aiko.getByRole('button', { name: 'Share', exact: true }).click()
  if (SHOTS) await aiko.screenshot({ path: `${SHOTS}/share.png` })
  const relocked = aiko.waitForResponse((r) => r.url().endsWith('/own-cover/key') && r.ok(), { timeout: 30_000 })
  const row = aiko.locator('li', { hasText: 'Rahul' })
  await row.getByRole('button', { name: /Remove/ }).click()
  await expect(row.getByText('Remove them now?')).toBeVisible()
  await row.getByRole('button', { name: 'Remove', exact: true }).click()
  await relocked
  await mei.evaluate(() => new Promise((ok) => {
    const r = indexedDB.open('omoide')
    r.onsuccess = () => { const t = r.result.transaction('stickers', 'readwrite'); t.objectStore('stickers').clear(); t.oncomplete = () => { r.result.close(); ok(null) } }
  }))
  await mei.reload()
  await hasPicture(mei)

  // Take it away again.
  await aiko.keyboard.press('Escape')
  await aiko.getByRole('button', { name: 'Decorate' }).click()
  await aiko.getByRole('tab', { name: 'Cover' }).click()
  await aiko.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(aiko.locator('.cover-swing [data-cover="theme"]')).toBeVisible()
  for (const p of [aiko, mei, rahul]) await p.context().close()
})
