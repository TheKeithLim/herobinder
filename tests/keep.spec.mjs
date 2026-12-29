// A new hero is a draft until the Player keeps it.
import { test, expect } from "@playwright/test";
import { CHARS, DRAFT, PHONE, storage, startHero, nameField, seed, trackErrors } from "./helpers.mjs";

const STARTERS = ["The Fighter", "The Cleric", "The Rogue", "The Wizard"];
const heroes = async (page) => (await storage(page, CHARS)) ?? [];
const button = (page, name) => page.getByRole("button", { name, exact: true });
const cancel = (page) => page.getByRole("banner").getByRole("button", { name: "Cancel" });
const slip = (page) => page.locator(".cf-slip");
const dialog = (page) => page.getByRole("dialog", { name: "Throw this hero away?" });
async function starter(page, name) {
  await page.locator(".cf-starter", { hasText: name }).click();
  await page.waitForURL(/#\/build\//);
  await expect(nameField(page)).toBeVisible();
}
async function own(page) {
  await page.goto("./");
  await button(page, "Build My Own Hero").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("What kind of hero do you want?");
}
const home = async (page) => {
  await button(page, "Herobinder home").click();
  await expect(page.locator(".home")).toBeVisible();
};
const markers = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("cfp.new.")));

test("looking through the ready-made heroes with Back in between saves none", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("./");
  for (const name of STARTERS) {
    await starter(page, name);
    await page.goBack();
    await expect(page.locator(".home")).toBeVisible();
    await expect(slip(page)).toHaveCount(0);
  }
  await button(page, "Build My Own Hero").click();
  await expect(page.locator(".cf-qtop")).toBeVisible();
  await page.goBack();
  await expect(slip(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Who will you play tonight?");
  await expect(slip(page)).toHaveCount(0);
  expect(await heroes(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test("Cancel goes home at once when nothing was changed, and asks when something was", async ({ page }) => {
  await own(page);
  await cancel(page).click();
  await expect(page.locator(".home")).toBeVisible();
  expect([await storage(page, DRAFT), await heroes(page), await markers(page)]).toEqual([null, [], []]);

  await starter(page, "The Rogue");
  await nameField(page).fill("Pip");
  await cancel(page).click();
  await button(page, "Keep Making It").click();
  await expect(nameField(page)).toHaveValue("Pip");
  await cancel(page).click();
  await dialog(page).getByRole("button", { name: "Throw Away" }).click();
  await expect(page.locator(".home")).toBeVisible();
  await expect(slip(page)).toHaveCount(0);
  expect([await storage(page, DRAFT), await heroes(page)]).toEqual([null, []]);
  // Browser Back doesn't lead to a hero that's gone.
  await page.goBack();
  await expect(page.locator(".home")).toBeVisible();
  await expect(page.locator(".empty")).toHaveCount(0);
});

test("a changed draft survives a reload, and Home offers to carry on", async ({ page }) => {
  await own(page);
  await button(page, "Looks Good, Next").click();
  await button(page, "Looks Good, Next").click();
  await expect(page.locator(".cf-qtop")).toContainText("Question 3 of 7");
  const url = page.url();
  await page.reload();
  await expect(page.locator(".cf-qtop")).toContainText("Question 3 of 7");
  await home(page);
  await expect(slip(page)).toContainText("You were making a Fighter");
  await page.reload();
  expect(await heroes(page)).toEqual([]);
  await button(page, "Carry On").click();
  await page.waitForURL(url.split("/background")[0] + "/**");
  await expect(cancel(page)).toBeVisible();
  // Thrown away from Home.
  await home(page);
  await button(page, "Throw Away").click();
  await dialog(page).getByRole("button", { name: "Throw Away" }).click();
  await expect(slip(page)).toHaveCount(0);
  expect([await storage(page, DRAFT), await heroes(page), await markers(page)]).toEqual([null, [], []]);
});

test("Save and Close keeps a half-finished hero, with the same address, and it goes on from there", async ({ page }) => {
  await own(page);
  await button(page, "Looks Good, Next").click();
  await expect(page.locator(".cf-qtop")).toContainText("Question 2 of 7");
  const { hero } = await storage(page, DRAFT);
  await button(page, "Save and Close").click();
  await expect(page.locator(".char-card")).toHaveCount(1);
  await expect(slip(page)).toHaveCount(0);
  // Just as it was in the draft: nothing added, nothing lost.
  expect([await heroes(page), await storage(page, DRAFT)]).toEqual([[hero], null]);
  await page.reload();
  await button(page, "Edit").click();
  await page.waitForURL(new RegExp(`#/build/${hero.id}/`));
  await expect(page.locator(".cf-qtop")).toContainText("Question 3 of 7");
  await expect(cancel(page)).toHaveCount(0);
});

test("Finish keeps the hero, and so does Play", async ({ page }) => {
  await page.goto("./");
  await starter(page, "The Cleric");
  await nameField(page).fill("Mirela");
  expect(await heroes(page)).toEqual([]);
  await button(page, "Finish").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mirela is ready to play");
  await expect(cancel(page)).toHaveCount(0);
  await expect.poll(async () => (await heroes(page)).map((c) => c.name)).toEqual(["Mirela"]);
  expect(await storage(page, DRAFT)).toBeNull();

  await home(page);
  await starter(page, "The Wizard");
  await nameField(page).fill("Ash");
  const id = page.url().split("/build/")[1].split("/")[0];
  await page.evaluate((i) => (location.hash = `#/build/${i}/review`), id);
  await button(page, "Play Ash").click();
  await page.waitForURL(new RegExp(`#/sheet/${id}$`));
  await expect.poll(async () => (await heroes(page)).map((c) => c.name)).toEqual(["Ash", "Mirela"]);
  expect(await storage(page, DRAFT)).toBeNull();
});

test("another hero replaces an untouched draft, and asks before replacing a changed one", async ({ page }) => {
  await page.goto("./");
  await starter(page, "The Fighter");
  await home(page);
  await starter(page, "The Rogue");
  await expect(dialog(page)).toHaveCount(0);
  await nameField(page).fill("Pip");
  await home(page);
  await expect(slip(page)).toContainText("You were making a Rogue");
  await page.locator(".cf-starter", { hasText: "The Wizard" }).click();
  await expect(dialog(page)).toContainText("You’re still making a Rogue.");
  await button(page, "Keep Making It").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Pip is ready to play");
  await home(page);
  await button(page, "Build My Own Hero").click();
  await dialog(page).getByRole("button", { name: "Throw Away" }).click();
  await expect(page.locator(".cf-qtop")).toContainText("Question 1 of 7");
  expect(await heroes(page)).toEqual([]);
  expect((await storage(page, DRAFT)).hero.name).toBe("");
});

test("heroes already saved stay byte for byte the same, unfinished and unnamed ones too", async ({ page }) => {
  // Made by this version, then put back the way older versions left them: saved at once.
  await own(page);
  await button(page, "Looks Good, Next").click();
  await expect(page.locator(".cf-qtop")).toContainText("Question 2 of 7");
  const half = (await storage(page, DRAFT)).hero;
  await seed(page, {});
  await starter(page, "The Cleric");
  const unnamed = (await storage(page, DRAFT)).hero;
  expect(unnamed.cfStarter).toBeTruthy();
  const raw = JSON.stringify([half, unnamed]);
  await seed(page, { [CHARS]: raw, [`cfp.new.${half.id}`]: '["class","race"]' });
  const saved = () => page.evaluate((k) => localStorage.getItem(k), CHARS);
  await page.reload();
  await expect(page.locator(".char-card")).toHaveCount(2);
  await starter(page, "The Fighter");
  await nameField(page).fill("Bors");
  await cancel(page).click();
  await dialog(page).getByRole("button", { name: "Throw Away" }).click();
  await expect(page.locator(".char-card")).toHaveCount(2);
  expect(await saved()).toBe(raw);
  // The unnamed one opens again instead of making a second one.
  await starter(page, "The Cleric");
  expect(page.url()).toContain(unnamed.id);
  await expect(cancel(page)).toHaveCount(0);
  expect(await saved()).toBe(raw);
  expect(await markers(page)).toEqual([`cfp.new.${half.id}`]);
});

test("a draft isn't in a backup, and has no sheet of its own", async ({ page }) => {
  const id = await startHero(page, "The Fighter");
  await home(page);
  await starter(page, "The Rogue");
  await nameField(page).fill("Pip");
  const draft = page.url().split("/build/")[1].split("/")[0];
  await home(page);
  await button(page, "Back Up or Bring In Heroes").click();
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "Download a Backup of All" }).click()]);
  const { readFile } = await import("node:fs/promises");
  expect(JSON.parse(await readFile(await file.path(), "utf8")).characters.map((c) => c.id)).toEqual([id]);
  await page.goto(`./#/sheet/${draft}`);
  await expect(page.locator(".empty")).toBeVisible();
});

test("a hero changed in another tab leaves this tab's draft in place", async ({ page, context }) => {
  const id = await startHero(page, "The Fighter");
  const other = await context.newPage();
  await other.goto("./");
  await starter(other, "The Rogue");
  await nameField(other).fill("Pip");
  await nameField(page).fill("Bors");
  await expect.poll(async () => (await heroes(page)).find((c) => c.id === id).name).toBe("Bors");
  expect((await storage(page, DRAFT)).hero.name).toBe("Pip");
});

for (const width of [360, 390])
  test(`Cancel, Save and Close and Menu fit at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ ...PHONE.viewport, width });
    await own(page);
    const boxes = await page.locator(".topbar button:visible, .topbar a:visible").evaluateAll((a) => a.map((e) => e.getBoundingClientRect()).map((r) => [r.left, r.right, r.width, r.height]));
    expect(boxes).toHaveLength(4);
    boxes.forEach(([l, r, w, h], i) => {
      expect(Math.min(w, h)).toBeGreaterThanOrEqual(44);
      expect(l).toBeGreaterThanOrEqual(i ? boxes[i - 1][1] : 0);
      expect(r).toBeLessThanOrEqual(width);
    });
  });

test("Guildbinder is in the top bar on computers and first in the Menu everywhere, in the same tab", async ({ page }) => {
  for (const [width, bar] of [[1280, 1], [721, 1], [390, 0]]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("./");
    await expect(page.locator("a.cf-topbtn:visible")).toHaveCount(bar);
    await button(page, "Menu").click();
    const first = page.getByRole("menuitem").first();
    await expect(first).toHaveText("Guildbinder");
    for (const a of [first, page.locator("a.cf-topbtn")]) {
      await expect(a).toHaveAttribute("href", "https://guildbinder.github.io/");
      await expect(a).not.toHaveAttribute("target");
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}px`).toBeLessThanOrEqual(0);
    await page.keyboard.press("Escape");
  }
});
