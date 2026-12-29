// Every main screen opens without errors and fits its width.
import { test, expect } from "@playwright/test";
import { CHARS, PHONE, trackErrors, startHero, go, view, hurt, heal, nameField } from "./helpers.mjs";

const screens = (id) => [
  ["Home", "#/"],
  ...["class", "race", "background", "abilities", "skills", "equipment", "details", "review"].map((q) => [`Builder, ${q}`, `#/build/${id}/${q}`]),
  ["Play sheet", `#/sheet/${id}`],
  ["Print view", `#/print/${id}`],
  ["Rules", "#/rules"],
  ["Homebrew", "#/homebrew"],
];

for (const [label, opts] of [["desktop", { viewport: { width: 1280, height: 850 } }], ["phone", PHONE]]) {
  test.describe(label, () => {
    test.use(opts);
    test("screens load without errors or sideways scrolling", async ({ page }) => {
      const errors = trackErrors(page);
      const id = await startHero(page);
      for (const [name, hash] of screens(id)) {
        await go(page, hash);
        await expect(page.locator("main"), name).toBeVisible();
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
        expect(overflow, `${name} scrolls sideways`).toBe(false);
      }
      expect(errors).toEqual([]);
    });
  });
}

test("desktop header stays on one row, even with a long name", async ({ page }) => {
  await startHero(page);
  await nameField(page).fill("Seraphina Wintermoor of the Silver Vale");
  const id = await page.evaluate(() => JSON.parse(localStorage.getItem("cfpublic.characters.v1"))[0].id);
  await go(page, `#/sheet/${id}`);
  for (let w = 1300; w >= 900; w -= 50) {
    await page.setViewportSize({ width: w, height: 800 });
    const h = await page.locator(".topbar").evaluate((t) => t.getBoundingClientRect().height);
    expect(h, `header height at ${w}px`).toBeLessThan(80);
  }
});

test("phone: pinned sheet controls leave most of the screen for content", async ({ browser }) => {
  const page = await (await browser.newContext(PHONE)).newPage();
  const id = await startHero(page);
  await go(page, `#/sheet/${id}`);
  await page.mouse.wheel(0, 900);
  await page.waitForTimeout(300);
  const share = await page.evaluate(
    () =>
      [".cf-pin", ".cf-dock"]
        .map((s) => document.querySelector(s).getBoundingClientRect().height)
        .reduce((a, b) => a + b, 0) / innerHeight,
  );
  expect(share).toBeLessThan(0.3);
});

test("phone: Hurt and Heal stay pinned at the top and open a small form", async ({ browser }) => {
  const page = await (await browser.newContext(PHONE)).newPage();
  const id = await startHero(page);
  await go(page, `#/sheet/${id}`);
  await page.mouse.wheel(0, 900);
  await expect.poll(() => page.locator(".cf-pin").evaluate((e) => Math.round(e.getBoundingClientRect().top))).toBe(0);
  const now = page.locator(".cf-pin .hp-now");
  await hurt(page, 4);
  await expect(now).toContainText("7 of 11");
  await expect(page.locator(".hp-controls")).toHaveCount(0);
  await heal(page, 2);
  await expect(now).toContainText("9 of 11");
  await heal(page, 4, "Add as Temporary");
  await expect(now.locator(".temp-badge")).toContainText("4");
  for (const name of ["Hurt", "Heal"]) await expect(page.getByRole("button", { name, exact: true })).toHaveCount(1);
});

test("phone: a roll shows a slip above the bar; tapping it opens the dice, and the choice of advantage is used once", async ({ browser }) => {
  for (const width of [320, 390]) {
    const page = await (await browser.newContext({ ...PHONE, viewport: { width, height: 664 } })).newPage();
    const id = await startHero(page);
    await go(page, `#/sheet/${id}`);
    await expect(page.locator(".roll-slip, .roll-tray.open")).toHaveCount(0);
    await page.locator(".cf-plate").first().click();
    const slip = page.locator(".roll-slip");
    await expect(slip).toContainText("Strength check");
    const [sb, dt] = await page.evaluate(() => [".roll-slip", ".cf-dicebtn"].map((s) => document.querySelector(s).getBoundingClientRect()).map((r, i) => (i ? r.top : r.bottom)));
    expect(sb, `slip clears the bar at ${width}px`).toBeLessThanOrEqual(dt + 1);
    await slip.locator(".cf-peek").click();
    await expect(page.locator(".roll-tray.open")).toContainText("Roll Any Dice");
    await page.getByRole("radio", { name: "Advantage", exact: true }).click();
    await page.getByRole("button", { name: "Close the dice" }).click();
    await expect(page.locator(".roll-tray.open")).toHaveCount(0);
    await page.locator(".cf-plate").first().click();
    await expect(slip).toContainText(/advantage/i);
  }
});

