import { expect, test, type Page } from "@playwright/test";

/** Pull the tools cord, unless the tools are already down (they roll up after each pick). */
async function pullTools(page: Page) {
  await page.waitForTimeout(250); // let a roll-up from the last pick finish
  const cord = page.getByRole("button", { name: "Tools" });
  if ((await cord.getAttribute("aria-expanded")) !== "true") await cord.click();
  await expect(cord).toHaveAttribute("aria-expanded", "true");
}

/**
 * Milestone 5, in a real browser: switching mood & smart search on, a page getting its mood,
 * finding it again by meaning, and the moods calendar. The models are swapped for a small
 * stand-in (VITE_AI_FAKE, see src/lib/ai/fakeAi.ts): this checks the app around them;
 * ai-eval/ checks the models.
 */

async function signUp(page: Page) {
  await page.goto("/");
  await page.getByLabel("Your name").fill("Aiko");
  await page.getByLabel("Email").fill(`aiko-${Date.now()}@example.com`);
  await page.getByLabel("Password").fill("sakura-pass-1");
  await page.getByRole("button", { name: "Create my diary" }).click();
  await expect(page.getByTestId("recovery-key")).toBeVisible({
    timeout: 30_000,
  });
  await page.getByLabel("I saved my recovery key somewhere safe.").check();
  await page.getByRole("button", { name: "Open my diary" }).click();
}

async function setAi(page: Page, on: boolean) {
  await page.getByRole("button", { name: "Settings" }).click();
  const toggle = page.getByRole("switch", { name: /Mood & smart search/ });
  await toggle.setChecked(on, { force: true });
  if (on)
    await expect(
      page.getByRole("switch", { name: /Gentle check-ins/ }),
    ).toBeChecked();
  await page.getByRole("button", { name: "Settings" }).click();
}

// Phone-sized, so the diary shows one page at a time and opening "at a page" is visible.
test.use({ viewport: { width: 420, height: 860 } });

test("moods and smart search", async ({ page }) => {
  test.slow(); // waits out the few seconds' pause before a page is read, and reloads twice
  await signUp(page);

  // Off until you ask: no search box, and the moods page offers to switch it on.
  await expect(
    page.getByRole("heading", { name: "Search your diary" }),
  ).toHaveCount(0);
  await setAi(page, true);
  await expect(
    page.getByRole("heading", { name: "Search your diary" }),
  ).toBeVisible();

  // Write a page: a few seconds after you stop typing, it gets a mood.
  await page
    .getByRole("link", { name: /My Diary/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Open My Diary" }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("Page 2 of 2")).toBeVisible();
  const text = page.locator(".diary-text").nth(1);
  await text.click();
  await page.keyboard.type(
    "I cried today. I feel so sad and lonely since my best friend moved away.",
  );
  // Read a few seconds after you stop typing; kept on this device, so still there after a reload.
  const moodsSaved = () =>
    page.evaluate(
      () =>
        new Promise<string[]>((done) => {
          const req = indexedDB.open("omoide");
          req.onsuccess = () => {
            const all = req.result.transaction("ai").objectStore("ai").getAll();
            all.onsuccess = () =>
              done((all.result as { mood: string }[]).map((r) => r.mood));
            all.onerror = () => done([]);
          };
          req.onerror = () => done([]);
        }),
    );
  await expect.poll(moodsSaved, { timeout: 30_000 }).toContain("sad");
  await page.goto("/");
  const search = page.getByLabel("Search your diary by meaning");
  const hit = page.getByTestId("search-hit").first();
  await expect(async () => {
    await search.fill("lonely friend");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(hit).toContainText("lonely", { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await expect(hit.getByRole("img", { name: "Sad" })).toBeVisible();
  await expect(hit).toContainText("My Diary");
  await page.getByLabel("Search your diary by meaning").fill("pizza volcano");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText("Nothing close to that yet.")).toBeVisible();
  await search.fill("lonely friend");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByTestId("search-hit").first().click();
  await expect(page).toHaveURL(/\/books\/[^/?]+\?page=/);
  // Opens straight at that page (the second one), cover already open.
  await expect(page.getByText("Page 2 of 2")).toBeVisible();
  await expect(page.locator(".diary-text").nth(1)).toContainText("lonely");

  // The moods page: today on the calendar, and in this month's numbers.
  await page.goto("/");
  await page.getByRole("link", { name: "Your moods →" }).click();
  await expect(page.getByRole("heading", { name: "Your moods" })).toBeVisible();
  await expect(
    page.getByRole("gridcell", { name: /Sad, 1 page/ }),
  ).toBeVisible();
  await expect(page.getByText(/Most days felt .*sad/)).toBeVisible();
  await page.getByText("Show as a table").click();
  const thisMonth = page.getByRole("row").last();
  await expect(thisMonth.getByRole("cell").nth(4)).toHaveText("1"); // Month, Loved, Happy, Calm, Sad
  await page.getByRole("gridcell", { name: /Sad, 1 page/ }).click();
  await expect(page).toHaveURL(/\/books\/[^/?]+\?page=/);

  // Switching off forgets everything it read.
  await page.goto("/");
  await setAi(page, false);
  await expect(
    page.getByRole("heading", { name: "Search your diary" }),
  ).toHaveCount(0);
  await page.goto("/moods");
  await expect(
    page.getByRole("button", { name: "Switch it on" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Switch it on" }).click();
  await expect(
    page.getByText("No pages read for this month yet."),
  ).toBeVisible();
});
