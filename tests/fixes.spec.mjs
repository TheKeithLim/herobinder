// Feats that change numbers or choices, and our own texts on the play sheet.
import { test, expect } from "@playwright/test";
import { CHARS, startHero, go, view, contrastFailures } from "./helpers.mjs";

test.use({ serviceWorkers: "block" });

/** A level 8 fighter with these feats; `calc` and the stored hero come from the app itself. */
async function hero(page, { feats = {}, choices = {}, items = {}, off = [], starter = "Champion Fighter", extra = {} }) {
  await page.route("**/app.js", async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, body: (await r.text()) + "\nwindow.__cf = { calc: hl, items: wy };" });
  });
  const id = await startHero(page, starter);
  await page.evaluate(
    ([k, p]) => {
      const a = JSON.parse(localStorage.getItem(k)), c = a[0];
      // Start from the listed items only.
      const own = window.__cf.items(c).items;
      Object.assign(c, { level: 8, feats: p.feats, choices: { ...c.choices, ...p.choices }, extraItems: p.items, ...p.extra });
      c.play = { ...c.play, unequipped: Object.fromEntries([...own.map((x) => x.itemId || `n:${x.name}`).filter((x) => !(x in p.items)), ...p.off].map((x) => [x, true])) };
      localStorage.setItem(k, JSON.stringify(a));
    },
    [CHARS, { feats, choices, items, off, extra }],
  );
  await page.reload();
  return id;
}
const model = (page, f) => page.evaluate(([k, f]) => new Function("m", "c", `return ${f}`)(window.__cf.calc(JSON.parse(localStorage.getItem(k))[0]), JSON.parse(localStorage.getItem(k))[0]), [CHARS, f]);

for (const [what, items, off, plus] of [
  ["two different weapons", { shortsword: 1, rapier: 1 }, [], 1],
  ["two of the same weapon", { handaxe: 2 }, [], 1],
  ["a bow on the back too", { shortsword: 2, longbow: 1 }, [], 1],
  ["one weapon", { rapier: 1 }, [], 0],
  ["one of two put away", { shortsword: 1, rapier: 1 }, ["rapier"], 0],
  ["a two-handed weapon and another", { greatsword: 1, rapier: 1 }, [], 0],
  ["a shield", { shortsword: 1, rapier: 1, shield: 1 }, [], 0],
])
  test(`Dual Wielder with ${what}: +${plus} AC`, async ({ page }) => {
    await hero(page, { feats: { 4: "dual-wielder" }, items, off });
    const parts = await model(page, "m.ac.parts.filter((x) => /Dual Wielder/.test(x.label)).map((x) => x.value)");
    expect(parts).toEqual(plus ? [1] : []);
  });

test("Medium Armor Master: no Stealth disadvantage in medium armor, still in heavy", async ({ page }) => {
  for (const [feats, armor, bad] of [
    [{}, "half-plate", true],
    [{ 4: "medium-armor-master" }, "half-plate", false],
    [{ 4: "medium-armor-master" }, "chain-mail", true],
  ]) {
    const id = await hero(page, { feats, items: { [armor]: 1 } });
    await go(page, `#/sheet/${id}`);
    await view(page, "Turn");
    await expect(page.locator(".cf-sk", { hasText: "Stealth" }).first()).toBeVisible();
    expect(/disadvantage/i.test(await page.locator(".cf-sk", { hasText: "Stealth" }).first().innerText())).toBe(bad);
    await go(page, `#/print/${id}`);
    const skill = page.locator(".pp-skills li", { hasText: "Stealth" }).first();
    await expect(skill).toBeVisible();
    expect(/disadvantage/i.test(await skill.innerText())).toBe(bad);
    await go(page, `#/sheet/${id}`);
    await view(page, "Gear");
    const row = page.locator(".cf-inv li", { hasText: armor === "half-plate" ? "Half plate" : "Chain mail" }).first();
    await expect(row).toBeVisible();
    await expect(row.locator(".cf-chip", { hasText: "Stealth disadvantage" })).toHaveCount(bad ? 1 : 0);
  }
});

test("Skilled: three skills or tools in any mix, and earlier picks stay", async ({ page }) => {
  // As saved by v1.29: skills only.
  const id = await hero(page, { feats: { 4: "skilled" }, choices: { "feat-4-skills": ["arcana", "nature", "medicine"] } });
  expect(await model(page, `[...["arcana","nature","medicine"].map((k) => m.skills[k].level)]`)).toEqual(["prof", "prof", "prof"]);
  await go(page, `#/build/${id}/feats`);
  const box = page.locator("#choice-feat-4-skills");
  await expect(box.locator(".choice-count")).toHaveText("3/3");
  await box.getByRole("button", { name: /^Nature/ }).click();
  await box.getByRole("button", { name: /^Thieves/ }).click();
  await expect(box.locator(".choice-count")).toHaveText("3/3");
  expect(await model(page, `[m.skills.nature.level, m.skills.arcana.level, m.profs.tools.has("thieves-tools"), c.choices["feat-4-skills"]]`)).toEqual(["none", "prof", true, ["arcana", "medicine", "thieves-tools"]]);
  // Known already, so not offered: the fighter's own skills.
  const known = await model(page, `c.choices["fighter-skills"]`);
  await expect(box.getByRole("button", { name: new RegExp(`^${known[0]}`, "i") })).toHaveCount(0);
});

