import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'

/** Pull the tools cord, unless the tools are already down (they stay down until the cord is tapped). */
async function pullTools(page: Page) {
  await page.waitForTimeout(250) // let the blind settle
  const cord = page.getByRole('button', { name: 'Tools' })
  if ((await cord.getAttribute('aria-expanded')) !== 'true') await cord.click()
  await expect(cord).toHaveAttribute('aria-expanded', 'true')
}


/**
 * Milestone 3 + 4, in real browsers:
 * - two people edit the same page live, with "X is here";
 * - read only really is read only;
 * - removing a friend locks them out instantly;
 * - writing offline syncs when the connection comes back;
 * - the server only ever stores ciphertext.
 */

const PASSWORD = 'sakura-pass-1'
let n = 0

async function person(browser: Browser, name: string): Promise<{ ctx: BrowserContext; page: Page; email: string }> {
  const ctx = await browser.newContext()
  const page = await ctx.newPage()
  // E2E_SLOW=2.5 runs the browsers 2.5x slower, like a busy CI machine.
  const slow = Number(process.env.E2E_SLOW)
  if (slow > 1) await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: slow })
  const email = `${name.toLowerCase()}-${Date.now()}-${n++}@example.com`
  await page.goto('/')
  await page.getByLabel('Your name').fill(name)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Create my diary' }).click()
  // Keys are made in the browser; the recovery key is shown once.
  await expect(page.getByTestId('recovery-key')).toHaveText(/^([0-9A-Z]{4}-){7}[0-9A-Z]{4}$/, { timeout: 30_000 })
  await page.getByLabel('I saved my recovery key somewhere safe.').check()
  await page.getByRole('button', { name: 'Open my diary' }).click()
  return { ctx, page, email }
}

async function openBook(page: Page, title = 'My Diary') {
  await page.getByRole('button', { name: `Open ${title}` }).click()
  await expect(page.locator('.diary-text').first()).toBeVisible()
}

/** The editable text of the n-th page of the open book. */
const pageText = (page: Page, i = 0) => page.locator('[data-page-id] .diary-text').nth(i)

async function write(page: Page, text: string, i = 0) {
  const editor = pageText(page, i)
  await editor.click()
  await page.keyboard.press('End')
  await page.keyboard.type(text, { delay: 15 })
}

async function invite(owner: Page, opts: { access: 'Read only' | 'Read + write'; onlyPage?: boolean }) {
  await pullTools(owner)
  await owner.getByRole('button', { name: 'Share', exact: true }).click()
  if (opts.onlyPage) await owner.getByRole('radio', { name: /Only page/ }).click()
  await owner.getByRole('radio', { name: opts.access }).click()
  await owner.getByRole('button', { name: 'Make invite link' }).click()
  const link = await owner.getByLabel('Invite link').inputValue()
  await owner.keyboard.press('Escape')
  expect(link).toMatch(/\/invite\/[\w-]+#k=/) // the key's secret rides in the #fragment
  return link
}

async function accept(friend: Page, link: string) {
  await friend.goto(link)
  await friend.getByRole('button', { name: 'Open the diary' }).click()
  await expect(friend).toHaveURL(/\/books\//)
}

function token(page: Page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('omoide-auth')!).state.token as string)
}

