import { test, expect } from "@playwright/test";
import { CHARS, DRAFT, HOMEBREW, PHONE, trackErrors, storage, go, seed, contrastFailures, keepHero } from "./helpers.mjs";

// The builder: seven questions, each with a sensible answer already picked.
const CLASSES = ["Barbarian", "Bard", "Cleric", "Druid", "Fighter", "Monk", "Paladin", "Ranger", "Rogue", "Sorcerer", "Warlock", "Wizard"];
const next = (page) => page.getByRole("button", { name: /^Looks Good/ }).click();
const title = (page, re) => expect(page.getByRole("heading", { level: 1 })).toHaveText(re);
// The hero in the builder: still a draft, or kept.
const hero = async (page) => (await storage(page, DRAFT))?.hero ?? (await storage(page, CHARS))[0];

// The input is hidden behind its row, and a row can lie under the button bar: focus scrolls it clear first.
async function pick(page, name) {
  const one = page.getByRole("radio", { name, exact: true });
  await one.focus();
  await one.click({ force: true });
}
async function newHero(page, cls) {
  await page.goto("./");
  await page.getByRole("button", { name: "Build My Own Hero" }).click();
  await title(page, "What kind of hero do you want?");
  if (cls) await pick(page, cls);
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

const OLD = ["concept", "class", "race", "background", "abilities", "skills", "spells", "feats", "equipment", "details", "review"];
const RULES = { hp: "choice", abilityMethods: ["standard", "pointbuy", "roll", "manual"], pointBuyBudget: 27, startingEquipment: "choice", startingLevel: 1, levelling: "xp", feats: true, variantHuman: true, multiclass: true, notes: "" };
const rules = (page, r) => seed(page, { "cfpublic.rules.v1": JSON.stringify({ ...RULES, ...r }) });
const answer = (page, q) => page.locator(".cf-answers li", { hasText: q });
const stat = (page, name) => page.getByRole("textbox", { name, exact: true });
const scores = (page) => page.locator(".cf-st input").evaluateAll((a) => a.map((x) => Number(x.value)));

test.describe("a hero that already exists", () => {
  // One as the app made it, one with nothing chosen, one half done at a high level.
  const patches = [{}, { classId: null, raceId: null, subraceId: null, backgroundId: null, choices: {}, equipment: {}, spells: { cantrips: [], known: [], prepared: [] } }, { classId: "warlock", subclassId: null, level: 9, choices: {}, multiclass: [{ classId: "fighter", subclassId: null, level: 3, hpRolls: [] }], base: { str: null, dex: 18, con: 3, int: null, wis: 10, cha: 10 } }];
  for (const [i, patch] of patches.entries())
    for (const mode of ["guided", "quick"])
      test(`stays byte for byte the same when its pages are opened (${["complete", "empty", "half done"][i]}, ${mode})`, async ({ page }) => {
        const errors = trackErrors(page);
        await page.goto("./");
        await page.locator(".cf-starter", { hasText: "The Wizard" }).click();
        await page.waitForURL(/#\/build\//);
        await keepHero(page);
        const id = (await hero(page)).id;
        await page.evaluate(([k, p, mode]) => {
          localStorage.setItem("cfpublic.mode", mode);
          const a = JSON.parse(localStorage.getItem(k));
          Object.assign(a[0], p);
          localStorage.setItem(k, JSON.stringify(a));
        }, [CHARS, patch, mode]);
        const saved = () => page.evaluate((k) => localStorage.getItem(k), CHARS),
          before = await saved();
        await page.reload();
        for (const q of OLD) {
          await go(page, `#/build/${id}/${q}`);
          await expect(page.locator(".cf-build h1")).toBeVisible();
        }
        expect(await saved()).toBe(before);
        // Not even when paging through with the buttons.
        if (mode === "guided") {
          await go(page, `#/build/${id}/class`);
          for (let n = 0; n < 6; n++) {
            await expect(page.locator(".cf-qtop")).toContainText(`Question ${n + 1} of 7`);
            await page.getByRole("button", { name: "Looks Good", exact: true }).click();
            await go(page, `#/build/${id}/${["race", "background", "abilities", "skills", "equipment", "details"][n]}`);
          }
          expect(await saved()).toBe(before);
        }
        expect(errors).toEqual([]);
      });
});

test("questions not reached yet say so, and the answers lead back", async ({ page }) => {
  await page.setViewportSize(PHONE.viewport);
  await newHero(page, "Rogue");
  await next(page);
  await title(page, "What people are you from?");
  await page.getByRole("button", { name: /^Question 2 of 7/ }).click();
  await expect(answer(page, "Class")).toContainText("Rogue");
  await expect(answer(page, "Race")).toContainText("Human");
  for (const q of ["Background", "Stats", "Training", "Gear", "Name"]) {
    await expect(answer(page, q)).toContainText("Not yet");
  }
  await answer(page, "Class").getByRole("link").click();
  await title(page, "What kind of hero do you want?");
  // Nothing was made up for the pages ahead, until one is opened: then those before it are answered too.
  expect((await hero(page)).backgroundId).toBeNull();
  await page.getByRole("button", { name: /^Question 1 of 7/ }).click();
  await answer(page, "Stats").getByRole("link").click();
  await title(page, "What is your Rogue good at?");
  expect((await hero(page)).backgroundId).not.toBeNull();
});

test("a new hero can't skip to the finished page, and carries on after closing the app", async ({ page }) => {
  await newHero(page);
  await next(page);
  await title(page, "What people are you from?");
  const id = (await hero(page)).id;
  await go(page, `#/build/${id}/review`);
  await expect(page).toHaveURL(/\/background$/);
  await page.getByRole("button", { name: "Save and Close" }).click();
  await page.reload();
  await page.locator(".char-card").first().getByRole("button", { name: /Finish|Continue|Edit/ }).first().click();
  await expect(page).toHaveURL(new RegExp(`#/build/${id}/`));
  await expect(page.locator(".cf-qtop")).toBeVisible();
});

test("a new class asks first when it would clear the Player's own picks, then suggests again", async ({ page }) => {
  await newHero(page, "Wizard");
  for (let i = 0; i < 4; i++) await next(page);
  await title(page, "What magic does your Wizard know?");
  await page.locator('.cf-op input[aria-label="Fire Bolt"]').uncheck({ force: true });
  await page.locator('.cf-op input[aria-label="Acid Splash"]').check({ force: true });
  const id = (await hero(page)).id;
  await go(page, `#/build/${id}/class`);
  await pick(page, "Cleric");
  const dlg = page.getByRole("dialog", { name: "Change to Cleric?" });
  await expect(dlg).toContainText("These choices will be cleared, and you’ll get new suggestions:");
  await dlg.getByRole("button", { name: "Keep What I Have" }).click();
  expect((await hero(page)).spells.cantrips).toContain("acid-splash");
  await pick(page, "Cleric");
  await dlg.getByRole("button", { name: "Change It" }).click();
  const c = await hero(page);
  expect(c).toMatchObject({ classId: "cleric", raceId: "human" });
  expect(c.subclassId).not.toBeNull();
  expect(c.spells.cantrips).toHaveLength(3);
  expect(Math.max(...Object.values(c.base))).toBe(c.base.wis);
  await go(page, `#/build/${id}/skills`);
  await expect(page.locator(".cf-left")).toHaveCount(0);
});

test("changing the class before picking anything yourself doesn't ask", async ({ page }) => {
  await newHero(page, "Wizard");
  for (let i = 0; i < 5; i++) await next(page);
  await go(page, `#/build/${(await hero(page)).id}/class`);
  await pick(page, "Barbarian");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect((await hero(page)).classId).toBe("barbarian");
  await finish(page);
});

test("an existing hero gets suggestions right after a change of race, and only for what that brings", async ({ page }) => {
  await page.goto("./");
  await page.locator(".cf-starter", { hasText: "The Wizard" }).click();
  await page.waitForURL(/#\/build\//);
  await keepHero(page);
  const old = await hero(page);
  await go(page, `#/build/${old.id}/race`);
  await pick(page, "Half-Elf");
  const dlg = page.getByRole("dialog");
  if (await dlg.count()) await dlg.getByRole("button", { name: "Change It" }).click();
  await expect(page.locator(".cf-left")).toHaveCount(0);
  const c = await hero(page);
  expect(c.raceId).toBe("half-elf");
  expect(c.choices["half-elf-skills"]).toHaveLength(2);
  for (const k of ["classId", "subclassId", "backgroundId", "base", "spells", "equipment"]) expect(c[k], k).toEqual(old[k]);
});

test("levels above 1 fill in the subclass, improvements and picks, then finish", async ({ page }) => {
  const errors = trackErrors(page);
  await newHero(page, "Rogue");
  await page.getByRole("button", { name: "Start Higher" }).click();
  await page.getByRole("combobox", { name: "Level", exact: true }).selectOption("11");
  await finish(page);
  const c = await hero(page);
  expect(c.level).toBe(11);
  expect(c.subclassId).not.toBeNull();
  expect(Object.keys(c.asi)).toHaveLength(3);
  expect(errors).toEqual([]);
});

test("multiclass: a second class's magic is on the Training page", async ({ page }) => {
  await newHero(page, "Wizard");
  await page.getByRole("button", { name: "Start Higher" }).click();
  await page.getByRole("combobox", { name: "Level", exact: true }).selectOption("3");
  const mc = page.locator(".multiclass");
  await mc.locator("select").last().selectOption("cleric");
  await mc.getByRole("button", { name: "Add 1 Level of Cleric" }).click();
  await finish(page);
  const c = await hero(page);
  expect(c.multiclass).toMatchObject([{ classId: "cleric", level: 1 }]);
  expect(c.multiclass[0].subclassId).not.toBeNull();
  expect(c.mcSpells.cleric.cantrips).toHaveLength(3);
  // What both classes ask for.
  expect(Math.min(c.base.int, c.base.wis)).toBeGreaterThanOrEqual(13);
  await go(page, `#/build/${c.id}/spells`);
  await expect(page.getByRole("button", { name: /^Cleric: Cantrips/ })).toBeVisible();
});

test("rolled hit points: each level can be rolled or typed", async ({ page }) => {
  await newHero(page, "Fighter");
  await page.getByRole("button", { name: "Start Higher" }).click();
  await page.getByRole("combobox", { name: "Level", exact: true }).selectOption("3");
  await page.getByRole("radio", { name: "Roll a d10" }).check();
  await page.getByLabel("Level 2 (d10)", { exact: true }).fill("7");
  await page.getByRole("button", { name: "Roll: Level 3 (d10)" }).click();
  const c = await hero(page);
  expect(c.hpMethod).toBe("rolled");
  expect(c.hpRolls[0]).toBe(7);
  expect(c.hpRolls[1]).toBeGreaterThan(0);
});

test("homebrew classes, races and backgrounds can be picked and finished", async ({ page }) => {
  const errors = trackErrors(page);
  await seed(page, {
    [HOMEBREW]: JSON.stringify({
      races: [{ id: "hb-moth", name: "Mothfolk", summary: "Winged night folk.", size: "Medium", speed: 30, darkvision: 0, bonuses: { dex: 2 }, chooseAbilities: 1, traits: [{ name: "Dust", summary: "Silver dust." }], languages: ["common"], extraLanguages: 1, skills: [], chooseSkills: 1, armor: [], weapons: [] }],
      backgrounds: [{ id: "hb-diver", name: "Pearl Diver", summary: "You dove for pearls.", skills: ["athletics", "nature"], tools: [], languages: 1, equipment: "Net\nKnife", gold: 10, feature: { name: "Deep Breath", summary: "You know the reefs." } }],
    }),
  });
  await newHero(page, "Ranger");
  await next(page);
  await expect(page.locator(".cf-op", { hasText: "Mothfolk" }).locator(".cf-tag")).toHaveText("Homebrew");
  await pick(page, "Mothfolk");
  await next(page);
  await pick(page, "Pearl Diver");
  await go(page, `#/build/${(await hero(page)).id}/class`);
  await finish(page);
  expect(await hero(page)).toMatchObject({ raceId: "hb-moth", backgroundId: "hb-diver" });
  expect(errors).toEqual([]);
});

test.describe("table rules", () => {
  for (const [name, r, check] of [
    ["roll only", { abilityMethods: ["roll"] }, (c) => (expect(c.abilityMethod).toBe("roll"), expect(c.rolls).toHaveLength(6))],
    ["point budget 15", { abilityMethods: ["pointbuy"], pointBuyBudget: 15 }, (c) => (expect(c.abilityMethod).toBe("pointbuy"), expect(Math.max(...Object.values(c.base))).toBeLessThanOrEqual(15))],
    ["the usual numbers only", { abilityMethods: ["standard"] }, (c) => expect(Object.values(c.base).sort((a, b) => a - b)).toEqual([8, 10, 12, 13, 14, 15])],
    ["typed numbers only", { abilityMethods: ["manual"] }, (c) => expect(c.abilityMethod).toBe("manual")],
    ["gold only", { startingEquipment: "gold" }, (c) => (expect(c.equipmentMode).toBe("gold"), expect(Object.keys(c.purchases).length).toBeGreaterThan(0))],
    ["no feats, level 5", { feats: false, startingLevel: 5 }, (c) => (expect(c.level).toBe(5), expect(c.feats).toEqual({}))],
    ["milestones", { levelling: "milestone" }, (c) => expect(c.levelling).toBe("milestone")],
  ])
    for (const cls of ["Fighter", "Wizard"])
      test(`${name}: a ${cls} is finished by only pressing Next`, async ({ page }) => {
        const errors = trackErrors(page);
        await rules(page, r);
        await newHero(page, cls);
        await finish(page);
        check(await hero(page));
        expect(errors).toEqual([]);
      });

  test("usual numbers only: raising one trades it with the next, never makes a new number", async ({ page }) => {
    await rules(page, { abilityMethods: ["standard"] });
    await newHero(page, "Fighter");
    for (let i = 0; i < 3; i++) await next(page);
    await title(page, "What is your Fighter good at?");
    await page.getByRole("button", { name: "Raise Charisma" }).click();
    expect(Object.values((await hero(page)).base).sort((a, b) => a - b)).toEqual([8, 10, 12, 13, 14, 15]);
    await stat(page, "Strength").fill("25");
    await stat(page, "Strength").press("Enter");
    await expect(page.locator(".cf-say .cf-warn")).toContainText("Your numbers are 15, 14, 13, 12, 10, 8.");
    await expect(page.getByRole("button", { name: "Roll for These Instead" })).toHaveCount(0);
  });
});

test("stats: the number shown has the race's bonus; knobs and typing spend 27 points", async ({ page }) => {
  await newHero(page, "Fighter");
  for (let i = 0; i < 3; i++) await next(page);
  await title(page, "What is your Fighter good at?");
  // Human: +1 to all.
  expect((await scores(page)).sort((a, b) => b - a)).toEqual([16, 15, 14, 13, 11, 9]);
  await expect(page.getByText("0 points left.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Raise Strength" })).toBeDisabled();
  await page.getByRole("button", { name: "Lower Strength" }).click();
  await expect(stat(page, "Strength")).toHaveValue("15");
  await expect(page.getByText("2 points left.")).toBeVisible();
  // Typing too much stops at what the points allow, and says so.
  await stat(page, "Charisma").fill("18");
  await stat(page, "Charisma").press("Enter");
  await expect(page.locator(".cf-say .cf-warn")).toContainText("Charisma can be");
  expect((await hero(page)).abilityMethod).toBe("pointbuy");
  await page.getByRole("button", { name: "Start Over" }).click();
  expect((await scores(page)).sort((a, b) => b - a)).toEqual([16, 15, 14, 13, 11, 9]);
  expect((await hero(page)).abilityMethod).toBe("standard");
  await page.getByRole("button", { name: "Roll for These Instead" }).click();
  await expect(page.getByRole("list", { name: "Your rolls" }).getByRole("listitem")).toHaveCount(6);
});

test("gear: one choice per pair, or gold to spend", async ({ page }) => {
  await newHero(page, "Fighter");
  for (let i = 0; i < 5; i++) await next(page);
  await title(page, "What will your Fighter carry?");
  await pick(page, "Leather Armor and a Longbow");
  await expect(page.locator(".cf-left")).toHaveCount(0);
  await page.getByRole("button", { name: "Shop with Gold Instead" }).click();
  const dlg = page.getByRole("dialog");
  if (await dlg.count()) await dlg.getByRole("button", { name: "Change It" }).click();
  await expect(page.getByLabel(/^Starting Gold/)).not.toHaveValue("");
  await expect(page.locator(".budget")).not.toHaveClass(/over/);
  expect((await hero(page)).equipmentMode).toBe("gold");
});

test("name: a suggestion that fits, a painting, a photo, and Finish needs a name", async ({ page }) => {
  await newHero(page);
  for (let i = 0; i < 6; i++) await next(page);
  await title(page, "What is your Fighter called?");
  await page.getByRole("button", { name: "Finish" }).click();
  await expect(page.getByRole("alert")).toHaveText("Give your hero a name first.");
  const seen = [];
  for (let i = 0; i < 4; i++) {
    await page.getByRole("button", { name: "Suggest a Name" }).click();
    seen.push(await page.getByRole("textbox", { name: "Name", exact: true }).inputValue());
    expect(seen.at(-1)).toMatch(/\S/);
    if (i) expect(seen.at(-1)).not.toBe(seen.at(-2));
  }
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByRole("button", { name: "Choose a Painting" }).click();
  await expect(page.getByRole("group", { name: "Paintings" }).getByRole("button")).toHaveCount(12);
  await page.getByRole("button", { name: "Painting of a Rogue" }).click();
  await expect.poll(async () => (await hero(page)).details.portrait).toMatch(/^data:image\//);
  const painted = (await hero(page)).details.portrait;
  await page.locator('input[type="file"]').setInputFiles("icon-192.png");
  await expect.poll(async () => (await hero(page)).details.portrait).not.toBe(painted);
  await page.getByRole("button", { name: "Remove Picture" }).click();
  expect((await hero(page)).details.portrait).toBe("");
});

test("Quick mode suggests nothing, and nothing later either", async ({ page }) => {
  await page.goto("./");
  await page.evaluate(() => localStorage.setItem("cfpublic.mode", "quick"));
  await page.reload();
  await page.getByRole("button", { name: "Build My Own Hero" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Build Your Hero");
  await pick(page, "Bard");
  const c = await hero(page);
  expect(c).toMatchObject({ classId: "bard", raceId: null, backgroundId: null });
  expect(Object.values(c.base).every((v) => v === null)).toBe(true);
  await page.evaluate(() => localStorage.setItem("cfpublic.mode", "guided"));
  await page.reload();
  for (const q of ["race", "background", "abilities", "skills"]) await go(page, `#/build/${c.id}/${q}`);
  expect(await hero(page)).toEqual(c);
});

test("old links open the right part of a page", async ({ page }) => {
  await page.goto("./");
  await page.locator(".cf-starter", { hasText: "The Wizard" }).click();
  await page.waitForURL(/#\/build\//);
  await keepHero(page);
  const id = (await hero(page)).id;
  await page.evaluate((k) => {
    const a = JSON.parse(localStorage.getItem(k));
    a[0].level = 4;
    localStorage.setItem(k, JSON.stringify(a));
  }, CHARS);
  await page.reload();
  for (const [old, q] of [["concept", 1], ["class", 1], ["race", 2], ["background", 3], ["abilities", 4], ["skills", 5], ["spells", 5], ["feats", 5], ["equipment", 6], ["details", 7]]) {
    await go(page, `#/build/${id}/${old}`);
    await expect(page.locator(".cf-qtop"), old).toContainText(`Question ${q} of 7`);
  }
  await go(page, `#/build/${id}/feats`);
  await expect(page.getByRole("region", { name: "Better stats or a feat" })).toBeInViewport();
});

for (const colorScheme of ["light", "dark"])
  for (const [device, opts] of [["desktop", { viewport: { width: 1280, height: 900 } }], ["phone", PHONE]])
    test(`every page is readable and fits: ${colorScheme}, ${device}`, async ({ browser }) => {
      const page = await (await browser.newContext({ ...opts, colorScheme })).newPage();
      const check = async (what) => {
        await page.waitForTimeout(250);
        expect(await contrastFailures(page), what).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), what).toBeLessThanOrEqual(0);
      };
      await newHero(page, "Cleric");
      await page.getByRole("button", { name: "Start Higher" }).click();
      await page.getByRole("combobox", { name: "Level", exact: true }).selectOption("5");
      for (let i = 0; i < 6; i++) {
        await check(`question ${i + 1}`);
        await next(page);
      }
      await page.getByRole("button", { name: "Choose a Painting" }).click();
      await check("name");
      await page.getByRole("textbox", { name: "Name", exact: true }).fill("Test");
      await page.getByRole("button", { name: "Finish" }).click();
      await check("finished");
      // With something missing.
      await go(page, `#/build/${(await hero(page)).id}/skills`);
      await page.locator(".cf-op.on label").first().click();
      await check("something left to pick");
    });

test("the row with the focus isn't under the button bar", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await newHero(page);
  await page.getByRole("radio", { name: "Fighter", exact: true }).focus();
  for (let i = 0; i < 11; i++) {
    await page.keyboard.press("ArrowDown");
    const [row, bar] = await page.evaluate(() => [document.activeElement.closest(".cf-op").getBoundingClientRect().bottom, document.querySelector(".cf-qnav").getBoundingClientRect().top]);
    expect(row).toBeLessThanOrEqual(bar + 1);
  }
});

test.describe("Type My Own Rolls", () => {
  const MINE = [11, 17, 9, 14, 14, 6];
  const type = async (page, rolls) => {
    await page.getByRole("button", { name: "Type My Own Rolls" }).click();
    for (const [i, v] of rolls.entries()) await page.getByLabel(`Roll ${i + 1}`, { exact: true }).fill(String(v));
    await page.getByRole("button", { name: "Place My Rolls" }).click();
  };
  const toStats = async (page, cls) => {
    await newHero(page, cls);
    for (let i = 0; i < 3; i++) await next(page);
  };
  const base = async (page) => Object.values((await hero(page)).base).sort((a, b) => b - a);

  test("places the totals best first, adds the race's bonus after, and shows no dice", async ({ page }) => {
    const errors = trackErrors(page);
    await toStats(page, "Fighter");
    await type(page, MINE);
    const c = await hero(page);
    expect(c.abilityMethod).toBe("roll");
    expect(c.base.str).toBe(17);
    expect(await base(page)).toEqual([17, 14, 14, 11, 9, 6]);
    await expect(stat(page, "Strength")).toHaveValue("18"); // human: +1
    await expect(page.getByText("You rolled 17, 14, 14, 11, 9, 6.")).toBeVisible();
    await expect(page.locator(".roll-log")).toHaveCount(0);
    await expect(page.locator(".cf-left")).toHaveCount(0);
    // They swap like rolled numbers, Start Over puts them back, and a reload keeps them.
    await page.getByRole("button", { name: "Lower Strength" }).click();
    expect((await hero(page)).base.str).toBe(14);
    expect(await base(page)).toEqual([17, 14, 14, 11, 9, 6]);
    await page.getByRole("button", { name: "Start Over" }).click();
    expect((await hero(page)).base).toEqual(c.base);
    await page.reload();
    await expect(page.getByText("You rolled 17, 14, 14, 11, 9, 6.")).toBeVisible();
    expect((await hero(page)).base).toEqual(c.base);
    // Opening it again shows what was typed.
    await page.getByRole("button", { name: "Type My Own Rolls" }).click();
    await expect(page.getByLabel("Roll 2", { exact: true })).toHaveValue("17");
    await page.locator("#main").getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", { name: "Use the Usual Numbers" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Change It" }).click();
    expect(await base(page)).toEqual([15, 14, 13, 12, 10, 8]);
    expect(errors).toEqual([]);
  });

  test("Next places rolls that were typed but not placed, and an empty form doesn't hold it up", async ({ page }) => {
    await toStats(page, "Fighter");
    await page.getByRole("button", { name: "Type My Own Rolls" }).click();
    await page.getByLabel("Roll 1", { exact: true }).fill("17");
    await next(page);
    await expect(page.getByRole("alert")).toHaveText("Type six whole numbers from 3 to 18.");
    for (const [i, v] of MINE.entries()) await page.getByLabel(`Roll ${i + 1}`, { exact: true }).fill(String(v));
    await next(page);
    await expect(page.getByText("You rolled 17, 14, 14, 11, 9, 6.")).toBeVisible();
    await expect(page.locator(".cf-qtop")).toContainText("Question 4 of 7");
    expect((await hero(page)).base.str).toBe(17);
    await next(page);
    await expect(page.locator(".cf-qtop")).toContainText("Question 5 of 7");
    await page.getByRole("button", { name: "Back" }).click();
    await page.getByRole("button", { name: "Roll Again" }).waitFor();
    await page.getByRole("button", { name: "Use the Usual Numbers" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Change It" }).click();
    await page.getByRole("button", { name: "Type My Own Rolls" }).click();
    await next(page);
    await expect(page.locator(".cf-qtop")).toContainText("Question 5 of 7");
  });

  test("only takes six totals from 3 to 18", async ({ page }) => {
    await toStats(page, "Fighter");
    await expect.poll(async () => (await hero(page)).base.str).toBe(15); // our suggestion is saved
    const before = (await hero(page)).base;
    for (const bad of [[11, 19, 9, 14, 14, 6], [11, 17, 2, 14, 14, 6], [11, 17, 9, 14, 14, ""]]) {
      await type(page, bad);
      await expect(page.getByRole("alert")).toHaveText("Type six whole numbers from 3 to 18.");
      await page.locator("#main").getByRole("button", { name: "Cancel" }).click();
    }
    expect((await hero(page)).base).toEqual(before);
  });

  test("asks before it replaces stats the Player moved, and keeps what was typed", async ({ page }) => {
    await toStats(page, "Fighter");
    await page.getByRole("button", { name: "Lower Strength" }).click();
    await type(page, MINE);
    const dlg = page.getByRole("dialog", { name: "Use Your Own Rolls?" });
    await dlg.getByRole("button", { name: "Keep What I Have" }).click();
    expect((await hero(page)).base.str).toBe(14);
    await expect(page.getByLabel("Roll 2", { exact: true })).toHaveValue("17");
    await page.getByRole("button", { name: "Place My Rolls" }).click();
    await dlg.getByRole("button", { name: "Change It" }).click();
    expect((await hero(page)).base.str).toBe(17);
  });

  for (const mode of ["guided", "quick"])
    test(`a table that only allows rolling accepts them (${mode})`, async ({ page }) => {
      await seed(page, { "cfpublic.rules.v1": JSON.stringify({ ...RULES, abilityMethods: ["roll"] }), "cfpublic.mode": mode });
      if (mode === "guided") {
        await toStats(page, "Fighter");
        await expect(page.locator(".roll-log li")).toHaveCount(6);
        await type(page, MINE);
        await next(page);
        await next(page);
        await next(page);
        await page.getByRole("textbox", { name: "Name", exact: true }).fill("Dice");
        await page.getByRole("button", { name: "Finish" }).click();
        await title(page, "Dice is ready to play");
      } else {
        await page.getByRole("button", { name: "Build My Own Hero" }).click();
        await pick(page, "Fighter");
        await type(page, MINE);
        await expect(page.locator("#step-abilities .cf-left")).toHaveCount(0);
      }
      expect((await hero(page)).base.str).toBe(17);
    });

  test("a new class places them again, unless the Player moved them", async ({ page }) => {
    await toStats(page, "Fighter");
    await type(page, MINE);
    const id = (await hero(page)).id;
    await go(page, `#/build/${id}/class`);
    await pick(page, "Wizard");
    await expect.poll(async () => (await hero(page)).base.int).toBe(17);
    expect(await base(page)).toEqual([17, 14, 14, 11, 9, 6]);
    await go(page, `#/build/${id}/abilities`);
    await page.getByRole("button", { name: "Lower Intelligence" }).click();
    const moved = (await hero(page)).base;
    await go(page, `#/build/${id}/class`);
    await pick(page, "Cleric");
    const dlg = page.getByRole("dialog");
    if (await dlg.count()) await dlg.getByRole("button", { name: "Change It" }).click();
    await expect.poll(async () => (await hero(page)).classId).toBe("cleric");
    expect((await hero(page)).base).toEqual(moved);
  });

  for (const colorScheme of ["light", "dark"])
    for (const [device, opts] of [["desktop", { viewport: { width: 1280, height: 900 } }], ["phone", PHONE]])
      test(`is readable and fits: ${colorScheme}, ${device}`, async ({ browser }) => {
        const page = await (await browser.newContext({ ...opts, colorScheme })).newPage();
        await toStats(page, "Fighter");
        await type(page, [11, 19, 9, 14, 14, 6]);
        await page.waitForTimeout(250);
        expect(await contrastFailures(page)).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      });
});
