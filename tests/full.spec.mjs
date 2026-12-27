// "Full description" in the builder: every spell, feature, race, background, feat and
// option opens its full text in place, from srd.json.
import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import { CHARS, HOMEBREW, PHONE, storage, startHero, go, trackErrors, contrastFailures } from "./helpers.mjs";

const LIST = JSON.parse(readFileSync(new URL("./fixtures/no-full-text.json", import.meta.url), "utf8"));
const ALL = "Show everything in full";
const link = (page, name) => page.getByRole("button", { name: `Full description of ${name}`, exact: true });
/** In the list to pick from: a spell the hero already has is listed above it too. */
const pick = (page, name) => page.locator(".spell-pick").getByRole("button", { name: `Full description of ${name}`, exact: true });
const all = (page) => page.getByRole("switch", { name: ALL }).first();
const picks = async (page) => {
  const { updatedAt, updated, ...c } = (await storage(page, CHARS))[0];
  return c;
};
const patch = async (page, p) => {
  await page.evaluate(([k, p]) => {
    const a = JSON.parse(localStorage.getItem(k));
    Object.assign(a[0], p);
    localStorage.setItem(k, JSON.stringify(a));
  }, [CHARS, p]);
  await page.reload();
};

/** Open and close the link: nothing it does may touch the hero, or move the link. */
async function opens(page, name, text) {
  const b = link(page, name).first();
  await expect(b).toHaveAttribute("aria-expanded", "false");
  const before = await picks(page);
  await b.evaluate((e) => e.scrollIntoView({ block: "center" }));
  const y = (await b.boundingBox()).y;
  await b.click();
  await expect(b).toHaveAttribute("aria-expanded", "true");
  const box = page.locator(`[id="${await b.getAttribute("aria-controls")}"]`);
  await expect(box).toContainText(text);
  await expect(box.locator(".cf-srd-src")).toHaveCount(1);
  expect(Math.abs((await b.boundingBox()).y - y)).toBeLessThanOrEqual(1);
  const below = (await box.boundingBox()).y - y;
  expect(below).toBeGreaterThan(20);
  await b.click();
  await expect(b).toHaveAttribute("aria-expanded", "false");
  await expect(box).toHaveCount(0);
  expect(await picks(page)).toEqual(before);
}

/** Every link is a real button of its own, and big enough to tap. */
const badLinks = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".cf-full")]
      .filter((b) => b.getClientRects().length)
      .filter((b) => {
        const r = b.getBoundingClientRect();
        return b.tagName !== "BUTTON" || !b.hasAttribute("aria-expanded") || b.parentElement.closest("button,label,summary") || r.height < 44 || r.width < 44;
      })
      .map((b) => b.getAttribute("aria-label")),
  );
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const [size, viewport] of [["phone", PHONE.viewport], ["desktop", { width: 1280, height: 900 }]])
  test(`${size}: descriptions open in place on every step, without touching the hero`, async ({ page }) => {
    test.setTimeout(90000);
    const errors = trackErrors(page);
    await page.setViewportSize(viewport);
    const id = await startHero(page, "Evocation Wizard");
    await patch(page, { level: 4, subclassId: "evocation", raceId: "elf", subraceId: "high-elf" });
    await go(page, `#/build/${id}/spells`);
    await page.getByRole("tab", { name: "1st" }).click();
    await opens(page, "Magic Missile", "three glowing darts");
    await go(page, `#/build/${id}/class`);
    await opens(page, "Barbarian", "In battle, you fight with primal ferocity");
    await opens(page, "School of Evocation", "Sculpt Spells");
    await page.getByText("What each feature does").first().click();
    await opens(page, "Arcane Recovery", "Once per day when you finish a short rest");
    await go(page, `#/build/${id}/race`);
    await opens(page, "Dwarf", "Stonecunning");
    await opens(page, "High Elf", "Elf Weapon Training");
    await page.getByText("What each trait does").click();
    await opens(page, "Trance", "Elves don’t need to sleep");
    await go(page, `#/build/${id}/background`);
    await opens(page, "Acolyte", "Shelter of the Faithful");
    await go(page, `#/build/${id}/feats`);
    await page.getByRole("radio", { name: /Take a feat/ }).evaluate((e) => e.click()); // (no tooltip in the way)
    await opens(page, "Grappler", "advantage on attack rolls against a creature you are grappling");
    expect(errors).toEqual([]);
  });