test("phone: tapping a term keeps its tooltip on screen", async ({ browser }) => {
  const page = await (await browser.newContext(PHONE)).newPage();
  const id = await startHero(page);
  await go(page, `#/sheet/${id}`);
  await view(page, "Skills");
  for (const name of ["Athletics", "Medicine", "Survival"]) {
    await page.locator(".cf-sk .term-btn").getByText(name, { exact: true }).first().tap();
    // The open tooltip's left and right edges, once one is showing.
    const edges = () =>
      page.evaluate(() => {
        const r = [...document.querySelectorAll(".tip")]
          .map((t) => t.getBoundingClientRect())
          .find((b) => b.width > 0);
        return r ? [Math.round(r.left), Math.round(r.right)] : null;
      });
    await expect.poll(edges, { message: `${name} tooltip is shown` }).not.toBeNull();
    const [left, right] = await edges();
    expect(left, `${name} tooltip left edge`).toBeGreaterThanOrEqual(0);
    expect(right, `${name} tooltip right edge`).toBeLessThanOrEqual(390);
    await page.evaluate(() => document.activeElement.blur());
  }
});

test("desktop: a hero card shows its class painting and keeps its buttons on one row", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await startHero(page);
  await page.goto("./");
  const card = page.locator(".char-card").first();
  await expect(card.locator('.char-main img[src^="img/"]')).toBeVisible();
  const mids = await card
    .locator(".char-actions > *")
    .evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2)));
  expect(Math.max(...mids) - Math.min(...mids)).toBeLessThan(6);
});

test("the sheet's Rest menu offers a short and a long rest", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const id = await startHero(page);
  await go(page, `#/sheet/${id}`);
  await page.getByRole("button", { name: "Take a short or long rest" }).click();
  await expect(page.getByRole("menuitem", { name: /Short rest/i })).toBeVisible();
  await page.getByRole("menuitem", { name: /Long rest/i }).click();
  await expect(page.getByRole("menuitem", { name: /Long rest/i })).toHaveCount(0);
});

test("conditions list opens and closes with a clearly named toggle", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const id = await startHero(page);
  await go(page, `#/sheet/${id}`);
  const more = page.getByRole("button", { name: /^Show \d+ more/ });
  await more.click();
  await expect(page.getByRole("button", { name: "+ Petrified" })).toBeVisible();
  await page.getByRole("button", { name: /^Show fewer/ }).click();
  await expect(page.getByRole("button", { name: "+ Petrified" })).toHaveCount(0);
  await expect(more).toBeVisible();
});

test("Actions shows what you can do in order, and folds remember whether they were open", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const id = await startHero(page, "The Fighter");
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("cfp.fold.")).forEach((k) => localStorage.removeItem(k)));
  await go(page, `#/sheet/${id}`);
  expect((await page.locator(".cf-colact .cf-sechd h3").allInnerTexts()).slice(0, 6)).toEqual(["Move", "Action", "Bonus Action", "Reaction", "Uses Left Today", "Conditions"]);
  await expect(page.locator(".act-bonus")).toContainText("Second Wind");
  await expect(page.locator(".act-reaction")).toContainText("Opportunity Attack");
  const other = page.locator(".act-action .cf-fold", { has: page.getByRole("button", { name: /Something Else/ }) });
  await expect(other.getByText("Grapple", { exact: true })).toHaveCount(0);
  await other.getByRole("button", { name: /Something Else/ }).click();
  for (const a of ["Grapple", "Shove", "Dash", "Disengage", "Dodge", "Help", "Hide", "Ready", "Search"])
    await expect(other.getByText(a, { exact: true }).first()).toBeVisible();
  await page.reload();
  await expect(other.getByText("Grapple", { exact: true })).toBeVisible();
});

test("search finds things by their plain names and takes you there", async ({ browser }) => {
  for (const opts of [{ viewport: { width: 1280, height: 850 } }, PHONE]) {
    const page = await (await browser.newContext(opts)).newPage();
    const errors = trackErrors(page);
    const id = await startHero(page, "The Wizard");
    await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("cfp.fold.")).forEach((k) => localStorage.removeItem(k)));
    await go(page, `#/sheet/${id}`);
    const box = page.locator(".cf-find input"),
      hits = page.locator(".cf-hits button");
    const find = async (words, name, target) => {
      await box.fill(words);
      await hits.filter({ hasText: name }).first().click();
      await expect(page.locator(target).first(), `${words} shows ${name}`).toBeInViewport();
      await expect(page.locator(".cf-hits")).toHaveCount(0);
    };
    await find("sneak", "Stealth", '[data-find="k:stealth"]');
    await find("sneak", "Hide", '[data-find^="o:Hide"]');
    await find("fire bolt", "Fire Bolt", '[data-find^="s:"]');
    await find("dagger", "Dagger", '[data-find^="a:"]');
    await box.fill("zzzz");
    await expect(page.locator(".cf-hits")).toContainText(/nothing/i);
    expect(errors).toEqual([]);
  }
});

const SMITE =
  "Use after you hit with a melee weapon. Costs no action. Spend a spell slot: +2d8 radiant damage, +1d8 for each slot level above 1st (5d8 at most), +1d8 against undead or fiends.";
// Change the hero in storage, then open its sheet again.
const reopen = async (page, id, patch) => {
  await page.evaluate(
    ([k, id, patch]) => {
      const cs = JSON.parse(localStorage.getItem(k));
      Object.assign(cs.find((c) => c.id === id), patch);
      localStorage.setItem(k, JSON.stringify(cs));
    },
    [CHARS, id, patch],
  );
  await page.goto(`./#/sheet/${id}`);
  await page.reload();
  await expect(page.locator(".act-action .cf-card").first()).toBeVisible();
};

