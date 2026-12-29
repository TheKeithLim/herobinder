// The Actions lists: everything that takes an action, a bonus action or a reaction,
// or that you choose to use on a hit.
import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import { CHARS, storage, openFolds, keepHero } from "./helpers.mjs";

const USES = JSON.parse(readFileSync(new URL("./fixtures/ability-uses.json", import.meta.url), "utf8"));

/** Open the app with its data and the function behind the lists within reach. */
async function openApp(page) {
  await page.route("**/app.js", async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, body: (await r.text()) + "\nwindow.__cf = { classes: _s, races: Zo, feats: ec, sheet: hl, acts: cfActFeats, wording: Ly };" });
  });
  await page.goto("./");
  await openFolds(page);
  await page.locator(".cf-starter", { hasText: "The Fighter" }).first().click();
  await page.waitForURL(/#\/build\//);
  await keepHero(page);
}

/** The lists of the saved hero with these changes: names by list, notes by name. */
const lists = (page, patch) =>
  page.evaluate(([k, p]) => {
    const h = { ...JSON.parse(localStorage.getItem(k))[0], subclassId: null, choices: {}, feats: {}, multiclass: [], ...p },
      m = window.__cf.sheet(h),
      out = { hit: [], action: [], bonus: [], reaction: [], notes: {}, attacks: m.attacks.map((a) => a.name) };
    for (const f of window.__cf.acts(m)) {
      out[f.bucket].push(f.name);
      out.notes[`${f.bucket}: ${f.name}`] = f.lines ? f.lines.join("\n") : f.meta;
    }
    return out;
  }, [CHARS, patch]);

const names = ({ hit, action, bonus, reaction }) => ({ hit, action, bonus, reaction });

/** Every class feature, race trait, feat and chosen option, as in the fixture. */
const entries = (page) =>
  page.evaluate(() => {
    const cf = window.__cf, out = {}, bad = [];
    const add = (scope, f) => {
      const use = typeof f.use === "string" ? { [f.use]: true } : (f.use ?? {}),
        kinds = Object.keys(use).filter((k) => !["name", "short"].includes(k));
      out[`${scope} | ${f.id ?? f.name}`] = kinds;
      // (An option without a mark is never listed: spells, and choices that cost nothing.)
      if (!kinds.length && !scope.includes("/") && (cf.wording(f.summary) || /^Channel Divinity:/.test(f.name))) bad.push(f.name);
      if (!scope.includes("/maneuvers") && kinds.includes("hit") && !/^Use (after|when) /.test(use.hit)) bad.push(`${f.name}: note`);
      for (const c of f.choices ?? [])
        if (c.source.kind === "list" && c.effect === "record")
          for (const o of c.source.options) add(`${scope}/${f.id ?? f.name}/${c.id}`, o);
    };
    for (const c of cf.classes) {
      c.features.forEach((f) => add(c.id, f));
      for (const s of c.subclasses) s.features.forEach((f) => add(`${c.id}:${s.id}`, f));
    }
    for (const r of cf.races) {
      r.traits.forEach((f) => add(r.id, f));
      for (const s of r.subraces) s.traits.forEach((f) => add(`${r.id}:${s.id}`, f));
    }
    cf.feats.forEach((f) => add("feat", f));
    return { out, bad };
  });

// A new feature, or a changed use, has to be added to tests/fixtures/ability-uses.json.
test("every feature, trait, feat and option is marked with how it's used", async ({ page }) => {
  await openApp(page);
  const { out, bad } = await entries(page);
  expect(out).toEqual(USES);
  // Nothing of the app's own is left to the wording of its summary.
  expect(bad).toEqual([]);
});

test("a paladin's lists", async ({ page }) => {
  await openApp(page);
  const at = (level) => lists(page, { classId: "paladin", subclassId: "devotion", level, choices: { "paladin-fighting-style": ["protection"] } });
  expect(names(await at(1))).toEqual({ hit: [], action: ["Divine Sense", "Lay on Hands"], bonus: [], reaction: [] });
  const five = { hit: ["Divine Smite"], action: ["Divine Sense", "Lay on Hands", "Channel Divinity: Sacred Weapon", "Channel Divinity: Turn the Unholy"], bonus: [], reaction: ["Protection"] };
  expect(names(await at(5))).toEqual(five);
  expect(names(await at(11))).toEqual(five);
  const top = await at(20);
  expect(names(top)).toEqual({ ...five, action: [...five.action, "Cleansing Touch", "Holy Nimbus"] });
  expect(top.notes["action: Lay on Hands"]).toContain("(pool: 100 HP, long rest)");
});

