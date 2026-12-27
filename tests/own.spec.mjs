// Full descriptions in our own words (own-text.json), for what the SRD doesn't cover.
import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import { CHARS, PHONE, startHero, go, trackErrors, contrastFailures } from "./helpers.mjs";

const file = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const NAMES = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };
const WORDS = ["zero", "one", "two", "three", "four"];
const flat = (p) => p.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join("\n");
const own = () => JSON.parse(file("own-text.json")).feat;

/** The feats step of a level 4 wizard, with the feat list open. */
async function feats(page) {
  const id = await startHero(page, "Evocation Wizard");
  await page.evaluate((k) => {
    const a = JSON.parse(localStorage.getItem(k));
    Object.assign(a[0], { level: 4, subclassId: "evocation" });
    localStorage.setItem(k, JSON.stringify(a));
  }, CHARS);
  await page.reload();
  await go(page, `#/build/${id}/feats`);
  await page.getByRole("radio", { name: /Take a feat/ }).evaluate((e) => e.click()); // (no tooltip in the way)
}

/** The app's own feats. */
async function appFeats(page) {
  await page.route("**/app.js", async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, body: (await r.text()) + "\nwindow.__cf = { feats: ec };" });
  });
  await page.goto("./");
  return page.evaluate(() => JSON.parse(JSON.stringify(window.__cf.feats)));
}

test("every feat has one full text, the SRD's or ours, that agrees with the app's data", async ({ page }) => {
  const list = await appFeats(page),
    srd = JSON.parse(file("srd.json")).ft,
    ours = own(),
    bad = [];
  expect(list.filter((f) => !srd[f.name.toLowerCase()] === !ours[f.id]).map((f) => f.name)).toEqual([]);
  expect(Object.keys(ours).filter((k) => !list.some((f) => f.id === k))).toEqual([]);
  for (const f of list) {
    const p = ours[f.id];
    if (!p) continue;
    const t = flat(p),
      need = (what, re) => re.test(t) || bad.push(`${f.name}: ${what}`);
    // Prerequisite: the first line, in the app's words. None in the data, none in the text.
    if (f.prereq ? p[0] !== `Prerequisite: ${f.prereq.text}` : /prerequisite/i.test(t)) bad.push(`${f.name}: prerequisite`);
    // Ability increase: exactly the ones on offer.
    const line = p.find((x) => /^• Ability increase:/.test(x));
    if (!!line !== !!f.half) bad.push(`${f.name}: ability increase`);
    if (line) {
      const named = Object.keys(NAMES).filter((k) => line.includes(NAMES[k]));
      if (f.half.length === 6 ? !/any one ability/.test(line) : named.join() !== f.half.join()) bad.push(`${f.name}: which ability`);
      if (!/by 1, up to 20/.test(line)) bad.push(`${f.name}: by how much`);
    }
    if (f.resource) {
      need("number of uses", new RegExp(`\\b(${f.resource.max.fixed}|${WORDS[f.resource.max.fixed]})\\b`, "i"));
      need("recharge", f.resource.reset === "long" ? /long rest/ : /short or long rest/);
      f.resource.die && need("die", new RegExp(`\\b${f.resource.die}\\b`));
    }
    for (const c of f.choices ?? []) {
      if (c.id === "class") need("classes", /bard, cleric, druid, sorcerer, warlock or wizard/);
      else if (c.id === "element") c.source.options.forEach((o) => need(o.name, new RegExp(o.name, "i")));
      else need(`${c.choose} ${c.id}`, new RegExp(`\\b${WORDS[c.choose]}\\b`, "i"));
    }
    for (const a of f.grants?.armor ?? []) need(`${a} proficiency`, new RegExp(a === "shield" ? "shields" : a, "i"));
    // Every number in the summary and the Actions notes is in the text too.
    const uses = typeof f.use === "object" ? Object.values(f.use).filter((x) => typeof x === "string") : [];
    for (const n of new Set([f.summary, ...uses].join(" ").match(/\d*d\d+|[+−]?\d+/g) ?? [])) {
      const m = n.replace(/^[+−]/, "");
      need(`the number ${n}`, new RegExp(`(^|[^\\d])${m}(?!\\d)${WORDS[m] ? `|\\b${WORDS[m]}\\b` : ""}`, "i"));
    }
    // One line a benefit; nothing left unfinished.
    if (p.some((x) => typeof x === "string" && !/^(• |Prerequisite: )/.test(x))) bad.push(`${f.name}: a line that is no bullet`);
    if (/TODO|\?\?/.test(t)) bad.push(`${f.name}: unfinished`);
  }
  expect(bad).toEqual([]);
});