test("Divine Smite is listed after a paladin's weapon attacks, with a note to use it after a hit", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const id = await startHero(page, "The Fighter"),
    smite = page.locator(".cf-colact .cf-card").filter({ has: page.locator(".nm", { hasText: "Divine Smite" }) }),
    rogue = { classId: "rogue", subclassId: null, level: 3, hpRolls: [] },
    paladin = (level) => ({ classId: "paladin", subclassId: null, level, hpRolls: [] });
  await reopen(page, id, { classId: "paladin", subclassId: null, level: 1, choices: {}, multiclass: [] });
  await expect(page.locator(".act-action")).toContainText("Divine Sense"); // it is a paladin
  await expect(smite).toHaveCount(0);

  await reopen(page, id, { level: 2 });
  await expect(smite).toHaveCount(1);
  await expect(smite.locator("small")).toHaveText("Paladin 2");
  await expect(smite.locator(".meta")).toHaveText(SMITE);
  await expect(smite.locator("button")).toHaveCount(0);
  // After every weapon attack, before the features that take an action; nowhere else.
  const cards = await page.locator(".act-action .cf-card").evaluateAll((els) => els.map((e) => (e.classList.contains("atk") ? "attack" : e.querySelector(".nm").firstChild.textContent)));
  const at = cards.indexOf("Divine Smite");
  expect(at).toBeGreaterThan(0);
  expect(cards.slice(0, at).every((c) => c === "attack")).toBe(true);
  expect(cards.slice(at + 1)).not.toContain("attack");
  expect(cards.slice(at + 1)).toContain("Divine Sense");

  // No weapons at all; higher levels, where Improved Divine Smite needs no card of its own.
  await reopen(page, id, { level: 11, equipmentMode: "gold", equipment: {}, purchases: {}, extraItems: {} });
  await expect(page.locator(".act-action .cf-card.atk .nm")).toHaveText(["Unarmed strike"]);
  await expect(smite).toHaveCount(1);

  // Several classes: only the paladin levels count.
  await reopen(page, id, { classId: "fighter", level: 6, multiclass: [paladin(1)] });
  await expect(smite).toHaveCount(0);
  await reopen(page, id, { level: 7, multiclass: [paladin(2)] });
  await expect(smite).toHaveCount(1);
  await reopen(page, id, { level: 20, multiclass: [rogue] });
  await expect(smite).toHaveCount(0);
});

test("tooltips are readable in dark mode", async ({ browser }) => {
  const page = await (await browser.newContext({ colorScheme: "dark", viewport: { width: 1280, height: 800 } })).newPage();
  const id = await startHero(page, "The Fighter");
  await go(page, `#/sheet/${id}`);
  await page.locator(".cf-vit .term-btn").first().hover();
  const [bg, fg] = await page.locator(".cf-vit .tip").first().evaluate((t) => {
    const cs = getComputedStyle(t);
    return [cs.backgroundColor, getComputedStyle(t.querySelector(".tip-what")).color];
  });
  // Luminance from an rgb() string.
  const lum = (c) => {
    const [r, g, b] = c.match(/\d+(\.\d+)?/g).slice(0, 3).map((v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
  expect((hi + 0.05) / (lo + 0.05)).toBeGreaterThan(4.5);
});

test("the sheet lists all six saving throws and all 18 skills, trained ones marked, at every size", async ({ browser }) => {
  for (const opts of [{ viewport: { width: 1280, height: 800 } }, PHONE]) {
    const page = await (await browser.newContext(opts)).newPage();
    const id = await startHero(page);
    await go(page, `#/sheet/${id}`);
    await view(page, "Skills");
    await expect(page.locator(".cf-sk:visible")).toHaveCount(18);
    await expect(page.locator(".cf-saves .cf-row1:visible")).toHaveCount(6);
    await expect(page.locator(".cf-plate:visible")).toHaveCount(6);
    // Medicine, Insight, Persuasion, Religion: a trained skill says so without colour.
    await expect(page.locator(".cf-sk.p")).toHaveCount(4);
    await expect(page.locator('.cf-sk.p .mk[title="trained"]')).toHaveCount(4);
  }
});

test("spell slots toggle by tapping, with no Use 1 / Undo buttons", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const id = await startHero(page);
  await go(page, `#/sheet/${id}`);
  const row = page.locator(".slot-level").first();
  await expect(row.getByRole("button", { name: /Use 1|Undo/ })).toHaveCount(0);
  await expect(row).toContainText("2 left");
  const box = row.locator(".slot-tile").first();
  await box.click();
  await expect(row).toContainText("1 left");
  // Available slots come first; the used one moves to the end, and tapping it undoes.
  await expect(row.locator(".slot-tile").first()).toHaveClass(/open/);
  await expect(row.locator(".slot-tile").last()).toHaveClass(/used/);
  await row.locator(".slot-tile").last().click();
  await expect(row).toContainText("2 left");
});

test("every spell has the same Cast button, on the spell's own line", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const id = await startHero(page);
  await go(page, `#/sheet/${id}`);
  await view(page, "Actions");
  const rows = page.locator("#sec-spells .spell-row");
  const n = await rows.count();
  expect(n).toBeGreaterThan(5);
  const info = await rows.evaluateAll((els) =>
    els.map((r) => {
      const b = r.querySelector(".spell-actions button");
      const line = r.querySelector(".spell-line").getBoundingClientRect();
      const br = b?.getBoundingClientRect();
      return { name: r.querySelector(".spell-line").innerText.split("\n")[0], text: b?.innerText.trim(), icon: !!b?.querySelector("svg"), sameLine: !!br && br.top < line.bottom && br.bottom > line.top };
    }),
  );
  for (const r of info) {
    expect(r.text, `${r.name} Cast button`).toBe("Cast");
    expect(r.icon, `${r.name} Cast has no icon`).toBe(false);
    expect(r.sameLine, `${r.name} Cast on its line`).toBe(true);
  }
});

test("Notes comes before Personality, which groups traits, ideals, bonds and flaws", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const id = await startHero(page);
  await go(page, `#/sheet/${id}`);
  await view(page, "About");
  const heads = await page.locator(".sheet-story h3").allInnerTexts();
  // The party panel (online profiles are set up on this site) sits between them.
  expect(heads.slice(0, 3)).toEqual(["Notes", "Party", "Personality"]);
  await expect(page.locator(".cf-persona h4")).toHaveText(["Traits", "Ideals", "Bonds", "Flaws"]);
});