test("an Open Hand monk's lists: Quivering Palm is set on a hit and ended with an action", async ({ page }) => {
  await openApp(page);
  const at = async (level) => names(await lists(page, { classId: "monk", subclassId: "open-hand", level }));
  expect(await at(1)).toEqual({ hit: [], action: [], bonus: ["Martial Arts"], reaction: [] });
  expect(await at(5)).toEqual({ hit: ["Open Hand Technique", "Stunning Strike"], action: [], bonus: ["Martial Arts", "Ki"], reaction: ["Deflect Missiles", "Slow Fall"] });
  expect(await at(11)).toEqual({ hit: ["Open Hand Technique", "Stunning Strike"], action: ["Wholeness of Body", "Stillness of Mind"], bonus: ["Martial Arts", "Ki"], reaction: ["Deflect Missiles", "Slow Fall"] });
  expect(await at(20)).toEqual({ hit: ["Open Hand Technique", "Stunning Strike", "Quivering Palm"], action: ["Wholeness of Body", "Stillness of Mind", "Quivering Palm", "Empty Body"], bonus: ["Martial Arts", "Ki"], reaction: ["Deflect Missiles", "Slow Fall"] });
});

test("a Battle Master's lists: only known maneuvers, one card for those used while attacking or moving", async ({ page }) => {
  await openApp(page);
  const known = ["trip-attack", "riposte", "precision-attack", "rally", "commanders-strike", "parry", "menacing-attack", "sweeping-attack", "evasive-footwork"];
  const at = (level, n, more = {}) => lists(page, { classId: "fighter", subclassId: "battle-master", level, choices: { maneuvers: known.slice(0, n) }, ...more });
  expect(names(await at(1, 0))).toEqual({ hit: [], action: [], bonus: ["Second Wind"], reaction: [] });
  const five = await at(5, 3);
  expect(names(five)).toEqual({ hit: ["Maneuvers"], action: [], bonus: ["Second Wind"], reaction: ["Riposte"] });
  expect(five.notes["hit: Maneuvers"]).toContain("Trip Attack:");
  expect(five.notes["hit: Maneuvers"]).toContain("Precision Attack:");
  expect(five.notes["hit: Maneuvers"]).toContain("d8");
  expect(five.notes["hit: Maneuvers"]).not.toMatch(/Menacing|Riposte|Lunging/);
  expect(five.notes["reaction: Riposte"]).toContain("4 superiority dice, d8, short rest");
  expect(names(await at(11, 7))).toEqual({ hit: ["Maneuvers"], action: [], bonus: ["Second Wind", "Rally", "Commander's Strike"], reaction: ["Riposte", "Parry"] });
  const top = await at(20, 9);
  expect(names(top)).toEqual({ hit: ["Maneuvers"], action: [], bonus: ["Second Wind", "Rally", "Commander's Strike"], reaction: ["Riposte", "Parry"] });
  expect(top.notes["hit: Maneuvers"].split("\n")).toHaveLength(6);
  expect(top.notes["hit: Maneuvers"]).toContain("6 superiority dice, d12, short rest");
  // Without one that's used on a hit there's no "after you hit" line, and without any there's no card.
  expect((await at(5, 0)).hit).toEqual([]);
  const only = await lists(page, { classId: "fighter", subclassId: "battle-master", level: 3, choices: { maneuvers: ["precision-attack", "parry", "riposte"] } });
  expect(only.notes["hit: Maneuvers"]).not.toContain("after you hit");
});

test("a Thief's lists: Sneak Attack shows the dice of the rogue level", async ({ page }) => {
  await openApp(page);
  const at = (level, more = {}) => lists(page, { classId: "rogue", subclassId: "thief", level, ...more });
  expect(names(await at(1))).toEqual({ hit: ["Sneak Attack"], action: [], bonus: [], reaction: [] });
  const five = { hit: ["Sneak Attack"], action: [], bonus: ["Cunning Action", "Fast Hands"], reaction: ["Uncanny Dodge"] };
  for (const [level, dice] of [[5, "3d6"], [11, "6d6"], [20, "10d6"]]) {
    const l = await at(level);
    expect(names(l)).toEqual(five);
    expect(l.notes["hit: Sneak Attack"]).toContain(`+${dice} damage`);
  }
  const two = await at(20, { multiclass: [{ classId: "fighter", subclassId: null, level: 15, hpRolls: [] }] });
  expect(two.notes["hit: Sneak Attack"]).toContain("+3d6 damage");
});

test("a dragonborn's breath weapon stays one attack card", async ({ page }) => {
  await openApp(page);
  for (const level of [1, 5, 11, 20]) {
    const l = await lists(page, { classId: "sorcerer", level, raceId: "dragonborn", subraceId: "dragonborn-red" });
    expect(l.attacks.filter((a) => a.startsWith("Breath Weapon")), `level ${level}`).toHaveLength(1);
    expect(names(l)).toEqual({ hit: [], action: [], bonus: level > 1 ? ["Font of Magic"] : [], reaction: [] });
  }
});