test("options have their own descriptions: styles, invocations, metamagic, pacts, spells", async ({ page }) => {
  const id = await startHero(page, "Champion Fighter");
  await go(page, `#/build/${id}/class`);
  await opens(page, "Archery", "+2 bonus to attack rolls you make with ranged weapons");
  await patch(page, { classId: "warlock", subclassId: "fiend", level: 3, choices: {}, multiclass: [] });
  await opens(page, "Agonizing Blast", "add your Charisma modifier");
  await opens(page, "Pact of the Blade", "create a pact weapon");
  await opens(page, "The Fiend", "Fiend Expanded Spells");
  await patch(page, { classId: "sorcerer", subclassId: "draconic", level: 3 });
  await opens(page, "Twinned Spell", "targets only one creature");
  await patch(page, { classId: "druid", subclassId: "land", level: 3 });
  await opens(page, "Coast", "mirror image, misty step");
});

test("opening one leaves the others alone, by mouse or keyboard", async ({ page }) => {
  const id = await startHero(page, "Evocation Wizard");
  await go(page, `#/build/${id}/spells`);
  const [a, b] = [pick(page, "Acid Splash"), pick(page, "Fire Bolt")];
  await a.focus();
  await page.keyboard.press("Enter");
  await expect(a).toHaveAttribute("aria-expanded", "true");
  await b.click();
  await expect(b).toHaveAttribute("aria-expanded", "true");
  await expect(a).toHaveAttribute("aria-expanded", "true");
  await b.focus();
  await page.keyboard.press("Space");
  await expect(b).toHaveAttribute("aria-expanded", "false");
  await expect(a).toHaveAttribute("aria-expanded", "true");
  // Still open when a search has hidden it for a moment.
  await page.getByLabel("Search spells").fill("fire bolt");
  await expect(a).toHaveCount(0);
  await page.getByLabel("Search spells").fill("");
  await expect(a).toHaveAttribute("aria-expanded", "true");
});

test("the switch opens every step, is remembered, and is off at first", async ({ page }) => {
  test.setTimeout(90000);
  await page.setViewportSize(PHONE.viewport);
  const id = await startHero(page, "Evocation Wizard");
  await patch(page, { level: 4, subclassId: "evocation" });
  const before = await picks(page);
  await go(page, `#/build/${id}/spells`);
  await expect(all(page)).not.toBeChecked();
  await all(page).click();
  await page.reload();
  for (const step of ["spells", "race", "class", "background", "feats"]) {
    await go(page, `#/build/${id}/${step}`);
    if (step === "feats") await page.getByRole("radio", { name: /Take a feat/ }).evaluate((e) => e.click()); // (no tooltip in the way)
    await expect(all(page)).toBeChecked();
    await expect(page.locator('.cf-full[aria-expanded="true"]').first()).toBeVisible();
    // The twelve class cards are too long to open at once: those stay closed until tapped.
    const closed = page.locator('.cf-full[aria-expanded="false"]');
    await expect(closed).toHaveCount(step === "class" ? 12 : 0);
    if (step === "class") {
      await expect(link(page, "Barbarian")).toHaveAttribute("aria-expanded", "false");
      await expect(link(page, "School of Evocation")).toHaveAttribute("aria-expanded", "true");
      await link(page, "Barbarian").click();
      await expect(closed).toHaveCount(11);
    }
    expect(await sideways(page), step).toBeLessThanOrEqual(0);
    expect(await badLinks(page), step).toEqual([]);
  }
  await go(page, `#/build/${id}/spells`);
  // One can still be closed by itself.
  await pick(page, "Fire Bolt").click();
  await expect(pick(page, "Fire Bolt")).toHaveAttribute("aria-expanded", "false");
  await expect(pick(page, "Acid Splash")).toHaveAttribute("aria-expanded", "true");
  await all(page).click();
  await expect(page.locator('.cf-full[aria-expanded="true"]')).toHaveCount(0);
  // Only the feat page's own radio was used, so nothing was picked.
  const after = await picks(page);
  const rest = ({ asi, feats, cfStarter, ...c }) => c;
  expect(rest(after)).toEqual(rest(before));
  await go(page, `#/build/${id}/equipment`);
  await expect(page.getByRole("switch", { name: ALL })).toHaveCount(0);
});

test("tables come along, and dark mode stays readable", async ({ page }) => {
  // (The "★ Good for…" note on a chosen card was a shade short before this.)
  const low = async () => (await contrastFailures(page)).filter((x) => !x.includes("★ Good for"));
  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize(PHONE.viewport);
  const id = await startHero(page, "Evocation Wizard");
  await go(page, `#/build/${id}/race`);
  await link(page, "Dragonborn").click();
  await expect(page.locator(".cf-full-box table caption", { hasText: "Draconic Ancestry" })).toBeVisible();
  expect(await low()).toEqual([]);
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForTimeout(400); // the cards fade from one scheme to the other
  expect(await low()).toEqual([]);
});