test("phone: one long page; the bar at the bottom jumps to each part and marks where you are", async ({ browser }) => {
  for (const width of [320, 360, 390]) {
    const page = await (await browser.newContext({ ...PHONE, viewport: { width, height: 700 } })).newPage();
    const id = await startHero(page);
    await go(page, `#/sheet/${id}`);
    const dock = page.locator(".cf-dock");
    for (const [name, sel] of [["Skills / Saves", ".cf-stats"], ["Gear", "#sec-gear"], ["About", ".cf-vstory"], ["Actions", ".cf-colact"]]) {
      await dock.getByRole("button", { name, exact: true }).click();
      await expect(dock.locator("button.on"), `after tapping ${name}`).toHaveText(name);
      await expect
        .poll(async () => Math.abs(await page.evaluate((s) => document.querySelector(s).getBoundingClientRect().top - document.querySelector(".cf-pin").getBoundingClientRect().bottom, sel)), { message: `${name} sits under the hit points` })
        .toBeLessThan(name === "Actions" ? 260 : 90);
    }
    // Nothing in the bar is cut off.
    expect(await dock.locator("button").evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).length), `bar at ${width}px`).toBe(0);
  }
});

test("ability plates roll a check, and Cast a Spell groups spells by what they do", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const id = await startHero(page, "The Wizard");
  await go(page, `#/sheet/${id}`);
  const plate = page.locator(".cf-plate[data-ab=int]");
  await expect(plate).toContainText("Key");
  await expect(page.locator(".cf-plate em")).toHaveCount(1);
  await plate.click();
  await expect(page.locator(".roll-tray")).toContainText("Intelligence check");
  const cast = page.locator(".act-action .cf-fold", { has: page.getByRole("button", { name: /^Cast a Spell/ }) });
  await expect(cast.locator('.cf-sg[data-cat="dmg"]')).toContainText("Fire Bolt");
  await expect(cast.locator('.cf-sg[data-cat="ctl"] .sh')).toContainText("Sleep");
  await expect(cast.locator('.cf-sg[data-cat="ctl"] .rows')).toHaveCount(0);
  await expect(page.locator(".act-reaction")).toContainText("Shield");
  await cast.getByRole("button", { name: "Cast Magic Missile" }).click();
  await cast.locator(".cast-choose").getByRole("button", { name: /1st level/ }).click();
  await expect(page.locator(".cf-res .slot-level").first()).toContainText("1 left");
});

test("short window: the left page stays while the right page scrolls to its end", async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 1400, height: 620 } });
  const errors = trackErrors(page);
  const id = await startHero(page, "Wizard");
  await go(page, `#/sheet/${id}`);
  const right = page.locator(".cf-scroll");
  await right.evaluate((e) => (e.scrollTop = e.scrollHeight));
  await expect.poll(() => right.evaluate((e) => e.scrollTop)).toBeGreaterThan(100);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await expect(page.getByRole("button", { name: "Hurt", exact: true })).toBeInViewport();
  expect(errors).toEqual([]);
  await page.close();
});

test("Concentrating sits with the conditions; non-casters see it only while concentrating", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const id = await startHero(page);
  await go(page, `#/sheet/${id}`);
  await expect(page.locator("#sec-cond .cf-conc")).toHaveText("Concentrating on: nothing");
  const fid = await startHero(page, "Fighter");
  await go(page, `#/sheet/${fid}`);
  await expect(page.locator(".cf-conc")).toHaveCount(0);
  await page.evaluate((fid) => {
    const k = "cfpublic.characters.v1";
    const cs = JSON.parse(localStorage.getItem(k));
    const c = cs.find((x) => x.id === fid);
    c.play = { ...(c.play || {}), concentration: "Potion of Growth" };
    localStorage.setItem(k, JSON.stringify(cs));
  }, fid);
  await page.reload();
  await expect(page.locator("#sec-cond .cf-conc")).toContainText("Potion of Growth");
});

