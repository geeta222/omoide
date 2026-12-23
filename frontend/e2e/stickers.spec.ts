import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'

/** Pull the tools cord, unless the tools are already down (they roll up after each pick). */
async function pullTools(page: Page) {
  await page.waitForTimeout(250) // let a roll-up from the last pick finish
  const cord = page.getByRole('button', { name: 'Tools' })
  if ((await cord.getAttribute('aria-expanded')) !== 'true') await cord.click()
  await expect(cord).toHaveAttribute('aria-expanded', 'true')
}


/**
 * Milestone 2, in real browsers:
 * - drawing with pen, highlighter and eraser, with undo, synced live and kept after a reload;
 * - starter-pack stickers: stick, move, turn, peel off;
 * - your own picture: pasted, background removed, uploaded encrypted, seen by a friend;
 * - a read-only friend can look but not draw or stick.
 */

const PASSWORD = 'sakura-pass-1'
const SHOTS = process.env.E2E_SHOTS
let n = 0

async function person(browser: Browser, name: string): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext()
  const page = await ctx.newPage()
  // E2E_SLOW=2.5 runs the browsers 2.5x slower, like a busy CI machine.
  const slow = Number(process.env.E2E_SLOW)
  if (slow > 1) await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: slow })
  await page.goto('/')
  await page.getByLabel('Your name').fill(name)
  await page.getByLabel('Email').fill(`${name.toLowerCase()}-${Date.now()}-${n++}@example.com`)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Create my diary' }).click()
  await expect(page.getByTestId('recovery-key')).toBeVisible({ timeout: 30_000 })
  await page.getByLabel('I saved my recovery key somewhere safe.').check()
  await page.getByRole('button', { name: 'Open my diary' }).click()
  return { ctx, page }
}

async function openBook(page: Page) {
  await page.getByRole('button', { name: 'Open My Diary' }).click()
  await expect(page.locator('.diary-text').first()).toBeVisible()
}