test('two people write on the same page live, and read only is read only', async ({ browser }) => {
  // Three sign-ups (each makes an RSA key pair, which can take seconds on a slow machine)
  // and a full key rotation: give the whole test more time. Each live-sync check still has 15 s.
  test.slow()
  const aiko = await person(browser, 'Aiko')
  await aiko.page.getByRole('link', { name: /My Diary/ }).first().click()
  await openBook(aiko.page)

  // --- Rahul joins with read + write ---
  const rahul = await person(browser, 'Rahul')
  await accept(rahul.page, await invite(aiko.page, { access: 'Read + write' }))
  await openBook(rahul.page)

  await write(aiko.page, 'Hello from Aiko. ')
  await expect(pageText(rahul.page)).toContainText('Hello from Aiko.')
  await write(rahul.page, 'Hi Aiko, Rahul here.')
  await expect(pageText(aiko.page)).toContainText('Hi Aiko, Rahul here.')

  // "Rahul is here", and his writing is marked with his name.
  await expect(aiko.page.getByText('Rahul is here')).toBeVisible()
  await expect(aiko.page.locator('[data-author-name="Rahul"]').first()).toBeVisible()
  await expect(aiko.page.locator('.paper.show-authors').first()).toBeVisible()

  // --- Mei joins read only ---
  const mei = await person(browser, 'Mei')
  await accept(mei.page, await invite(aiko.page, { access: 'Read only' }))
  await openBook(mei.page)
  await expect(pageText(mei.page)).toContainText('Rahul here.')
  await expect(pageText(mei.page)).toHaveAttribute('contenteditable', 'false')
  await pageText(mei.page).click()
  await mei.page.keyboard.type('Mei was not allowed to write this')
  await write(aiko.page, ' Still mine.')
  await expect(pageText(mei.page)).toContainText('Still mine.')
  await expect(pageText(aiko.page)).not.toContainText('not allowed')

  // --- the server only ever saw ciphertext ---
  const pageId = await pageText(aiko.page).evaluate((el) => el.closest('[data-page-id]')!.getAttribute('data-page-id'))
  const auth = { Authorization: `Bearer ${await token(aiko.page)}` }
  const updates = await aiko.page.request.get(`/api/pages/${pageId}/updates?after=0`, { headers: auth })
  const raw = Buffer.from(await updates.body())
  expect(raw.length).toBeGreaterThan(0)
  expect(raw.includes(Buffer.from('Hello from Aiko'))).toBe(false)
  expect(raw.includes(Buffer.from('Rahul here'))).toBe(false)
  // Every stored update is sealed: 0xE1 header (12 bytes of seq + length come first).
  expect(raw[12]).toBe(0xe1)

  // Mei's page connections from here on: a key change must not make her reconnect.
  let meiSockets = 0
  mei.page.on('websocket', (ws) => {
    if (ws.url().includes('/api/ws/pages/')) meiSockets++
  })

  // --- removing Rahul locks him out instantly ---
  await pullTools(aiko.page)
  await aiko.page.getByRole('button', { name: 'Share', exact: true }).click()
  const rahulRow = aiko.page.locator('li', { hasText: rahul.email })
  await rahulRow.getByRole('button', { name: 'Remove' }).click()
  await rahulRow.getByRole('button', { name: 'Remove' }).click()
  await aiko.page.keyboard.press('Escape') // close the Share panel (it opens over the left page)
  await expect(rahul.page.getByText(/isn’t shared with you any more|no longer have access/).first()).toBeVisible()
  // ...and his browser can no longer fetch anything from it.
  const rahulAuth = { Authorization: `Bearer ${await token(rahul.page)}` }
  expect((await rahul.page.request.get(`/api/pages/${pageId}/updates`, { headers: rahulAuth })).status()).toBe(404)

  // Rahul knew the keys, so Aiko's browser changes them: new book key, new page keys.
  const bookId = /\/books\/([\w-]+)/.exec(aiko.page.url())![1]
  await expect
    .poll(async () => {
      const book = await (await aiko.page.request.get(`/api/books/${bookId}`, { headers: auth })).json()
      return [book.key_version, book.needs_rekey]
    })
    .toEqual([2, false])
  // Mei is still shared with: she got the new key and keeps reading along.
  await write(aiko.page, ' After the key change.')
  await expect(pageText(mei.page)).toContainText('After the key change.')
  // She switched to the new key on her open connection: no reconnecting, so no pause.
  expect(meiSockets).toBe(0)

  for (const p of [aiko, rahul, mei]) await p.ctx.close()
})

test('writing offline syncs when the connection comes back', async ({ browser }) => {
  const aiko = await person(browser, 'Aiko')
  await aiko.page.getByRole('link', { name: /My Diary/ }).first().click()
  await openBook(aiko.page)
  const rahul = await person(browser, 'Rahul')
  await accept(rahul.page, await invite(aiko.page, { access: 'Read + write' }))
  await openBook(rahul.page)
  await write(aiko.page, 'Online first. ')
  await expect(pageText(rahul.page)).toContainText('Online first.')

  await rahul.ctx.setOffline(true)
  await write(rahul.page, 'Written on the train.')
  await expect(rahul.page.getByText(/Offline · saved on this device|Saved on this device/).first()).toBeVisible()
  await aiko.page.waitForTimeout(1500)
  await expect(pageText(aiko.page)).not.toContainText('on the train')

  await rahul.ctx.setOffline(false)
  await expect(pageText(aiko.page)).toContainText('Written on the train.', { timeout: 30_000 })

  for (const p of [aiko, rahul]) await p.ctx.close()
})