test("other abilities used on a hit, and abilities you chose, are listed with their dice and uses", async ({ page }) => {
  await openApp(page);
  const cleric = (level) => lists(page, { classId: "cleric", subclassId: "war", level });
  expect((await cleric(7)).hit).toEqual(["Channel Divinity: Guided Strike"]);
  expect((await cleric(8)).notes["hit: Divine Strike"]).toContain("+1d8 damage of your weapon’s type.");
  expect((await cleric(14)).notes["hit: Divine Strike"]).toContain("+2d8");
  const fiend = await lists(page, { classId: "warlock", subclassId: "fiend", level: 14, choices: { invocations: ["repelling-blast", "mask-of-many-faces", "devils-sight"], "warlock-pact-boon": ["blade"] } });
  expect(names(fiend)).toEqual({ hit: ["Repelling Blast", "Hurl Through Hell"], action: ["Mask of Many Faces", "Pact of the Blade"], bonus: [], reaction: [] });
  expect(fiend.notes["hit: Hurl Through Hell"]).toContain("(uses: 1, long rest)");
  const hunter = await lists(page, { classId: "ranger", subclassId: "hunter", level: 20, choices: { "hunters-prey": ["colossus-slayer"], "hunter-multiattack": ["volley"], "superior-hunters-defense": ["stand-against-the-tide"] } });
  expect(names(hunter)).toEqual({ hit: ["Colossus Slayer", "Foe Slayer"], action: ["Primeval Awareness", "Volley"], bonus: ["Vanish"], reaction: ["Stand Against the Tide"] });
  const vow = await lists(page, { classId: "paladin", subclassId: "vengeance", level: 20 });
  expect(vow.bonus).toEqual(["Channel Divinity: Vow of Enmity"]);
  expect((await lists(page, { classId: "paladin", subclassId: "ancients", level: 20 })).action).toContain("Elder Champion");
  const double = await lists(page, { classId: "cleric", subclassId: "trickery", level: 2 });
  expect(double.notes["action: Channel Divinity: Invoke Duplicity"]).toContain("(uses: 1, short rest)");
  expect(double.notes["bonus: Channel Divinity: Invoke Duplicity"]).not.toContain("uses");
  // The same choice from two classes, or a choice that's also a feature, shows once.
  const twice = await lists(page, { classId: "paladin", level: 4, choices: { "paladin-fighting-style": ["protection"], "fighter-fighting-style": ["protection"] }, multiclass: [{ classId: "fighter", subclassId: null, level: 2, hpRolls: [] }] });
  expect(twice.reaction).toEqual(["Protection"]);
});

test("feats: maneuvers from Martial Adept use its own die", async ({ page }) => {
  await openApp(page);
  const l = await lists(page, { classId: "fighter", level: 4, feats: { 4: "martial-adept" }, choices: { "feat-4-maneuvers": ["trip-attack", "parry"] } });
  expect(names(l)).toEqual({ hit: ["Maneuvers"], action: [], bonus: ["Second Wind"], reaction: ["Parry"] });
  expect(l.notes["reaction: Parry"]).toContain("1 superiority die, d6, short rest");
});

test("your own feats and races are still listed by how their text starts", async ({ page }) => {
  await openApp(page);
  const got = await page.evaluate(() => {
    const f = (name, summary) => ({ name, summary, source: "custom feat" });
    return window.__cf.acts({ features: [], resources: [], traits: [f("A", "Action: roar."), f("B", "Bonus action: hop."), f("C", "Reaction: duck."), f("D", "You are tall.")] }).map((x) => `${x.bucket} ${x.name} ${x.meta}`);
  });
  expect(got).toEqual(["action A roar.", "bonus B hop.", "reaction C duck."]);
});

test("the play sheet shows on-a-hit abilities after the weapon attacks, with no buttons", async ({ page }) => {
  await openApp(page);
  const id = (await storage(page, CHARS))[0].id;
  await page.evaluate(([k, p]) => {
    const cs = JSON.parse(localStorage.getItem(k));
    Object.assign(cs[0], p);
    localStorage.setItem(k, JSON.stringify(cs));
  }, [CHARS, { classId: "monk", subclassId: "open-hand", level: 20, choices: {} }]);
  await page.goto(`./#/sheet/${id}`);
  await page.reload();
  const cards = page.locator(".act-action .cf-card:not(.cf-other .cf-card)");
  await expect(cards.first()).toBeVisible();
  const seen = await cards.evaluateAll((els) => els.map((e) => (e.classList.contains("atk") ? "attack" : e.querySelector(".nm").firstChild.textContent)));
  expect(seen.filter((c, i) => c !== "attack" || seen[i - 1] !== "attack")).toEqual(["attack", "Open Hand Technique", "Stunning Strike", "Quivering Palm", "Wholeness of Body", "Stillness of Mind", "Quivering Palm", "Empty Body"]);
  await expect(page.locator(".act-action .cf-card.feat button")).toHaveCount(0);
});
