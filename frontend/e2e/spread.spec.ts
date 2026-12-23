import { expect, test, type Page } from "@playwright/test";

/** Pull the tools cord, unless the tools are already down (they roll up after each pick). */
async function pullTools(page: Page) {
  await page.waitForTimeout(250); // let a roll-up from the last pick finish
  const cord = page.getByRole("button", { name: "Tools" });
  if ((await cord.getAttribute("aria-expanded")) !== "true") await cord.click();
  await expect(cord).toHaveAttribute("aria-expanded", "true");
}

/** Wait until the tools have rolled back up after a pick (as a person would, before typing on). */
async function toolsAway(page: Page) {
  await expect(page.getByRole("button", { name: "Tools" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
}

/**
 * The open book as one surface, in a real browser:
 * - letter styling: bold, italic, underline, size steps and colour;
 * - a line drawn across the fold lands on both pages, and one undo takes both halves back;
 * - a sticker dragged over the fold moves to the facing page;
 * - tearing out a page asks about the other side of the sheet and takes both.
 */

async function signUp(page: Page) {
  await page.goto("/");
  await page.getByLabel("Your name").fill("Aiko");
  await page.getByLabel("Email").fill(`aiko-spread-${Date.now()}@example.com`);
  await page.getByLabel("Password").fill("sakura-pass-1");
  await page.getByRole("button", { name: "Create my diary" }).click();
  await expect(page.getByTestId("recovery-key")).toBeVisible({
    timeout: 30_000,
  });
  await page.getByLabel("I saved my recovery key somewhere safe.").check();
  await page.getByRole("button", { name: "Open my diary" }).click();
}

/** Press, move in small steps, and (unless `hold`) let go. */
async function drag(
  page: Page,
  a: { x: number; y: number },
  b: { x: number; y: number },
  steps = 20,
) {
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++)
    await page.mouse.move(
      a.x + ((b.x - a.x) * i) / steps,
      a.y + ((b.y - a.y) * i) / steps,
    );
  await page.mouse.up();
}

test("the open book works as one surface", async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await signUp(page);

  await page
    .getByRole("link", { name: /My Diary/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Open My Diary" }).click();
  const text = page.locator(".diary-text").first();
  await expect(text).toBeVisible();

  // Style a few words, then type on in italic + underline.
  await text.click();
  await page.keyboard.type("Today was a good day.");
  await page.keyboard.down("Shift");
  for (let i = 0; i < "good day.".length; i++)
    await page.keyboard.press("ArrowLeft");
  await page.keyboard.up("Shift");
  await pullTools(page);
  await page.getByRole("button", { name: /^Bold/ }).click();
  await pullTools(page);
  await page.getByRole("button", { name: /^Bigger letters/ }).click();
  await pullTools(page);
  await page.getByRole("button", { name: /^Bigger letters/ }).click();
  await pullTools(page);
  await page.getByRole("button", { name: "Letter colour" }).click();
  await page.getByLabel("Pick any colour").fill("#c8322d");
  await expect(text.locator("strong").first()).toContainText("good day");
  await expect(text.locator('span[data-size="1.3em"]').first()).toContainText(
    "good day",
  );
  const red = text
    .locator('span[style*="color"]')
    .filter({ hasText: "good day" })
    .first();
  await expect(red).toHaveCSS("color", "rgb(200, 50, 45)");
  await expect(
    text.locator('span[style*="color"]').filter({ hasText: "Today" }),
  ).toHaveCount(0); // only the picked words
  // The colour chooser had the focus: click back into the writing, then go to its end.
  await toolsAway(page);
  await text.locator("p").first().click();
  await page.keyboard.press("End");
  await pullTools(page);
  await page.getByRole("button", { name: /^Italic/ }).click();
  await pullTools(page);
  await page.getByRole("button", { name: /^Underline/ }).click();
  await toolsAway(page);
  await page.keyboard.type(" It rained.");
  await expect(text.locator("em u, u em").first()).toContainText("It rained");

  // A line across the fold: half on each page, one undo for both.
  const layers = page.getByTestId("ink-layer");
  const left = (await layers.nth(0).boundingBox())!;
  const right = (await layers.nth(1).boundingBox())!;
  await pullTools(page);
  await page.getByRole("button", { name: "Draw" }).click();
  await drag(
    page,
    { x: left.x + left.width * 0.6, y: left.y + left.height * 0.5 },
    { x: right.x + right.width * 0.4, y: right.y + right.height * 0.55 },
  );
  await expect(layers.nth(0).locator("path")).toHaveCount(1);
  await expect(layers.nth(1).locator("path")).toHaveCount(1);
  await page.getByRole("button", { name: "Undo drawing" }).click();
  await expect(layers.nth(0).locator("path")).toHaveCount(0);
  await expect(layers.nth(1).locator("path")).toHaveCount(0);
  await page.getByRole("button", { name: "Done" }).click();

  // A sticker dragged over the fold moves onto the right page.
  await text.click();
  await pullTools(page);
  await page.getByRole("button", { name: "Stickers" }).click();
  await page.getByRole("button", { name: "Glass heart sticker" }).click();
  await page.keyboard.press("Escape");
  const pageOf = (i: number) =>
    layers
      .nth(i)
      .evaluate((el) =>
        el.closest("[data-page-id]")!.getAttribute("data-page-id"),
      );
  const [leftId, rightId] = [await pageOf(0), await pageOf(1)];
  const sticker = page.locator(
    `[data-page-id="${leftId}"] [data-testid="sticker"]`,
  );
  await expect(sticker).toHaveCount(1);
  const sb = (await sticker.boundingBox())!;
  await drag(
    page,
    { x: sb.x + sb.width / 2, y: sb.y + sb.height / 2 },
    { x: right.x + right.width * 0.3, y: sb.y + sb.height / 2 },
    30,
  );
  await expect(
    page.locator(`[data-page-id="${rightId}"] [data-testid="sticker"]`),
  ).toHaveCount(1);
  await expect(sticker).toHaveCount(0);

  // Tear out page 2: it shares a sheet with page 3, so both go.
  await pullTools(page);
  await page.getByRole("button", { name: "Add two pages" }).click();
  await expect(page.getByText(/of 4$/)).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: "Previous", exact: true }).click();
  await expect(page.getByText(/^Pages 1 and 2 of 4$/)).toBeVisible({
    timeout: 10_000,
  });
  await page.getByRole("button", { name: "Tear out a page" }).click();
  await page.getByRole("button", { name: "Right page (2)" }).click();
  await expect(page.getByText("Tear out both sides?")).toBeVisible();
  await page
    .getByRole("button", { name: /Tear out the whole sheet \(pages 2 and 3\)/ })
    .click();
  await expect(page.getByText(/of 2$/)).toBeVisible({ timeout: 10_000 });

  expect(errors).toEqual([]);
});
