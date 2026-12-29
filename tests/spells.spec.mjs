// The Spells tab of the play sheet.
import { test, expect } from "@playwright/test";
import { CHARS, PHONE, contrastFailures, go, option, startHero, storage, trackErrors, view } from "./helpers.mjs";

const PC = { viewport: { width: 1280, height: 900 } };
const tabs = (page) => page.locator(".cf-vbar:visible button, .cf-dock:visible button");
const section = (page) => page.locator("#sec-spells");
const band = (page, name) => section(page).locator(".cf-grphd", { hasText: name });
const row = (page, name) => section(page).locator(`[data-find="s:${name}"]`);
/** A ready-made hero with these changes, on its sheet. */
async function sheet(page, name, patch = {}) {
  const id = await startHero(page, name);
  await page.evaluate(([k, p]) => {
    const a = JSON.parse(localStorage.getItem(k));
    a[0] = { ...a[0], name: "Ash", ...p, choices: { ...a[0].choices, ...p.choices } };
    localStorage.setItem(k, JSON.stringify(a));
  }, [CHARS, patch]);
  await go(page, `#/sheet/${id}`);
  await page.reload();
  await expect(tabs(page).first()).toBeVisible();
  return id;
}
const TWO = { level: 6, multiclass: [{ classId: "cleric", level: 3, subclassId: "life", hpRolls: [] }], mcSpells: { cleric: { cantrips: ["guidance"], known: [], prepared: ["bless"] } } };
const PACT = { level: 5, multiclass: [{ classId: "warlock", level: 2, subclassId: "fiend", hpRolls: [] }], mcSpells: { warlock: { cantrips: ["eldritch-blast"], known: ["hex"], prepared: [] } } };