test("About holds the features and then the story", async ({ browser }) => {
  for (const opts of [{ viewport: { width: 1280, height: 900 } }, PHONE]) {
    const page = await (await browser.newContext(opts)).newPage();
    const id = await startHero(page);
    await go(page, `#/sheet/${id}`);
    await view(page, "About");
    const tops = await page.evaluate(() => ["#sec-features", ".sheet-story"].map((s) => document.querySelector(s).getBoundingClientRect().top));
    expect(tops[0]).toBeLessThan(tops[1]);
  }
});

test("Play sheet: tap the portrait to upload one", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const id = await startHero(page);
  await go(page, `#/sheet/${id}`);
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==",
    "base64",
  );
  await page.locator(".cf-head input[type=file]").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: png });
  await expect(page.locator(".cf-head img.sheet-portrait")).toBeVisible();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("cfpublic.characters.v1"))[0].details.portrait);
  expect(saved).toMatch(/^data:image\//);
});

test("Diviner: Portent keeps the rolled d20s until used or a long rest", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await startHero(page, "Wizard");
  const id = await page.evaluate(() => {
    const k = "cfpublic.characters.v1";
    const cs = JSON.parse(localStorage.getItem(k));
    cs[0].level = 3;
    cs[0].subclassId = "divination";
    localStorage.setItem(k, JSON.stringify(cs));
    return cs[0].id;
  });
  await page.reload();
  await go(page, `#/sheet/${id}`);
  const row = page.locator(".cf-portent");
  await expect(row.locator("input")).toHaveCount(2);
  await row.locator("input").first().fill("17");
  await row.locator("input").first().press("Enter");
  await expect(row.locator(".cf-pd.set b")).toHaveText("17");
  await row.getByRole("button", { name: "Use" }).click();
  await expect(row.locator("input")).toHaveCount(1);
  // Hover text on the resource name comes from the feature.
  await page.locator(".cf-res .cf-resname .term-btn", { hasText: "Portent" }).hover();
  await expect(page.locator(".cf-res .cf-resname .tip").last()).toContainText("roll two d20s");
});

test("quick links jump to sections; the portrait shows no Change label; Arcane Recovery says when it comes back", async ({ browser }) => {
  const ph = await (await browser.newContext(PHONE)).newPage();
  const id = await startHero(ph, "Wizard");
  await go(ph, `#/sheet/${id}`);
  await view(ph, "About");
  const jump = ph.getByRole("navigation", { name: "Jump to section" });
  await expect(jump.getByRole("button")).toHaveText(["Class Features", "Racial Traits", "Background", "Notes", "Party", "Personality", "Appearance", "Backstory"]);
  await expect(ph.locator("#sec-f-race h4")).toHaveText("Racial Traits");
  await expect(ph.locator("#sec-f-race")).toContainText("Fey Ancestry");
  await expect(ph.locator("#sec-f-bg")).toContainText("Researcher");
  await jump.getByRole("button", { name: "Backstory" }).click();
  await expect(ph.locator("#sec-back")).toBeInViewport();
  // A portrait that's set shows no label; an empty one still says Add photo.
  await expect(ph.locator(".cf-head .cf-porthint")).toHaveText("Add photo");
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==",
    "base64",
  );
  await ph.locator(".cf-head input[type=file]").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: png });
  await expect(ph.locator(".cf-head img.sheet-portrait")).toBeVisible();
  await expect(ph.locator(".cf-porthint")).toHaveCount(0);
  await expect(ph.locator(".cf-res li", { hasText: "Arcane Recovery" })).toContainText("Once a day, after a short rest");
});

test("phone: a quick link lands just below the pinned hit points", async ({ browser }) => {
  const ph = await (await browser.newContext(PHONE)).newPage();
  const id = await startHero(ph, "Wizard");
  await go(ph, `#/sheet/${id}`);
  await view(ph, "About");
  await ph.getByRole("navigation", { name: "Jump to section" }).getByRole("button", { name: "Racial Traits" }).click();
  await ph.waitForTimeout(900);
  const [pin, head] = await ph.evaluate(() => [document.querySelector(".cf-pin").getBoundingClientRect().bottom, document.querySelector("#sec-f-race h4").getBoundingClientRect().top]);
  expect(head).toBeGreaterThanOrEqual(pin);
  expect(head).toBeLessThan(pin + 80);
});