// The numbers the sheet calculates with.
test("the texts give the numbers the sheet uses", () => {
  const t = Object.fromEntries(Object.entries(own()).map(([k, p]) => [k, flat(p)]));
  expect(t.alert).toMatch(/5 to your initiative/);
  expect(t.tough).toMatch(/twice your level[^]*2 more/);
  expect(t.mobile).toMatch(/speed[^.]*10 feet/);
  expect(t.observant).toMatch(/\+5[^.]*passive[^.]*Perception[^.]*Investigation/);
  expect(t["medium-armor-master"]).toMatch(/3 [^.]*instead of 2/);
  expect(t["tavern-brawler"]).toMatch(/1d4/);
});

// docs/feats-review.md is what Keith checks against the book, so it has to be what the app shows.
test("the review file holds the same texts, in order, with the page numbers", async ({ page }) => {
  const list = (await appFeats(page)).filter((f) => own()[f.id]).sort((a, b) => a.name.localeCompare(b.name)),
    parts = file("docs/feats-review.md").split(/^## /m).slice(1);
  expect(parts.map((x) => x.split("\n")[0])).toEqual(list.map((f) => `${f.name} (p. ${f.page})`));
  for (const [i, f] of list.entries())
    expect(parts[i].split("\n").slice(1).filter((x) => x && !x.startsWith(">")).map((x) => x.replace(/^- /, "• "))).toEqual(own()[f.id]);
});

test("a feat says whose words it has, and never credits the SRD for ours", async ({ page }) => {
  const errors = trackErrors(page);
  await feats(page);
  const open = async (name) => {
    await page.getByRole("button", { name: `Full description of ${name}`, exact: true }).click();
    return page.getByRole("group", { name, exact: true });
  };
  const alert = await open("Alert");
  await expect(alert).toContainText("5 to your initiative");
  await expect(alert.locator(".cf-own-src")).toHaveText("In our own words · Player’s Handbook p. 165");
  await expect(alert.locator(".cf-srd-src")).toHaveCount(0);
  const grappler = await open("Grappler");
  await expect(grappler.locator(".cf-srd-src")).toContainText("System Reference Document 5.1");
  await expect(grappler.locator(".cf-own-src")).toHaveCount(0);
  await expect(page.locator(".feat-list").getByText("coming later")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("all feats open at 390 px: no sideways scroll, readable in both themes", async ({ page }) => {
  await page.setViewportSize(PHONE.viewport);
  await feats(page);
  await page.getByRole("switch", { name: "Show everything in full" }).click();
  await expect(page.locator(".feat-list .cf-full-box")).toHaveCount(42);
  const wide = () => page.evaluate(() => [document.documentElement, document.querySelector(".feat-list")].map((e) => e.scrollWidth - e.clientWidth));
  expect(Math.max(...(await wide()))).toBeLessThanOrEqual(0);
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme });
    await page.waitForTimeout(400); // the colours fade from one scheme to the other
    const src = await page.locator(".cf-own-src").first().evaluate((e) => e.textContent.slice(0, 20));
    expect((await contrastFailures(page)).filter((x) => x.includes(src))).toEqual([]);
  }
});

test.describe("when only our own texts can't be loaded", () => {
  test.use({ serviceWorkers: "block" });
  test("the link says so, and works after another try", async ({ page }) => {
    let up = false;
    await page.route("**/own-text.json", (r) => (up ? r.continue() : r.abort()));
    await feats(page);
    await page.getByRole("button", { name: "Full description of Alert", exact: true }).click();
    const box = page.getByRole("group", { name: "Alert", exact: true });
    await expect(box).toContainText("Couldn’t load the full descriptions");
    up = true;
    await box.getByRole("button", { name: "Try again" }).click();
    await expect(box).toContainText("5 to your initiative");
  });
});