test('sharing one page shows only that page', async ({ browser }) => {
  const aiko = await person(browser, 'Aiko')
  await aiko.page.getByRole('link', { name: /My Diary/ }).first().click()
  await openBook(aiko.page)
  await write(aiko.page, 'Private left page.', 0)
  await write(aiko.page, 'Shared right page.', 1)
  await pageText(aiko.page, 1).click()

  const rahul = await person(browser, 'Rahul')
  await accept(rahul.page, await invite(aiko.page, { access: 'Read only', onlyPage: true }))
  await openBook(rahul.page)
  await expect(rahul.page.locator('[data-page-id] .diary-text')).toHaveCount(1)
  await expect(pageText(rahul.page)).toContainText('Shared right page.')
  await expect(rahul.page.getByText('Private left page.')).toHaveCount(0)

  for (const p of [aiko, rahul]) await p.ctx.close()
})

test('the laser pen draws a fading line that friends see live, in the colour picked', async ({ browser }) => {
  const aiko = await person(browser, 'Aiko')
  await aiko.page.getByRole('link', { name: /My Diary/ }).first().click()
  await openBook(aiko.page)
  await write(aiko.page, 'Look here.')

  // A read-only friend can still point: the laser is never saved, so it doesn't change the page.
  const mei = await person(browser, 'Mei')
  await accept(mei.page, await invite(aiko.page, { access: 'Read only' }))
  await openBook(mei.page)
  await expect(aiko.page.getByText('Mei is here')).toBeVisible()

  // Pick green, which also takes the pen out.
  await pullTools(aiko.page)
  await aiko.page.getByRole('button', { name: 'Laser colour' }).click()
  await aiko.page.getByLabel('Pick any laser colour').fill('#30d158')
  await aiko.page.keyboard.press('Escape') // close the colours (the tools stay down until the cord is tapped)
  await expect(aiko.page.getByRole('button', { name: 'Laser pen', pressed: true, includeHidden: true })).toHaveCount(1)

  const layer = aiko.page.getByTestId('laser-layer').first()
  const box = (await layer.boundingBox())!
  let drawing = true
  const draw = (async () => {
    while (drawing) {
      await aiko.page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.4)
      await aiko.page.mouse.down()
      for (let i = 0; i <= 20; i++) {
        await aiko.page.mouse.move(box.x + box.width * (0.2 + i * 0.03), box.y + box.height * (0.4 + Math.sin(i / 3) * 0.05))
      }
      await aiko.page.mouse.up()
    }
  })()

  /** How many clearly green pixels Mei's copy of page 1 shows. */
  const greenOnMei = () =>
    mei.page.getByTestId('laser-layer').first().evaluate((el) => {
      const c = el as HTMLCanvasElement
      const data = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
      let green = 0
      for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 60 && data[i + 1] > data[i] + 40) green++
      return green
    })
  await expect.poll(greenOnMei, { timeout: 15_000 }).toBeGreaterThan(50)
  drawing = false
  await draw

  // It fades away by itself, and the page's writing is untouched.
  await expect.poll(greenOnMei, { timeout: 5_000 }).toBe(0)
  await expect(pageText(mei.page)).toHaveText('Look here.')

  // Esc puts the pen away, and clicking the page writes again.
  await aiko.page.keyboard.press('Escape')
  await expect(aiko.page.getByRole('button', { name: 'Laser pen', pressed: false, includeHidden: true })).toHaveCount(1)
  await write(aiko.page, ' Still writing.')
  await expect(pageText(mei.page)).toContainText('Still writing.')
  expect(await aiko.page.evaluate(() => JSON.parse(localStorage.getItem('omoide-prefs')!).state.laserColor)).toBe('#30d158')
})

test('a diary opened without a connection stays open', async ({ browser }) => {
  const aiko = await person(browser, 'Aiko')
  await aiko.page.getByRole('link', { name: /My Diary/ }).first().click()
  await openBook(aiko.page)
  await write(aiko.page, 'Kept on this device.')
  await aiko.page.waitForTimeout(1500)

  // The API can't be reached (like opening the app with no signal). The diary we already have
  // must not be replaced by an error once the retries give up.
  await aiko.page.route('**/api/books/**', (r) => r.abort('internetdisconnected'))
  await aiko.page.reload()
  await openBook(aiko.page)
  await expect(pageText(aiko.page)).toContainText('Kept on this device.')
  await aiko.page.waitForTimeout(8000) // longer than the retries take
  await expect(aiko.page.getByText('This diary couldn’t be opened.')).toHaveCount(0)
  await expect(pageText(aiko.page)).toContainText('Kept on this device.')

  await aiko.ctx.close()
})