test("portraits are stored at most 600px on their longest side, small enough for the cloud", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const id = await startHero(page);
  await go(page, `#/sheet/${id}`);
  // A noisy 1200×1600 photo-like JPEG, and a transparent noisy PNG (the worst case).
  const make = (type) =>
    page.evaluate((type) => {
      const c = document.createElement("canvas");
      (c.width = 1200), (c.height = 1600);
      const g = c.getContext("2d"), im = g.createImageData(1200, 1600);
      for (let i = 0; i < im.data.length; i += 4) {
        const y = i / 4 / 1200;
        im.data[i] = (y / 6 + Math.random() * 60) | 0;
        im.data[i + 1] = (120 + Math.random() * 60) | 0;
        im.data[i + 2] = (200 - y / 10 + Math.random() * 40) | 0;
        im.data[i + 3] = type === "image/png" ? (128 + Math.random() * 127) | 0 : 255;
      }
      g.putImageData(im, 0, 0);
      return c.toDataURL(type, 0.95).split(",")[1];
    }, type);
  for (const [type, name, noWebp] of [
    ["image/jpeg", "photo.jpg"],
    ["image/png", "cut-out.png"],
    ["image/png", "cut-out-2.png", true],
  ]) {
    // Safari can't write WebP: canvas hands back PNG instead.
    if (noWebp)
      await page.evaluate(() => {
        const orig = HTMLCanvasElement.prototype.toDataURL;
        HTMLCanvasElement.prototype.toDataURL = function (t, q) {
          return orig.call(this, t === "image/webp" ? "image/png" : t, q);
        };
      });
    const buffer = Buffer.from(await make(type), "base64");
    const stored = () =>
      page.evaluate(() => JSON.parse(localStorage.getItem("cfpublic.characters.v1"))[0].details.portrait ?? "");
    const before = await stored();
    await page.locator(".cf-head input[type=file]").setInputFiles({ name, mimeType: type, buffer });
    await expect.poll(stored).not.toBe(before);
    const info = await page.evaluate(async () => {
      const src = JSON.parse(localStorage.getItem("cfpublic.characters.v1"))[0].details.portrait;
      const im = new Image();
      await new Promise((r) => ((im.onload = r), (im.src = src)));
      return { w: im.naturalWidth, h: im.naturalHeight, len: src.length };
    });
    expect(Math.max(info.w, info.h)).toBeLessThanOrEqual(600);
    expect(info.len).toBeLessThanOrEqual(400000);
    if (type === "image/jpeg") expect(info.h).toBe(600);
  }
});

test("max HP can be changed on the Play sheet, and set back to the calculated value", async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const id = await startHero(page, "Wizard");
  await go(page, `#/sheet/${id}`);
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem("cfpublic.characters.v1"))[0]);
  const heals = page.getByRole("button", { name: "Heal", exact: true }),
    edit = { click: async () => ((await heals.getAttribute("aria-expanded")) === "true" || (await heals.click()), page.getByRole("button", { name: "Change maximum HP" }).click()) },
    now = page.locator(".cf-hp .hp-now");
  const box = page.getByRole("group", { name: "Change maximum HP" });
  // Nonsense is refused.
  await edit.click();
  await box.locator("input").fill("0");
  await box.getByRole("button", { name: "Save" }).click();
  await expect(box.getByRole("alert")).toContainText("1 to 999");
  // Raising it while at full keeps you at full.
  await box.locator("input").fill("15");
  await box.getByRole("button", { name: "Save" }).click();
  await expect(now).toContainText("15 of 15");
  expect((await saved()).overrides.maxHp).toBe(15);
  expect((await saved()).play.hp).toBe(null);
  // Hurt to 10, then lower the maximum to 6: current HP can't sit above it.
  await hurt(page, 5);
  await expect(now).toContainText("10 of 15");
  await edit.click();
  await box.locator("input").fill("6");
  await box.locator("input").press("Enter");
  await expect(now).toContainText("6 of 6");
  // Back to the calculated value: the override goes away.
  await edit.click();
  await box.getByRole("button", { name: /Use calculated \(8\)/ }).click();
  await expect(now).toContainText("of 8");
  expect((await saved()).overrides.maxHp).toBeUndefined();
});

test("level up with rolled HP: type a real die roll, or let the app roll once", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const id = await startHero(page, "Wizard");
  await page.evaluate(() => {
    const k = "cfpublic.characters.v1";
    const cs = JSON.parse(localStorage.getItem(k));
    cs[0].hpMethod = "rolled";
    localStorage.setItem(k, JSON.stringify(cs));
  });
  await page.reload();
  await go(page, `#/sheet/${id}`);
  await page.getByRole("button", { name: /^(Level Up|Ready for level)/ }).first().click();
  const dlg = page.getByRole("dialog");
  const finish = dlg.getByRole("button", { name: /^Level up: Wizard/ });
  const box = dlg.getByLabel("Your d6 roll");
  await expect(finish).toBeDisabled();
  // Out of range doesn't count.
  await box.fill("9");
  await expect(finish).toBeDisabled();
  // A real die: 4 + 2 CON = +6.
  await box.fill("4");
  await expect(dlg).toContainText("+6 max HP.");
  await expect(dlg.getByRole("button", { name: /Roll d6 for me/ })).toHaveCount(0);
  await finish.click();
  const c = await page.evaluate(() => JSON.parse(localStorage.getItem("cfpublic.characters.v1"))[0]);
  expect(c.level).toBe(2);
  expect(c.hpRolls[0]).toBe(4);
  // The app's roll fills the box once; there's no reroll button.
  await dlg.getByRole("button", { name: "Later" }).click();
  await page.getByRole("button", { name: /^(Level Up|Ready for level)/ }).first().click();
  await dlg.getByRole("button", { name: /Roll d6 for me/ }).click();
  await expect(dlg.getByLabel("Your d6 roll")).toHaveValue(/^[1-6]$/);
  await expect(dlg.getByRole("button", { name: /Roll d6|Reroll/ })).toHaveCount(0);
});