for (const [size, opts, order] of [["phone", PHONE, ["Actions", "Spells", "Dice", "Skills / Saves", "Gear", "About"]], ["computer", PC, ["Actions", "Spells", "Gear", "About", "Roll Dice"]]]) {
  test(`${size}: the tab is there for a hero with spells, and only then`, async ({ browser }) => {
    const page = await (await browser.newContext(opts)).newPage(),
      errors = trackErrors(page);
    await sheet(page, "The Wizard");
    await expect(tabs(page)).toHaveText(order);
    await view(page, "Spells");
    await expect(section(page).getByRole("heading", { level: 2 })).toHaveText("Spells");
    // Not in Actions any more, where Cast a Spell stays.
    await view(page, "Actions");
    await expect(page.getByText("All Your Spells")).toHaveCount(0);
    await expect(page.locator(".act-action").getByRole("button", { name: /^Cast a Spell/ })).toBeVisible();
    await page.evaluate(() => localStorage.setItem("cfp.page", "spells"));
    await sheet(page, "The Fighter");
    await expect(tabs(page)).toHaveText(size === "phone" ? ["Actions", "Skills / Saves", "Dice", "Gear", "About"] : order.filter((t) => t !== "Spells"));
    // The page remembered from another hero falls back to Actions.
    await expect(tabs(page).first()).toHaveClass(/\bon\b/);
    await expect(page.locator("#sec-combat")).toBeVisible();
    await expect(section(page)).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test(`${size}: a search hit opens the Spells page at the spell and lights it up`, async ({ browser }) => {
    const page = await (await browser.newContext(opts)).newPage();
    await sheet(page, "The Wizard");
    // An hour to cast and not prepared: it's only on the Spells page.
    await page.locator(".cf-find input").fill("Find Familiar");
    const hit = page.locator(".cf-hits button").first();
    await expect(hit).toContainText("Spells");
    await hit.click();
    await expect(tabs(page).filter({ hasText: "Spells" })).toHaveClass(/\bon\b/);
    await expect(row(page, "Find Familiar")).toBeInViewport();
    expect(await row(page, "Find Familiar").evaluate((e) => e.getAnimations().length)).toBe(1);
  });
}

test("the page starts with the numbers in one row, then slots, then spells by level", async ({ page }) => {
  for (const width of [320, 360, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await sheet(page, "The Cleric", { level: 3 });
    await view(page, "Spells");
    const at = await section(page).locator(".cf-castrow > div").evaluateAll((a) => a.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(at).toHaveLength(3);
    expect(new Set(at).size, `${width}px`).toBe(1);
    await expect(section(page).locator(".cf-grphd")).toHaveText([/^Cantrips/, /^1st level4 of 4 slots left/, /^2nd level2 of 2 slots left/]);
    await expect(section(page).locator(".cf-sechd")).toContainText(/\d of \d prepared.*, \d more always prepared/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}px`).toBeLessThanOrEqual(0);
  }
  await section(page).getByRole("button", { name: "Cleric spell save DC: 13. Show breakdown" }).click();
  await expect(section(page).getByRole("tooltip").filter({ hasText: "Cleric spell save DC" })).toBeVisible();
  await section(page).getByRole("button", { name: /^Roll Cleric spell attack/ }).click();
  await expect(page.locator(".roll-tray")).toContainText("Cleric spell attack");
});

test("slots stay in step with Cast a Spell, both ways", async ({ page }) => {
  await page.setViewportSize(PC.viewport);
  await sheet(page, "The Wizard");
  const cast = page.locator(".act-action");
  await cast.getByRole("button", { name: "Cast Magic Missile" }).click();
  await cast.locator(".cast-choose").getByRole("button", { name: /1st level/ }).click();
  await view(page, "Spells");
  await expect(section(page).locator(".slot-level").first()).toContainText("1 left");
  await expect(band(page, "1st level")).toContainText("1 of 2 slots left");
  await section(page).locator(".slot-tile.open").first().click();
  await expect(band(page, "1st level")).toContainText("no 1st-level slots left");
  await view(page, "Actions");
  await expect(cast.getByRole("button", { name: /^Cast a Spell/ })).toContainText("0 slots left today");
});

test("prepared spells are changed from the tab, and the tab shows them", async ({ page }) => {
  await page.setViewportSize(PC.viewport);
  const id = await sheet(page, "The Wizard");
  await view(page, "Spells");
  await expect(section(page).locator(".cf-sechd")).toContainText(/4 of 4 prepared.*, 6 in your spellbook/);
  // The two that aren't prepared can be read, not cast.
  const names = () => section(page).locator(".cf-sr").evaluateAll((a) => a.filter((e) => ![...e.querySelectorAll("button")].some((b) => b.textContent === "Cast")).map((e) => e.dataset.find.slice(2)));
  expect(await names()).toEqual(["Detect Magic", "Find Familiar"]);
  await section(page).getByRole("button", { name: "Choose Spells" }).click();
  await page.waitForURL(new RegExp(`#/build/${id}/spells$`));
  const main = page.locator(".cf-build");
  await expect(main.getByRole("heading", { level: 1 })).toBeVisible();
  const fold = main.getByRole("button", { name: /^Ready Today/ }).first();
  if ((await fold.getAttribute("aria-expanded")) === "false") await fold.click();
  for (const name of ["Sleep", "Detect Magic"]) {
    const box = option(main, name);
    await box.focus();
    await box.click({ force: true });
  }
  await expect.poll(async () => (await storage(page, CHARS))[0].spells.prepared).toContain("detect-magic");
  await go(page, `#/sheet/${id}`);
  await expect(row(page, "Detect Magic").getByRole("button", { name: "Cast", exact: true })).toBeVisible();
  expect(await names()).toEqual(["Find Familiar", "Sleep"]);
});

test("two casting classes: a row of numbers and a list for each; pact slots don't hide the others", async ({ page }) => {
  await page.setViewportSize(PC.viewport);
  await sheet(page, "The Wizard", TWO);
  await view(page, "Spells");
  await expect(section(page).locator(".cf-castrow h3")).toHaveText(["Wizard", "Cleric"]);
  await expect(section(page).locator(".cf-sechd h3")).toHaveText(["Wizard Spells", "Cleric Spells"]);
  await expect(section(page)).toContainText("Your classes share these slots, as a level 6 caster.");
  await sheet(page, "The Wizard", PACT);
  await expect(band(page, "1st level").first()).toContainText("4 of 4 slots left, 2 pact slots left");
  await expect(section(page).locator(".cf-sechd").nth(1)).toContainText("1 of 3 known");
});

test("a cantrip from a race alone gives the tab, to read", async ({ page }) => {
  await page.setViewportSize(PC.viewport);
  await sheet(page, "The Fighter", { raceId: "elf", subraceId: "high-elf", choices: { "high-elf-cantrip": ["Fire Bolt"] } });
  await view(page, "Spells");
  await expect(section(page).locator(".cf-sr")).toHaveCount(1);
  await expect(section(page).getByRole("button", { name: "Cast", exact: true })).toHaveCount(0);
  await row(page, "Fire Bolt").getByRole("button", { name: /^Show full rules text/ }).click();
  await expect(row(page, "Fire Bolt")).toContainText("You hurl a mote of fire");
});

for (const theme of ["light", "dark"])
  test(`the Spells page is readable in ${theme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await sheet(page, "The Wizard", TWO);
      await view(page, "Spells");
      expect(await contrastFailures(page)).toEqual([]);
    }
  });

test("the search box ends before the links at the top right", async ({ page }) => {
  await page.setViewportSize(PC.viewport);
  await sheet(page, "The Wizard");
  for (const width of [1000, 1100, 1180, 1181, 1280, 1366, 1400, 1440, 1600]) {
    await page.setViewportSize({ width, height: 800 });
    const [logo, box, link] = await Promise.all([".brand", ".cf-find", ".topbar-right .cf-topbtn >> nth=0"].map((s) => page.locator(s).boundingBox()));
    expect(box.x, `${width}px`).toBeGreaterThan(logo.x + logo.width);
    expect(box.x + box.width, `${width}px`).toBeLessThan(link.x);
    expect(box.width).toBeGreaterThan(250);
  }
});
