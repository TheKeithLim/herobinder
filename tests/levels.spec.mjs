// Options with a minimum level: the elemental disciplines of the Way of the Four Elements.
import { test, expect } from "@playwright/test";
import { CHARS, startHero, go, view, contrastFailures, option } from "./helpers.mjs";

test.use({ serviceWorkers: "block" });

const AT = {
  6: ["Clench of the North Wind", "Gong of the Summit"],
  11: ["Flames of the Phoenix", "Mist Stance", "Ride the Wind"],
  17: ["Breath of Winter", "Eternal Mountain Defense", "River of Hungry Flame", "Wave of Rolling Earth"],
};
const FIRST = 7; // open from 3rd level
const saved = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k))[0], CHARS);
const picks = async (page) => (await saved(page)).choices["elemental-discipline"];
async function set(page, change) {
  await page.evaluate(([k, c]) => {
    const a = JSON.parse(localStorage.getItem(k));
    Object.assign(a[0], c);
    localStorage.setItem(k, JSON.stringify(a));
  }, [CHARS, change]);
  await page.reload();
}
async function monk(page, level, chosen = [], extra = {}) {
  const id = await startHero(page, "The Fighter");
  await set(page, { classId: "monk", subclassId: "four-elements", level, multiclass: [], choices: { "elemental-discipline": chosen }, ...extra });
  await go(page, `#/build/${id}/skills`);
  return id;
}
const box = (page) => page.locator("#choice-elemental-discipline");
const chip = (page, name) => option(box(page), name);
const row = (page, name) => box(page).locator(".cf-op", { has: page.locator(`input[aria-label="${name}"]`) });
const flip = (page, name) => row(page, name).locator("label").click();
/** The level-up window still has chips. */
const inWindow = (page, name) => page.locator(".modal button.chip", { hasText: name });

for (const [level, open] of [[5, 0], [6, 2], [10, 2], [11, 5], [16, 5], [17, 9]])
  test(`a level ${level} monk can pick ${FIRST + open} of the 16 disciplines and sees when the others open`, async ({ page }) => {
    await monk(page, level);
    await expect(box(page).locator("input")).toHaveCount(16);
    await expect(box(page).locator("input:enabled")).toHaveCount(FIRST + open);
    for (const [at, names] of Object.entries(AT))
      for (const n of names) {
        if (level < at) {
          await expect(chip(page, n)).toBeDisabled();
          await expect(row(page, n)).toContainText(`From level ${at}`);
        } else {
          await expect(chip(page, n)).toBeEnabled();
          await expect(row(page, n)).not.toContainText("From level");
        }
      }
  });

test("it's the monk level that counts, not the hero's", async ({ page }) => {
  await monk(page, 9, [], { multiclass: [{ classId: "fighter", level: 4 }] });
  await expect(chip(page, "Gong of the Summit")).toBeDisabled();
});

test("leveling up opens them", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const id = await monk(page, 5, ["water-whip"]);
  await go(page, `#/sheet/${id}`);
  await page.getByRole("button", { name: /^(Level Up$|Ready for level)/ }).first().click();
  await page.locator(".modal .btn.primary", { hasText: /^Level up/ }).click();
  await expect(inWindow(page, "Mist Stance")).toBeDisabled();
  await inWindow(page, "Gong of the Summit").click();
  expect(await picks(page)).toEqual(["water-whip", "gong-of-the-summit"]);
});

test("a lowered hero keeps the pick, sees why it doesn't count, and gets it back", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const id = await monk(page, 11, ["water-whip", "fist-of-four-thunders", "mist-stance"]);
  await set(page, { level: 10 });
  await expect(box(page).locator(".cf-warn")).toContainText("Mist Stance (from level 11)");
  // Choosing among the others doesn't throw it out.
  await flip(page, "Fist of Four Thunders");
  await flip(page, "Gong of the Summit");
  expect((await picks(page)).slice().sort()).toEqual(["gong-of-the-summit", "mist-stance", "water-whip"]);
  await go(page, `#/build/${id}/review`);
  await expect(page.locator(".cf-left")).toContainText("Mist Stance needs level 11");
  await expect(page.getByText(/choose -/)).toHaveCount(0);
  // It's named on the sheet, but not among the things to do.
  await go(page, `#/sheet/${id}`);
  await view(page, "About");
  await expect(page.locator("#sec-features")).toContainText("Mist Stance");
  await expect(page.locator("#sec-features")).not.toContainText("mist-stance");
  await set(page, { level: 11 });
  await go(page, `#/build/${id}/skills`);
  await expect(box(page).locator(".cf-warn")).toHaveCount(0);
  expect((await picks(page)).slice().sort()).toEqual(["gong-of-the-summit", "mist-stance", "water-whip"]);
  // Only Remove takes it away.
  await set(page, { level: 10 });
  await box(page).getByRole("button", { name: "Remove" }).click();
  expect((await picks(page)).slice().sort()).toEqual(["gong-of-the-summit", "water-whip"]);
});

test("with only one to choose, the pick that waits for a level stays too", async ({ page }) => {
  await monk(page, 5, ["gong-of-the-summit"]);
  await flip(page, "Water Whip");
  expect((await picks(page)).slice().sort()).toEqual(["gong-of-the-summit", "water-whip"]);
  await flip(page, "Fist of Four Thunders");
  expect((await picks(page)).slice().sort()).toEqual(["fist-of-four-thunders", "gong-of-the-summit"]);
});

test("a hero saved with v1.31 is unchanged, and new disciplines are in the Actions list", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const old = ["fangs-of-the-fire-snake", "fist-of-unbroken-air", "water-whip"];
  const id = await monk(page, 11, old);
  await expect(box(page).locator(".cf-warn")).toHaveCount(0);
  await expect(box(page).locator(".cf-op.on")).toHaveCount(3);
  await go(page, `#/sheet/${id}`);
  expect(await picks(page)).toEqual(old);
  await set(page, { choices: { "elemental-discipline": ["water-whip", "ride-the-wind", "flames-of-the-phoenix"] } });
  await view(page, "Actions");
  await expect(page.getByText("Ride the Wind").first()).toBeVisible();
  await expect(page.getByText(/4 ki: cast Fly on yourself/).first()).toBeAttached();
});

test("what isn't open yet can be read, in both themes", async ({ page }) => {
  await monk(page, 3);
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme });
    await page.waitForTimeout(400);
    expect((await contrastFailures(page)).filter((x) => /From level|Mist Stance|Gaseous/.test(x))).toEqual([]);
  }
});