async function invite(owner: Page, access: 'Read only' | 'Read + write') {
  await pullTools(owner)
  await owner.getByRole('button', { name: 'Share', exact: true }).click()
  await owner.getByRole('radio', { name: access }).click()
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

const firstPage = (page: Page) => page.locator('.diary-page').first()
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` })
}

/** Drag across the first page, from (x0,y0) to (x1,y1) in fractions of the page. */
async function drag(page: Page, from: [number, number], to: [number, number], steps = 15) {
  const box = (await page.getByTestId('ink-layer').first().boundingBox())!
  await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1])
  await page.mouse.down()
  for (let i = 1; i <= steps; i++) {
    const t = i / steps
    await page.mouse.move(
      box.x + box.width * (from[0] + (to[0] - from[0]) * t),
      box.y + box.height * (from[1] + (to[1] - from[1]) * t + Math.sin(t * 6) * 0.01),
    )
  }
  await page.mouse.up()
}

/** A pink heart-ish blob on a plain white background, as a PNG file (like a copied Pinterest picture). */
async function pinkPicture(page: Page): Promise<number[]> {
  return page.evaluate(async () => {
    const c = document.createElement('canvas')
    c.width = 240
    c.height = 200
    const g = c.getContext('2d')!
    g.fillStyle = '#ffffff'
    g.fillRect(0, 0, 240, 200)
    g.fillStyle = '#e85d8f'
    g.beginPath()
    g.arc(90, 90, 50, 0, Math.PI * 2)
    g.arc(150, 90, 50, 0, Math.PI * 2)
    g.fill()
    const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png'))
    return [...new Uint8Array(await blob.arrayBuffer())]
  })
}

test('draw and stick stickers together, live, encrypted, and kept after a reload', async ({ browser }) => {
  test.slow() // two sign-ups (key generation) and a lot of drawing
  const aiko = await person(browser, 'Aiko')
  await aiko.page.getByRole('link', { name: /My Diary/ }).first().click()
  await openBook(aiko.page)

  const mei = await person(browser, 'Mei')
  await accept(mei.page, await invite(aiko.page, 'Read + write'))
  await openBook(mei.page)
  await expect(aiko.page.getByText('Mei is here')).toBeVisible()

  // ---- drawing ----
  await aiko.page.locator('.diary-text').first().click() // page 1 is the one being decorated
  await pullTools(aiko.page)
  await aiko.page.getByRole('button', { name: 'Draw' }).click()
  const tools = aiko.page.getByRole('toolbar', { name: 'Drawing tools' })
  await tools.getByLabel('Any ink colour').fill('#d94b7b')
  await drag(aiko.page, [0.15, 0.3], [0.8, 0.35])
  await tools.getByRole('radio', { name: 'Highlighter' }).click()
  await drag(aiko.page, [0.15, 0.5], [0.8, 0.5])
  const meiInk = firstPage(mei.page).locator('[data-testid="ink-layer"] path')
  await expect(meiInk).toHaveCount(2)
  await expect(meiInk.first()).toHaveAttribute('fill', '#d94b7b')
  await expect(firstPage(mei.page).locator('.ink-marker')).toHaveCount(1)

  // The eraser rubs out a whole line; undo brings it back. Friends see both.
  await tools.getByRole('radio', { name: 'Eraser' }).click()
  await drag(aiko.page, [0.45, 0.42], [0.45, 0.58], 6)
  await expect(meiInk).toHaveCount(1)
  await aiko.page.getByRole('button', { name: 'Undo drawing' }).click()
  await expect(meiInk).toHaveCount(2)
  await shot(aiko.page, 'drawing')
  await aiko.page.getByRole('button', { name: 'Done' }).click()
  await expect(aiko.page.getByRole('button', { name: 'Draw', pressed: false, includeHidden: true })).toHaveCount(1)

  // Writing still works with drawing on the page.
  await aiko.page.locator('.diary-text').first().click()
  await aiko.page.keyboard.type('A cherry day.')
  await expect(mei.page.locator('.diary-text').first()).toContainText('A cherry day.')

  // ---- starter-pack stickers ----
  await pullTools(aiko.page)
  await aiko.page.getByRole('button', { name: 'Stickers' }).click()
  await shot(aiko.page, 'tray')
  await aiko.page.getByRole('button', { name: 'Cherries sticker' }).click()
  const aikoSticker = firstPage(aiko.page).getByTestId('sticker')
  await expect(aikoSticker).toHaveCount(1)
  const meiSticker = firstPage(mei.page).getByTestId('sticker')
  await expect(meiSticker).toHaveCount(1)
  await expect(meiSticker.locator('img')).toHaveAttribute('src', '/art/stickers/cherries.svg')

  // Move it: Mei sees it arrive where Aiko put it down.
  const before = (await meiSticker.boundingBox())!
  const s = (await aikoSticker.boundingBox())!
  await aiko.page.mouse.move(s.x + s.width / 2, s.y + s.height / 2)
  await aiko.page.mouse.down()
  await aiko.page.mouse.move(s.x + s.width / 2 - 60, s.y + s.height / 2 + 80, { steps: 8 })
  await aiko.page.mouse.up()
  await expect.poll(async () => Math.round((await meiSticker.boundingBox())!.y - before.y)).toBeGreaterThan(40)

  // Turn and grow it with the round handle.
  const widthBefore = (await aikoSticker.boundingBox())!.width
  const handle = (await aiko.page.getByTestId('sticker-turn').boundingBox())!
  await aiko.page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await aiko.page.mouse.down()
  await aiko.page.mouse.move(handle.x + 60, handle.y + 10, { steps: 8 })
  await aiko.page.mouse.up()
  await expect.poll(async () => (await aikoSticker.boundingBox())!.width).toBeGreaterThan(widthBefore + 10)

  // A second sticker, then peel it off again.
  await pullTools(aiko.page)
  await aiko.page.getByRole('button', { name: 'Stickers' }).click()
  await aiko.page.getByRole('button', { name: 'Jelly star sticker' }).click()
  await expect(meiSticker).toHaveCount(2)
  await aiko.page.getByRole('button', { name: 'Peel off sticker' }).click()
  await expect(meiSticker).toHaveCount(1)

  // ---- your own picture, pasted: cut out, encrypted, shared ----
  const png = await pinkPicture(aiko.page)
  await aiko.page.locator('.diary-text').first().evaluate((el, bytes) => {
    const dt = new DataTransfer()
    dt.items.add(new File([new Uint8Array(bytes)], 'pinterest.png', { type: 'image/png' }))
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  }, png)
  const editor = aiko.page.getByRole('dialog', { name: 'Make a sticker' })
  await expect(editor).toBeVisible()
  await expect(editor.getByText('Background removed')).toBeVisible()
  // The white corner is gone; the pink middle stays.
  const alpha = (x: number, y: number) =>
    editor.getByTestId('cutout-canvas').evaluate(
      (c, [px, py]) => (c as HTMLCanvasElement).getContext('2d')!.getImageData(px, py, 1, 1).data[3],
      [x, y],
    )
  // Wait for the middle first: an empty canvas (not drawn yet) would pass the corner check too.
  await expect.poll(() => alpha(120, 90)).toBe(255)
  expect(await alpha(5, 5)).toBeLessThan(60)
  await shot(aiko.page, 'cutout')

  // Tidy up by hand: rub out the right half, then undo that.
  await editor.getByRole('radio', { name: 'Erase' }).click()
  const cv = (await editor.getByTestId('cutout-canvas').boundingBox())!
  await aiko.page.mouse.move(cv.x + cv.width * 0.75, cv.y + cv.height * 0.2)
  await aiko.page.mouse.down()
  await aiko.page.mouse.move(cv.x + cv.width * 0.75, cv.y + cv.height * 0.8, { steps: 6 })
  await aiko.page.mouse.up()
  await expect.poll(() => alpha(180, 90)).toBeLessThan(60)
  await editor.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => alpha(180, 90)).toBe(255)

  await editor.getByRole('button', { name: 'Add sticker' }).click()
  await expect(editor).toBeHidden()
  await expect(meiSticker).toHaveCount(2)
  // Mei's browser downloaded and decrypted it: a real picture, from memory, not a URL on the server.
  const meiOwn = firstPage(mei.page).locator('.sticker[aria-label="Picture sticker"] img')
  await expect(meiOwn).toHaveAttribute('src', /^blob:/)
  await expect.poll(() => meiOwn.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(100)

  // The server only has ciphertext: no PNG or WebP header, just the 0xE1 envelope.
  const stored = await aiko.page.evaluate(async () => {
    const token = JSON.parse(localStorage.getItem('omoide-auth')!).state.token
    const headers = { Authorization: `Bearer ${token}` }
    const [row] = await (await fetch('/api/stickers', { headers })).json()
    const bytes = new Uint8Array(await (await fetch(`/api/stickers/${row.id}/image`, { headers })).arrayBuffer())
    return { first: bytes[0], text: new TextDecoder('latin1').decode(bytes.slice(0, 64)) }
  })
  expect(stored.first).toBe(0xe1)
  expect(stored.text).not.toMatch(/RIFF|WEBP|PNG/)

  // It's in "My stickers" to use again.
  await pullTools(aiko.page)
  await aiko.page.getByRole('button', { name: 'Stickers' }).click()
  await aiko.page.getByRole('tab', { name: 'My stickers' }).click()
  await expect(aiko.page.getByRole('button', { name: 'Your sticker' })).toHaveCount(1)
  await aiko.page.keyboard.press('Escape')
  await shot(mei.page, 'friend-sees')

  // ---- kept after a reload ----
  await aiko.page.reload()
  await openBook(aiko.page)
  await expect(firstPage(aiko.page).locator('[data-testid="ink-layer"] path')).toHaveCount(2)
  await expect(firstPage(aiko.page).getByTestId('sticker')).toHaveCount(2)
  await expect(firstPage(aiko.page).locator('.sticker img[src^="blob:"]')).toHaveCount(1)
})

test('a read-only friend sees drawings and stickers but cannot change them', async ({ browser }) => {
  test.slow()
  const aiko = await person(browser, 'Aiko')
  await aiko.page.getByRole('link', { name: /My Diary/ }).first().click()
  await openBook(aiko.page)
  await aiko.page.locator('.diary-text').first().click()
  await pullTools(aiko.page)
  await aiko.page.getByRole('button', { name: 'Stickers' }).click()
  await aiko.page.getByRole('button', { name: 'Glass heart sticker' }).click()
  await pullTools(aiko.page)
  await aiko.page.getByRole('button', { name: 'Draw' }).click()
  await drag(aiko.page, [0.2, 0.2], [0.7, 0.25])
  await aiko.page.getByRole('button', { name: 'Done' }).click()

  const kai = await person(browser, 'Kai')
  await accept(kai.page, await invite(aiko.page, 'Read only'))
  await openBook(kai.page)
  await expect(firstPage(kai.page).getByRole('img', { name: 'Glass heart sticker' })).toBeVisible()
  await expect(firstPage(kai.page).locator('[data-testid="ink-layer"] path')).toHaveCount(1)
  await expect(kai.page.getByRole('button', { name: 'Draw', includeHidden: true })).toBeDisabled()
  await expect(kai.page.getByRole('button', { name: 'Stickers', includeHidden: true })).toBeDisabled()
  // Stickers can't be picked up.
  await expect(firstPage(kai.page).getByRole('button', { name: 'Glass heart sticker' })).toHaveCount(0)
})