test("entries without a full text say so once each", async ({ page }) => {
  const id = await startHero(page, "Evocation Wizard");
  await go(page, `#/build/${id}/spells`);
  const row = page.locator(".spell-pick li", { hasText: "Blade Ward" });
  await expect(row.getByText("Full description coming later")).toHaveCount(1);
  await expect(pick(page, "Blade Ward")).toHaveCount(0);
  await patch(page, { raceId: "elf", subraceId: "drow" });
  await go(page, `#/build/${id}/race`);
  const cell = page.locator(".cf-cell", { hasText: "Dark Elf (Drow)" });
  await expect(cell.getByText("Full description coming later")).toHaveCount(1);
  // The list of traits names the ones that are missing, on one line.
  await page.getByText("What each trait does").click();
  const list = page.locator(".trait-list");
  await expect(list.getByText(/Full description coming later/)).toHaveCount(1);
  await expect(list.getByText(/Full description coming later/)).toContainText("Drow Magic");
});

test("homebrew shows its author's text, and no link that only repeats it", async ({ page }) => {
  await page.goto("./");
  await page.evaluate((k) => {
    localStorage.setItem(k, JSON.stringify({
      races: [{ id: "hb-moth", name: "Mothfolk", summary: "Winged night folk.", size: "Medium", speed: 30, darkvision: 0, bonuses: {}, chooseAbilities: 0, traits: [{ name: "Dust", summary: "Your wings shed silver dust." }], languages: [], extraLanguages: 0, skills: [], chooseSkills: 0, armor: [], weapons: [] }],
      spells: [{ id: "hb-glim", name: "Glimmer", level: 0, school: "Evocation", classes: ["wizard"], time: "1 action", range: "30 ft.", components: "V", duration: "Instantaneous", concentration: false, ritual: false, summary: "A small light blinks." }],
    }));
  }, HOMEBREW);
  await page.reload();
  const id = await startHero(page, "Evocation Wizard");
  await go(page, `#/build/${id}/race`);
  await link(page, "Mothfolk").click();
  const box = page.getByRole("group", { name: "Mothfolk" });
  await expect(box).toContainText("Your wings shed silver dust.");
  await expect(box.locator(".cf-srd-src")).toHaveCount(0);
  await go(page, `#/build/${id}/spells`);
  const row = page.locator(".spell-pick li", { hasText: "Glimmer" });
  await expect(row).toContainText("A small light blinks.");
  await expect(row.locator(".cf-full")).toHaveCount(0);
  await expect(row.getByText(/coming later/)).toHaveCount(0);
  // Quick mode hides the summaries, so there the link shows it.
  await page.evaluate(() => localStorage.setItem("cfpublic.mode", "quick"));
  await page.reload();
  await pick(page, "Glimmer").click();
  await expect(row.locator(".cf-full-box")).toContainText("A small light blinks.");
  await expect(row.locator(".cf-srd-src")).toHaveCount(0);
});

test.describe("when the text can't be loaded", () => {
  test.use({ serviceWorkers: "block" });
  test("the link says so, and works once it can be", async ({ page }) => {
    let up = false;
    await page.route("**/srd.json", (r) => (up ? r.continue() : r.abort()));
    const id = await startHero(page, "Evocation Wizard");
    await go(page, `#/build/${id}/spells`);
    const a = pick(page, "Fire Bolt"), b = pick(page, "Acid Splash");
    await a.click();
    const boxA = page.locator(`[id="${await a.getAttribute("aria-controls")}"]`);
    await expect(boxA).toContainText("Couldn’t load the full descriptions");
    await all(page).click();
    await expect(page.locator(".cf-full-all")).toContainText("Couldn’t load the full descriptions");
    await all(page).click();
    await b.click();
    up = true;
    await page.getByRole("button", { name: "Try again" }).first().click();
    await expect(page.locator(".cf-full-box").first()).toContainText("bubble of acid");
    await expect(page.getByText("Couldn’t load")).toHaveCount(0);
  });
  test("it tries again by itself when the device is back online", async ({ page }) => {
    let up = false;
    await page.route("**/srd.json", (r) => (up ? r.continue() : r.abort()));
    const id = await startHero(page, "Evocation Wizard");
    await go(page, `#/build/${id}/spells`);
    await pick(page, "Fire Bolt").click();
    await expect(page.locator(".cf-full-box")).toContainText("Couldn’t load");
    up = true;
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(page.locator(".cf-full-box")).toContainText("1d10 fire damage");
  });
});