test("rests and 0 HP follow the rules: exhaustion, stable then hit, long rest needs 1 HP", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const id = await startHero(page);
  const K = "cfpublic.characters.v1";
  const setPlay = (play) =>
    page.evaluate(
      ([K, play]) => {
        const cs = JSON.parse(localStorage.getItem(K));
        cs[0].play = { ...cs[0].play, ...play };
        localStorage.setItem(K, JSON.stringify(cs));
      },
      [K, play],
    );
  const play = () => page.evaluate((K) => JSON.parse(localStorage.getItem(K))[0].play, K);
  const longRest = async () => {
    await page.getByRole("button", { name: "Take a short or long rest" }).click();
    await page.getByRole("menuitem", { name: /Long rest/i }).click();
    await page.getByRole("dialog").getByRole("button", { name: /Finish long rest/ }).click();
  };
  // A long rest takes off one level of exhaustion.
  await setPlay({ exhaustion: 2 });
  await page.reload();
  await go(page, `#/sheet/${id}`);
  await longRest();
  await expect.poll(async () => (await play()).exhaustion).toBe(1);
  // Stable at 0 HP, then hit: dying again.
  await setPlay({ hp: 0, deathSaves: { success: 3, fail: 0 } });
  await page.reload();
  await go(page, `#/sheet/${id}`);
  await hurt(page, 1);
  await expect.poll(async () => (await play()).deathSaves).toEqual({ success: 0, fail: 1 });
  // At 0 HP a long rest does nothing.
  await longRest();
  const p = await play();
  expect(p.hp).toBe(0);
  expect(p.exhaustion).toBe(1);
});

test("level 20: Rage and Archdruid Wild Shape are unlimited; Sorcerous Restoration on a short rest", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await startHero(page);
  const K = "cfpublic.characters.v1";
  const ids = await page.evaluate((K) => {
    const cs = JSON.parse(localStorage.getItem(K));
    const mk = (cls, sub, extra = {}) => {
      const h = JSON.parse(JSON.stringify(cs[0]));
      Object.assign(h, { id: `t-${cls}`, name: `T ${cls}`, classId: cls, subclassId: sub, level: 20, choices: {}, equipment: {} }, extra);
      h.spells = { cantrips: [], known: [], prepared: [] };
      return h;
    };
    const s = mk("sorcerer", "draconic");
    s.play = { ...s.play, used: { "Sorcery Points": 6 } };
    cs.push(mk("barbarian", "berserker"), mk("druid", "moon"), s);
    localStorage.setItem(K, JSON.stringify(cs));
    return cs.slice(1).map((c) => c.id);
  }, K);
  await page.reload();
  for (const [id, name] of [["t-barbarian", "Rage"], ["t-druid", "Wild Shape"]]) {
    await go(page, `#/sheet/${id}`);
    await expect(page.locator(".cf-res li", { hasText: name })).toContainText("Unlimited");
    await go(page, `#/print/${id}`);
    await expect(page.locator(".pp-res", { hasText: name })).toContainText("Unlimited");
  }
  await go(page, `#/sheet/t-sorcerer`);
  await page.getByRole("button", { name: "Take a short or long rest" }).click();
  await page.getByRole("menuitem", { name: /Short rest/i }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Finish short rest/ }).click();
  await expect
    .poll(() => page.evaluate((K) => JSON.parse(localStorage.getItem(K)).find((c) => c.id === "t-sorcerer").play.used["Sorcery Points"], K))
    .toBe(2);
  expect(ids).toHaveLength(3);
});