test("Elemental Adept taken twice can't have the same damage type", async ({ page }) => {
  const id = await hero(page, {
    starter: "Evocation Wizard", extra: { subclassId: "evocation" },
    feats: { 4: "elemental-adept", 8: "elemental-adept" }, choices: { "feat-4-element": ["fire"], "feat-8-element": ["fire"] },
  });
  await go(page, `#/build/${id}/feats`);
  const [one, two] = [page.locator("#choice-feat-4-element"), page.locator("#choice-feat-8-element")];
  await expect(one.locator(".choice-count")).toHaveText("1/1");
  await expect(two).toContainText("No longer available: Fire");
  await expect(two.locator(".choice-count")).toHaveText("0/1");
  await expect(two.getByRole("button", { name: "Fire", exact: true })).toHaveCount(0);
  await two.getByRole("button", { name: "Cold", exact: true }).click();
  await expect(two.locator(".choice-count")).toHaveText("1/1");
});

test("the chosen feat button and the note on a chosen race card are readable", async ({ page }) => {
  const id = await hero(page, { starter: "Evocation Wizard", extra: { subclassId: "evocation" } });
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme });
    await go(page, `#/build/${id}/feats`);
    await page.getByRole("radio", { name: /Take a feat/ }).first().evaluate((e) => e.click()); // (no tooltip in the way)
    await page.waitForTimeout(400);
    const color = (l) => l.evaluate((e) => getComputedStyle(e).color);
    const on = page.locator(".asi-mode button.on").first();
    expect(await color(on.locator(".term-btn"))).toBe(await color(on));
    await go(page, `#/build/${id}/race`);
    await expect(page.locator(".opt-card.selected .cf-syn").first()).toBeVisible();
    await page.waitForTimeout(400);
    expect((await contrastFailures(page)).filter((x) => x.includes("Good for"))).toEqual([]);
  }
});

test("the page has a browser tab icon that exists", async ({ page, request, baseURL }) => {
  await page.goto("./");
  const href = await page.locator('link[rel="icon"]').getAttribute("href");
  expect((await request.get(new URL(href, baseURL).href)).ok()).toBe(true);
});

test("the play sheet and the paper sheet show our texts, with their own credit", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const id = await hero(page, { feats: { 4: "alert" }, starter: "Life Cleric", extra: { subclassId: "life" } });
  await go(page, `#/sheet/${id}`);
  await view(page, "Features");
  const li = page.locator("#sec-features ul.features > li", { hasText: "Alert (feat)" });
  await li.locator("details.cf-srd summary").click();
  await expect(li.locator(".cf-srd-body")).toContainText("5 to your initiative");
  await expect(li.locator(".cf-own-src")).toHaveText("In our own words · Player’s Handbook p. 165");
  await expect(li.locator(".cf-srd-src")).toHaveCount(0);
});

test("a spell outside the SRD has our text on the play sheet and the paper sheet", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const id = await hero(page, { starter: "Evocation Wizard", extra: { subclassId: "evocation" }, choices: { "high-elf-cantrip": ["Friends"] } });
  const ours = "In our own words · Player’s Handbook p. 244";
  await go(page, `#/sheet/${id}`);
  await page.getByRole("button", { name: /^Utility.*Friends/ }).click();
  await page.getByRole("button", { name: "Full rules text of Friends" }).locator("visible=true").first().click();
  const dlg = page.getByRole("dialog", { name: "Friends" });
  await expect(dlg).toContainText("sway its mood");
  await expect(dlg.locator(".cf-own-src")).toHaveText(ours);
  await expect(dlg.locator(".cf-srd-src")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.evaluate(() => localStorage.setItem("cfpublic.print.v1", JSON.stringify({ spellText: true })));
  await page.goto(`./#/print/${id}`);
  await page.reload();
  const card = (n) => page.locator(".pp-spell").filter({ has: page.locator("h4 em", { hasText: n }) });
  await expect(card("Friends")).toContainText("sway its mood");
  await expect(card("Friends").locator(".cf-own-src")).toHaveText(ours);
  await expect(card("Light").locator(".cf-own-src")).toHaveCount(0);
});