test("the level-up box has descriptions too", async ({ page }) => {
  await page.setViewportSize(PHONE.viewport);
  const id = await startHero(page, "Champion Fighter");
  await patch(page, { classId: "rogue", subclassId: null, level: 1, choices: {}, multiclass: [] });
  await go(page, `#/sheet/${id}`);
  await page.getByRole("button", { name: /Level up/ }).first().click();
  const dlg = page.getByRole("dialog");
  await dlg.getByRole("button", { name: "Full description of Cunning Action" }).click();
  await expect(dlg.getByRole("group", { name: "Cunning Action" })).toContainText("your quick thinking and agility");
  await expect(dlg.getByRole("switch", { name: ALL })).not.toBeChecked();
  await patch(page, { level: 2 });
  await page.getByRole("button", { name: /Level up/ }).first().click();
  await dlg.getByRole("button", { name: /^(⬆ )?Level up/ }).click();
  await dlg.getByRole("button", { name: "Full description of Thief" }).click();
  await expect(dlg.getByRole("group", { name: "Thief" })).toContainText("Fast Hands");
  expect(await badLinks(page)).toEqual([]);
  expect((await picks(page)).subclassId).toBe(null);
});

// To tick an entry off, add its text and take it out of tests/fixtures/no-full-text.json.
test("every entry has a full text or is on the list of those that don't yet", async ({ page }) => {
  await page.route("**/app.js", async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, body: (await r.text()) + "\nwindow.__cf = { classes: _s, races: Zo, feats: ec, bgs: Po, spells: Wn, full: cfFull, load: cfFullFetch };" });
  });
  await page.goto("./");
  const out = await page.evaluate(async () => {
    const cf = window.__cf, d = await cf.load(), out = { missing: {}, repeats: {}, noLink: {} };
    const put = (why, kind, name) => ((out[why][kind] ??= []).push(name));
    const add = (kind, name, ...k) => {
      const x = cf.full(d, ...k);
      if (!x) put("noLink", kind, name);
      else if (x.same) put("repeats", kind, name);
      else if (!x.t.length || x.miss.length) put("missing", kind, name);
    };
    // Each option once, however many places offer it; spells are listed as spells.
    const seen = new Set(cf.spells.map((s) => s.name)),
      opts = (list) => {
        for (const ch of list ?? [])
          if (ch.source.kind === "list" && /^(record|cantrip)$/.test(ch.effect))
            for (const o of ch.source.options) {
              const name = `${ch.id}: ${o.name}`;
              if (!seen.has(o.name) && !seen.has(name)) (seen.add(name), add("options", name, "opt", o, ch.id));
            }
      };
    cf.spells.forEach((s) => add("spells", s.name, "spell", s));
    for (const c of cf.classes) {
      add("classes", c.name, "class", c);
      for (const f of c.features) add("class features", `${c.name}: ${f.name}`, "feature", { ...f, classId: c.id, source: c.name });
      c.features.forEach((f) => opts(f.choices));
      for (const s of c.subclasses) {
        add("subclasses", `${c.name}: ${s.name}`, "sub", s, c);
        for (const f of s.features) {
          add("subclass features", `${s.name}: ${f.name}`, "feature", { ...f, classId: c.id, source: s.name });
          opts(f.choices);
        }
      }
    }
    for (const r of cf.races) {
      add("races", r.name, "race", r);
      r.traits.forEach((t) => add("traits", `${r.name}: ${t.name}`, "trait", t, r.name));
      for (const s of r.subraces) {
        add("subraces", s.name, "subrace", s, r);
        s.traits.forEach((t) => add("traits", `${s.name}: ${t.name}`, "trait", t, s.name));
      }
    }
    for (const b of cf.bgs) {
      add("backgrounds", b.name, "bg", b);
      add("background features", `${b.name}: ${b.feature.name}`, "bgf", b);
    }
    for (const r of cf.races) for (const x of [r, ...r.subraces]) opts(x.choices);
    for (const f of cf.feats) {
      add("feats", f.name, "feat", f);
      opts(f.choices);
    }
    return out;
  });
  if (process.env.CF_WRITE_FULL) (await import("node:fs")).writeFileSync(process.env.CF_WRITE_FULL, JSON.stringify(out, null, 1) + "\n");
  expect(out).toEqual(LIST);
});