test("Arcane Ward: create once, absorbs damage first, recharges, Projected Ward, gone after a long rest", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await startHero(page, "Wizard");
  const K = "cfpublic.characters.v1";
  await page.evaluate((K) => {
    const cs = JSON.parse(localStorage.getItem(K));
    Object.assign(cs[0], { id: "t-abj", subclassId: "abjuration", level: 6 });
    localStorage.setItem(K, JSON.stringify(cs));
  }, K);
  await page.reload();
  await go(page, "#/sheet/t-abj");
  const play = () => page.evaluate((K) => JSON.parse(localStorage.getItem(K))[0].play ?? {}, K);
  const ward = page.getByRole("group", { name: "Arcane Ward" });
  await expect(ward).toContainText("Not created yet");
  const max = Number((await ward.innerText()).match(/Max (\d+)/)[1]);
  await ward.getByRole("button", { name: "Create ward" }).click();
  await expect.poll(async () => (await play()).ward).toBe(max);
  const dmg = async (n) => {
    await hurt(page, n);
  };
  // The ward takes the whole hit; HP stays full.
  await dmg(5);
  await expect.poll(async () => (await play()).ward).toBe(max - 5);
  const full = (await play()).hp;
  await expect(page.locator(".cf-hp .hp-now")).toContainText(`${full}`);
  // More than the ward has: the rest goes to HP, and the ward stays up at 0.
  await dmg(max - 5 + 3);
  await expect.poll(async () => (await play()).ward).toBe(0);
  expect((await play()).hp).toBe(full - 3);
  await expect(ward).toContainText("still up");
  // A 2nd-level abjuration spell restores 4.
  await ward.getByRole("button", { name: /2nd-level abjuration spell/ }).click();
  await expect.poll(async () => (await play()).ward).toBe(4);
  // Projected Ward: damage to an ally comes off the ward, never your HP.
  const hpBefore = (await play()).hp;
  await ward.getByLabel(/Projected Ward/).fill("10");
  await ward.getByRole("button", { name: "Ward takes hit" }).click();
  await expect.poll(async () => (await play()).ward).toBe(0);
  await expect(ward).toContainText("6 left over goes to your ally");
  expect((await play()).hp).toBe(hpBefore);
  // A long rest clears it, ready to create again.
  await page.getByRole("button", { name: "Take a short or long rest" }).click();
  await page.getByRole("menuitem", { name: /Long rest/i }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Finish long rest/ }).click();
  await expect(ward).toContainText("Not created yet");
  await go(page, "#/print/t-abj");
  await expect(page.locator(".pp-res", { hasText: "Arcane Ward HP" })).toContainText(`/ ${max}`);
});

test("Drow Magic and Infernal Legacy: once-per-long-rest spells with no slot", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await startHero(page, "Wizard");
  const K = "cfpublic.characters.v1";
  await page.evaluate((K) => {
    const cs = JSON.parse(localStorage.getItem(K));
    const mk = (id, extra) => {
      const h = JSON.parse(JSON.stringify(cs[0]));
      Object.assign(h, { id, name: id, choices: {}, equipment: {} }, extra);
      h.spells = { cantrips: [], known: [], prepared: [] };
      return h;
    };
    cs.push(
      mk("t-drow", { raceId: "elf", subraceId: "drow", classId: "fighter", subclassId: "champion", level: 5 }),
      mk("t-tief", { raceId: "tiefling", subraceId: null, classId: "fighter", subclassId: "champion", level: 3 }),
    );
    localStorage.setItem(K, JSON.stringify(cs));
  }, K);
  await page.reload();
  const used = (id) =>
    page.evaluate(([K, id]) => JSON.parse(localStorage.getItem(K)).find((c) => c.id === id).play ?? {}, [K, id]);
  // Drow fighter 5: both spells, tracked in Resources, cast from the action cards.
  await go(page, "#/sheet/t-drow");
  await expect(page.locator(".cf-res li", { hasText: "Faerie Fire (Drow Magic)" })).toHaveCount(1);
  await expect(page.locator(".cf-res li", { hasText: "Darkness (Drow Magic)" })).toHaveCount(1);
  const ff = page.locator("#sec-combat .cf-card", { hasText: "Faerie Fire" });
  await expect(ff).toContainText("DEX DC");
  await ff.getByRole("button", { name: /Cast Faerie Fire/ }).click();
  await expect.poll(async () => (await used("t-drow")).used?.["Faerie Fire (Drow Magic)"]).toBe(1);
  expect((await used("t-drow")).concentration).toBe("Faerie Fire");
  await expect(ff).toContainText("Used");
  // Tiefling fighter 3: Hellish Rebuke as a 2nd-level spell (3d10), no Darkness yet.
  await go(page, "#/sheet/t-tief");
  const hr = page.locator("#sec-combat .act-reaction .cf-card", { hasText: "Hellish Rebuke" });
  await expect(hr).toContainText("3d10");
  await expect(page.locator(".cf-res li", { hasText: "Darkness (Infernal Legacy)" })).toHaveCount(0);
  await go(page, "#/print/t-tief");
  await expect(page.locator(".pp-res", { hasText: "Hellish Rebuke (Infernal Legacy)" })).toHaveCount(1);
});

test("printed sheet: Portent has a write-in box per die (2 at wizard 3, 3 at 14), not tick boxes", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await startHero(page, "Wizard");
  const K = "cfpublic.characters.v1";
  for (const [level, n] of [
    [3, 2],
    [14, 3],
  ]) {
    await page.evaluate(
      ([K, level]) => {
        const cs = JSON.parse(localStorage.getItem(K));
        Object.assign(cs[0], { id: "t-div", subclassId: "divination", level });
        localStorage.setItem(K, JSON.stringify(cs));
      },
      [K, level],
    );
    await page.reload();
    await go(page, "#/print/t-div");
    const row = page.locator(".pp-res", { hasText: "Portent dice" });
    await expect(row).toHaveCount(1);
    await expect(row.locator(".pp-writein")).toHaveCount(n);
    await expect(row.locator(".pp-box, .pp-circle")).toHaveCount(0);
    await expect(row).toContainText("long rest");
    await expect(row).toContainText("Write each d20 after a long rest; cross it out when you use it");
    // Big enough to hand-write a two-digit number.
    const box = await row.locator(".pp-writein").first().boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(24);
    expect(box.height).toBeGreaterThanOrEqual(18);
  }
});
