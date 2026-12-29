// "Full description" in the builder: every spell, feature, race, background, feat and
// option opens its full text in place, from srd.json.
import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import { CHARS, HOMEBREW, PHONE, storage, startHero, go, trackErrors, contrastFailures, readAll } from "./helpers.mjs";

const LIST = JSON.parse(readFileSync(new URL("./fixtures/no-full-text.json", import.meta.url), "utf8"));
const ALL = "Show everything in full";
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

/** Reading about an answer never touches the hero, or moves what was tapped. */
async function opens(page, name, text, src = ".cf-srd-src") {
  const before = await picks(page),
    arrow = page.getByRole("button", { name: `Read about ${name}`, exact: true }).first();
  await arrow.or(page.getByRole("button", { name: `Read Everything: ${name}`, exact: true })).first().waitFor();
  if (await arrow.count()) {
    await arrow.evaluate((e) => e.scrollIntoView({ block: "center" }));
    const y = (await arrow.boundingBox()).y;
    await arrow.click();
    expect(Math.abs((await arrow.boundingBox()).y - y)).toBeLessThanOrEqual(1);
  }
  const b = page.getByRole("button", { name: `Read Everything: ${name}`, exact: true });
  await expect(b).toHaveAttribute("aria-expanded", "false");
  await b.click();
  const less = page.getByRole("button", { name: `Show Less: ${name}`, exact: true });
  await expect(less).toHaveAttribute("aria-expanded", "true");
  const box = page.locator(`[id="${await less.getAttribute("aria-controls")}"]`);
  await expect(box).toContainText(text);
  await expect(box.locator(src)).toHaveCount(1);
  await less.click();
  await expect(box).toHaveCount(0);
  if (await arrow.count()) {
    await arrow.click();
    await expect(b).toHaveCount(0);
  }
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

test("phone: every answer can be read in full, without touching the hero", async ({ page }) => {
  test.setTimeout(90000);
  const errors = trackErrors(page);
  await page.setViewportSize(PHONE.viewport);
  const id = await startHero(page, "The Wizard");
  await patch(page, { level: 4, subclassId: "evocation", raceId: "elf", subraceId: "high-elf" });
  await go(page, `#/build/${id}/class`);
  await opens(page, "Barbarian", "In battle, you fight with primal ferocity");
  await opens(page, "School of Evocation", "Sculpt Spells");
  await go(page, `#/build/${id}/race`);
  await opens(page, "Dwarf", "Stonecunning");
  await opens(page, "High Elf", "Elf Weapon Training");
  await go(page, `#/build/${id}/background`);
  await opens(page, "Acolyte", "Shelter of the Faithful");
  await go(page, `#/build/${id}/spells`);
  await page.getByRole("button", { name: /^Spellbook/ }).click();
  await opens(page, "Magic Missile", "three glowing darts");
  expect(await badLinks(page)).toEqual([]);
  expect(await sideways(page)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test("desktop: the chosen answer has a card with everything about it", async ({ page }) => {
  const errors = trackErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  const id = await startHero(page, "The Wizard");
  await go(page, `#/build/${id}/class`);
  await opens(page, "Wizard", "Arcane Recovery");
  await go(page, `#/build/${id}/race`);
  await opens(page, "Elf", "Trance");
  await opens(page, "Dark Elf (Drow)", "faerie fire once", ".cf-own-src");
  await go(page, `#/build/${id}/background`);
  await opens(page, "Sage", "Researcher", ".cf-own-src");
  expect(errors).toEqual([]);
});

test("options have their own descriptions: styles, invocations, metamagic, pacts, spells", async ({ page }) => {
  const id = await startHero(page, "The Fighter");
  await go(page, `#/build/${id}/skills`);
  await opens(page, "Archery", "+2 bonus to attack rolls you make with ranged weapons");
  await patch(page, { classId: "warlock", subclassId: "fiend", level: 3, choices: {}, multiclass: [] });
  await opens(page, "Agonizing Blast", "add your Charisma modifier");
  await opens(page, "Pact of the Blade", "create a pact weapon");
  await patch(page, { classId: "sorcerer", subclassId: "draconic", level: 3 });
  await opens(page, "Twinned Spell", "targets only one creature");
  await patch(page, { classId: "warlock", subclassId: "fiend" });
  await go(page, `#/build/${id}/class`);
  await opens(page, "The Fiend", "Fiend Expanded Spells");
});

test("opening one leaves the others alone, by mouse or keyboard", async ({ page }) => {
  const id = await startHero(page, "The Wizard");
  await go(page, `#/build/${id}/spells`);
  const arrow = (n) => page.getByRole("button", { name: `Read about ${n}`, exact: true }),
    [a, b] = [arrow("Acid Splash"), arrow("Mage Hand")];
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
});

test("the switch opens every feat, is remembered, and is off at first", async ({ page }) => {
  await page.setViewportSize(PHONE.viewport);
  const id = await startHero(page, "The Wizard");
  await patch(page, { level: 4, subclassId: "evocation" });
  await go(page, `#/build/${id}/feats`);
  const feat = () => page.getByRole("radio", { name: /Take a feat/ }).evaluate((e) => e.click()); // (no tooltip in the way)
  await feat();
  await expect(all(page)).not.toBeChecked();
  await all(page).click();
  await page.reload();
  await feat();
  await expect(all(page)).toBeChecked();
  await expect(page.locator('.cf-full[aria-expanded="true"]').first()).toBeVisible();
  await expect(page.locator('.cf-full[aria-expanded="false"]')).toHaveCount(0);
  expect(await sideways(page)).toBeLessThanOrEqual(0);
  expect(await badLinks(page)).toEqual([]);
  // One can still be closed by itself.
  const grappler = page.getByRole("button", { name: "Full description of Grappler", exact: true });
  await grappler.click();
  await expect(grappler).toHaveAttribute("aria-expanded", "false");
  await all(page).click();
  await expect(page.locator('.cf-full[aria-expanded="true"]')).toHaveCount(0);
});

test("tables come along, and dark mode stays readable", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize(PHONE.viewport);
  const id = await startHero(page, "The Wizard");
  await go(page, `#/build/${id}/race`);
  await readAll(page, "Dragonborn");
  await expect(page.locator(".cf-full-box table caption", { hasText: "Draconic Ancestry" })).toBeVisible();
  expect(await contrastFailures(page)).toEqual([]);
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForTimeout(400); // the cards fade from one scheme to the other
  expect(await contrastFailures(page)).toEqual([]);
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
  await page.setViewportSize(PHONE.viewport);
  const id = await startHero(page, "The Wizard");
  await go(page, `#/build/${id}/race`);
  const box = await readAll(page, "Mothfolk");
  await expect(box).toContainText("Your wings shed silver dust.");
  await expect(box.locator(".cf-srd-src")).toHaveCount(0);
  await go(page, `#/build/${id}/spells`);
  const row = page.locator(".cf-op", { hasText: "Glimmer" });
  await expect(row).toContainText("A small light blinks.");
  await expect(row.locator(".cf-tag")).toHaveText("Homebrew");
  await row.getByRole("button", { name: "Read about Glimmer" }).click();
  await expect(row.locator(".cf-full")).toHaveCount(0);
});

test.describe("when the text can't be loaded", () => {
  test.use({ serviceWorkers: "block" });
  const down = async (page) => {
    const net = { up: false };
    await page.route("**/srd.json", (r) => (net.up ? r.continue() : r.abort()));
    const id = await startHero(page, "The Wizard");
    await go(page, `#/build/${id}/spells`);
      await expect(await readAll(page, "Mage Hand")).toContainText("Couldn’t load the full descriptions");
    return net;
  };
  test("the link says so, and works once it can be", async ({ page }) => {
    const net = await down(page);
    await expect(await readAll(page, "Acid Splash")).toContainText("Couldn’t load the full descriptions");
    net.up = true;
    await page.getByRole("button", { name: "Try again" }).first().click();
    await expect(page.locator(".cf-full-box", { hasText: "bubble of acid" })).toBeVisible();
    await expect(page.getByText("Couldn’t load")).toHaveCount(0);
  });
  test("it tries again by itself when the device is back online", async ({ page }) => {
    const net = await down(page);
    net.up = true;
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(page.locator(".cf-full-box")).toContainText("spectral, floating hand");
  });
});

test("the level-up box has descriptions too", async ({ page }) => {
  await page.setViewportSize(PHONE.viewport);
  const id = await startHero(page, "The Fighter");
  await patch(page, { classId: "rogue", subclassId: null, level: 1, choices: {}, multiclass: [] });
  await go(page, `#/sheet/${id}`);
  await page.getByRole("button", { name: /^(Level Up$|Ready for level)/ }).first().click();
  const dlg = page.getByRole("dialog");
  await dlg.getByRole("button", { name: "Full description of Cunning Action" }).click();
  await expect(dlg.getByRole("group", { name: "Cunning Action" })).toContainText("your quick thinking and agility");
  await expect(dlg.getByRole("switch", { name: ALL })).not.toBeChecked();
  await patch(page, { level: 2 });
  await page.getByRole("button", { name: /^(Level Up$|Ready for level)/ }).first().click();
  await dlg.getByRole("button", { name: /^Level up/ }).click();
  await dlg.getByRole("button", { name: "Full description of Thief" }).click();
  await expect(dlg.getByRole("group", { name: "Thief" })).toContainText("Fast Hands");
  expect(await badLinks(page)).toEqual([]);
  expect((await picks(page)).subclassId).toBe(null);
});

test("every entry has a full text, except the bare names that need none", async ({ page }) => {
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
      else if (!x.t.length || x.t.some((y) => !y.x && !y.p?.length)) put("missing", kind, name);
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
