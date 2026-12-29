import { test, expect } from "@playwright/test";
import { CHARS, HOMEBREW, PHONE, trackErrors, storage, go, seed, contrastFailures } from "./helpers.mjs";

// The builder: seven questions, each with a sensible answer already picked.
const RULES = "cfpublic.rules.v1";
const CLASSES = ["Barbarian", "Bard", "Cleric", "Druid", "Fighter", "Monk", "Paladin", "Ranger", "Rogue", "Sorcerer", "Warlock", "Wizard"];
const next = (page) => page.getByRole("button", { name: /^Looks Good/ }).click();
const title = (page, re) => expect(page.getByRole("heading", { level: 1 })).toHaveText(re);
const hero = async (page) => (await storage(page, CHARS))[0];

async function newHero(page, cls) {
  await page.goto("./");
  await page.getByRole("button", { name: "Build My Own Hero" }).click();
  await title(page, "What kind of hero do you want?");
  if (cls) await page.getByRole("radio", { name: cls, exact: true }).check({ force: true });
}
// Only Next, and a name.
async function finish(page, name = "Test") {
  for (let i = 0; i < 6; i++) {
    await expect(page.locator(".cf-qtop")).toContainText(`Question ${i + 1} of 7`);
    await expect(page.locator(".cf-left"), `question ${i + 1}`).toHaveCount(0);
    await next(page);
  }
  await page.getByRole("textbox", { name: "Name", exact: true }).fill(name);
  await page.getByRole("button", { name: "Finish" }).click();
  await title(page, `${name} is ready to play`);
  await expect(page.locator(".cf-left")).toHaveCount(0);
}

for (const cls of CLASSES)
  test(`${cls}: only Next and a name make a hero with no errors`, async ({ page }) => {
    const errors = trackErrors(page);
    await newHero(page, cls);
    await finish(page);
    await expect(page.locator(".cf-answers strong", { hasText: "Not yet" })).toHaveCount(0);
    const c = await hero(page);
    expect(c.classId).toBe(cls.toLowerCase());
    expect(c.subclassId === null).toBe(!["Cleric", "Sorcerer", "Warlock"].includes(cls));
    // The marker of a hero being made is gone, and the card on Home agrees.
    expect(await page.evaluate((id) => localStorage.getItem(`cfp.new.${id}`), c.id)).toBeNull();
    await page.goto("./#/");
    await expect(page.locator(".cf-status").first()).toContainText("Ready to play");
    expect(errors).toEqual([]);
  });
