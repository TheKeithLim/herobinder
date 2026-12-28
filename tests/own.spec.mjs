// Full descriptions in our own words (own-text.json), for what the SRD doesn't cover.
import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import { CHARS, PHONE, startHero, go, view, trackErrors, contrastFailures } from "./helpers.mjs";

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

/** The app's own feats or spells. */
const seen = new WeakMap();
async function appData(page, kind = "feats") {
  if (seen.has(page)) return seen.get(page)[kind];
  await page.route("**/app.js", async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, body: (await r.text()) + "\nwindow.__cf = { feats: ec, spells: Wn, classes: _s, races: Zo, bgs: Po, lists: { dm, c0, gy, slots: Array.from({ length: 20 }, (_, i) => [0, 1, 2, 3].map((j) => lj({ progression: 'third', startLevel: 3 }, i + 1)[j] ?? 0)) } };" });
  });
  await page.goto("./");
  seen.set(page, await page.evaluate(() => JSON.parse(JSON.stringify(window.__cf))));
  return seen.get(page)[kind];
}

test("every feat has one full text, the SRD's or ours, that agrees with the app's data", async ({ page }) => {
  const list = await appData(page),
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

const HIGHER = "At Higher Levels.";

test("every spell has one full text, the SRD's or ours, that agrees with the app's data", async ({ page }) => {
  const list = await appData(page, "spells"),
    srd = JSON.parse(file("srd.json")).s,
    ours = JSON.parse(file("own-text.json")).spell,
    bad = [];
  expect(list.filter((s) => !srd[s.id] === !ours[s.id]).map((s) => s.name)).toEqual([]);
  expect(Object.keys(ours).filter((k) => !list.some((s) => s.id === k))).toEqual([]);
  for (const s of list) {
    const x = ours[s.id];
    if (!x) continue;
    const say = (what, ok) => ok || bad.push(`${s.name}: ${what}`),
      up = x.p.find((p) => p[0] === HIGHER)?.[1] ?? "",
      body = x.p.filter((p) => typeof p === "string").join("\n"),
      words = (t) => t.replace(/ft\.?/g, "feet").replace(/-foot|-feet/g, " feet").replace(/[()]/g, "");
    say("level", s.level ? x.h.startsWith(`${s.level}${["", "st", "nd", "rd"][s.level] ?? "th"}-level `) : x.h.includes(" cantrip"));
    say("school", x.h.toLowerCase().includes(s.school.toLowerCase()));
    say("ritual", x.h.includes("(ritual)") === s.ritual);
    say("casting time", x.t.toLowerCase() === s.time.toLowerCase());
    say("range", words(x.r).startsWith(words(s.range)));
    say("components", x.c.replace(/ \(.*/, "") === s.components);
    say("material", s.components.includes("M") === /\(.+\)/.test(x.c));
    say("duration", x.d === (s.duration === "Instant" ? "Instantaneous" : `${s.concentration ? "Concentration, up to " : ""}${s.duration}`));
    for (const d of s.roll?.match(/\d+d\d+/g) ?? []) say(`the dice ${d}`, body.includes(d));
    for (const t of s.roll?.match(/[a-z]{3,}/g) ?? []) say(`${t} damage`, body.includes(t));
    if (s.rollKind === "attack") say("spell attack", /(ranged|melee) spell attack/.test(body));
    else if (NAMES[s.rollKind]) say("saving throw", body.includes(`${NAMES[s.rollKind]} saving throw`));
    // Saves the app only names in its summary.
    for (const m of s.summary.matchAll(/(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) save/g)) say(`${m[1]} save`, body.includes(`${m[1]} saving throw`));
    if (s.upcast) say(`higher levels: ${s.upcast}`, new RegExp(`\\b${s.upcast}\\b`).test(up));
    if (s.scales) say("cantrip levels", /5th level.*11th level.*17th level/.test(body));
    // Every number in the summary, the SRD way (feet, not ft.).
    for (const n of new Set(s.summary.match(/\d+d\d+|\d+/g) ?? [])) say(`the number ${n}`, new RegExp(`(^|[^\\d])${n}(?!\\d)`).test([x.t, x.r, x.c, x.d, body, up].join(" ")));
    say("marked as ours", x.own === true && !("pg" in x)); // no page: none has been checked
  }
  expect(bad).toEqual([]);
});

test("the spell summaries say what the full texts say, where they used to differ", async ({ page }) => {
  const sum = Object.fromEntries((await appData(page, "spells")).map((s) => [s.id, s.summary]));
  for (const id of ["aura-of-life", "aura-of-purity", "crusaders-mantle"]) expect(sum[id]).toMatch(/creature within 30 ft\. of you that isn't hostile/);
  expect(sum["feign-death"]).toMatch(/You can end the spell by touching it as an action/);
  expect(sum["cordon-of-arrows"]).toMatch(/ends its turn there/);
  expect(sum["lightning-arrow"]).toMatch(/Hit or miss, every creature/);
  expect(sum["hunger-of-hadar"]).toMatch(/blinded/);
  expect(sum["witch-bolt"]).toMatch(/action for anything else.*total cover/);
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
  const list = (await appData(page)).filter((f) => own()[f.id]).sort((a, b) => a.name.localeCompare(b.name)),
    parts = file("docs/feats-review.md").split(/^## /m).slice(1);
  expect(parts.map((x) => x.split("\n")[0])).toEqual(list.map((f) => `${f.name} (p. ${f.page})`));
  for (const [i, f] of list.entries())
    expect(parts[i].split("\n").slice(1).filter((x) => x && !x.startsWith(">")).map((x) => x.replace(/^- /, "• "))).toEqual(own()[f.id]);
});

test("the spells' review file holds the same texts, in order", async ({ page }) => {
  const ours = JSON.parse(file("own-text.json")).spell,
    list = (await appData(page, "spells")).filter((s) => ours[s.id]).sort((a, b) => a.name.localeCompare(b.name)),
    parts = file("docs/spells-review.md").split(/^## /m).slice(1);
  expect(parts.map((x) => x.split("\n")[0].replace("’", "'"))).toEqual(list.map((s) => s.name));
  for (const [i, s] of list.entries()) {
    const x = ours[s.id];
    expect(parts[i].split("\n").slice(1).filter((l) => l && !l.startsWith(">"))).toEqual([
      `${x.h} · Casting time: ${x.t} · Range: ${x.r} · Components: ${x.c} · Duration: ${x.d}`,
      ...x.p.map((p) => (typeof p === "string" ? p : `**${p[0]}** ${p[1]}`)),
    ]);
  }
});

const K = (s) => s.toLowerCase().replace(/’/g, "'");
const low = (l) => l.map((x) => K(x)).sort().join(", ");
const data = () => JSON.parse(file("own-text.json"));
/** What a rule has to say, going by the app's own data of it. */
function check(name, x, t, bad) {
  const say = (what, ok) => ok || bad.push(`${name}: ${what}`),
    acts = [typeof x.use === "string" ? x.use : null, ...(x.use && typeof x.use === "object" ? Object.keys(x.use) : [])],
    notes = typeof x.use === "object" ? Object.values(x.use).filter((v) => typeof v === "string") : [],
    sum = [x.summary, ...notes].join(" ");
  if (acts.includes("bonus")) say("bonus action", /bonus action/.test(t));
  if (acts.includes("reaction")) say("reaction", /reaction/.test(t));
  if (acts.includes("action")) say("action", /\baction\b|\bcast\b/.test(t));
  const r = x.resource;
  if (r) {
    say("recharge", r.reset === "long" ? /long rest/.test(t) : /short or long rest/.test(t));
    if (r.max.abilityMod) say("uses", t.includes(`equal to your ${NAMES[r.max.abilityMod]} modifier`));
  }
  for (const d of new Set([...(sum.match(/\d*d\d+/g) ?? []), ...(x.scaling ?? []).filter((v) => /^\d+d\d+$/.test(v)), ...(r?.die ?? []).filter?.(Boolean) ?? []])) say(`the die ${d}`, t.includes(d));
  for (const [, n] of sum.matchAll(/(?<![\dd])(\d+)(?!\d*d\d|[\d/])(?= ?(?:ft|gp|ki|HP|hour|minute|sorcery|pound|mile))/g))
    say(`the number ${n}`, new RegExp(`(^|[^\\d])${n}(?!\\d)${WORDS[n] ? `|\\b${WORDS[n]}\\b` : ""}`, "i").test(t));
  for (const [, a] of sum.matchAll(/\b(STR|DEX|CON|INT|WIS|CHA)(?= save| or \w{3} save)/g)) say(`${a} save`, new RegExp(`${NAMES[a.toLowerCase()]}[^.]* saving throw`).test(t));
  for (const [, d] of sum.matchAll(/\b(acid|cold|fire|lightning|thunder|necrotic|radiant|poison|psychic)\b(?= damage|,| or)/g)) say(d, t.includes(d));
  say("finished", t.length > 20 && !/TODO|\?\?|undefined/.test(t));
}

test("every subclass and feature has one full text, the SRD's or ours, that agrees with the app's data", async ({ page }) => {
  const list = await appData(page, "classes"),
    { dm, gy, slots } = await appData(page, "lists"),
    srd = JSON.parse(file("srd.json")).f,
    ours = data().f,
    left = new Set(Object.keys(ours)),
    bad = [];
  for (const c of list)
    for (const s of c.subclasses) {
      const at = `@${K(s.name)}`,
        intro = ours[K(s.name) + at];
      left.delete(K(s.name) + at);
      if (!srd[K(s.name) + at] === !intro) bad.push(`${s.name}: introduction`);
      if (!intro) continue;
      const table = intro.find((p) => p.tr)?.tr,
        want = dm[s.id]?.map(([n, l]) => low(l)) ?? (gy[s.id] && [0, 2, 4, 6, 8].map((i) => low(gy[s.id].slice(i, i + 2))));
      if (JSON.stringify(table?.map((r) => K(r[1]))) !== JSON.stringify(want)) bad.push(`${s.name}: spell list`);
      if (dm[s.id] && dm[s.id].some(([n], i) => parseInt(table[i][0]) !== n)) bad.push(`${s.name}: spell levels`);
      for (const f of s.features) {
        const key = K(f.name) + at;
        left.delete(key);
        if (!ours[key]) bad.push(`${s.name}: ${f.name} has no text`);
        else check(`${s.name}, ${f.name}`, f, flat(ours[key]), bad);
        if (f.name === "Spellcasting") {
          const tr = ours[key].find((p) => p.tr).tr.map((r) => r.map((v) => parseInt(v) || 0));
          expect(tr.map((r) => r[0])).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
          expect(tr.map((r) => r[1])).toEqual(s.spellcasting.cantrips.slice(2));
          expect(tr.map((r) => r[2])).toEqual(s.spellcasting.known.slice(2));
          expect(tr.map((r) => r.slice(3))).toEqual(slots.slice(2));
        }
      }
    }
  expect([...left]).toEqual([]);
  expect(bad).toEqual([]);
  const surge = ours["wild magic surge@wild magic"].find((p) => p.tr).tr;
  expect(surge.map((r) => r[0])).toEqual(Array.from({ length: 50 }, (_, i) => [2 * i + 1, 2 * i + 2].map((n) => String(n % 100).padStart(2, "0")).join("–")));
  expect(new Set(surge.map((r) => r[1])).size).toBe(50);
});

test("every option, subrace, trait and background of ours belongs to one, and agrees with its data", async ({ page }) => {
  const { o, r, b, bg } = data(),
    bad = [],
    left = new Set(Object.keys(o));
  const { c0 } = await appData(page, "lists");
  for (const c of await appData(page, "classes"))
    for (const f of [...c.features, ...c.subclasses.flatMap((s) => s.features)])
      for (const ch of f.choices ?? [])
        for (const x of ch.source.options ?? [])
          if (left.delete(`${ch.id}|${x.id}`)) {
            const p = o[`${ch.id}|${x.id}`];
            if (ch.id === "land-type") expect(p[0].tr.map((y) => K(y[1]))).toEqual(c0[x.id].map(([, l]) => low(l)));
            else check(`${ch.id}, ${x.name}`, x, flat(p), bad);
            if (ch.id === "maneuvers" && !/superiority die/.test(flat(p))) bad.push(`${x.name}: superiority die`);
          }
  expect([...left]).toEqual([]);
  const keys = [],
    races = await appData(page, "races");
  for (const s of races.flatMap((x) => x.subraces)) {
    if (!r[`${K(s.name)}|`]) continue;
    keys.push(`${K(s.name)}|`);
    const inc = Object.entries(s.abilityBonuses);
    if (inc.length) {
      keys.push(`${K(s.name)}|ability score increase`);
      expect(flat(r[keys.at(-1)])).toContain(inc.map(([a, n]) => `Your ${NAMES[a]} score increases by ${n}.`).join());
    }
    for (const t of s.traits) if (r[`${K(s.name)}|${K(t.name)}`]) (keys.push(`${K(s.name)}|${K(t.name)}`), check(`${s.name}, ${t.name}`, t, flat(r[keys.at(-1)]), bad));
  }
  expect(Object.keys(r).sort()).toEqual(keys.sort());
  const bgs = await appData(page, "bgs");
  expect(Object.keys(bg)).toEqual(bgs.map((x) => x.id));
  expect(Object.keys(b)).toEqual(bgs.filter((x) => x.id !== "acolyte").map((x) => K(x.feature.name)));
  for (const x of bgs) {
    const t = Object.fromEntries(bg[x.id].slice(1)),
      tools = x.tools.length + x.choices.filter((c) => c.effect === "tool").length,
      lang = x.choices.find((c) => c.effect === "language")?.choose;
    for (const k of x.skills) expect(K(t["Skill proficiencies:"]).replace(/ /g, "")).toContain(k.toLowerCase());
    expect((t["Tool proficiencies:"] ?? "").split(/, | and /).filter(Boolean)).toHaveLength(tools);
    expect(t["Languages:"]).toBe(lang && `${["", "One", "Two"][lang]} of your choice`);
    expect(t["Equipment:"]).toContain(`a pouch with ${x.gold} gp`);
    if (b[K(x.feature.name)]) check(x.feature.name, x.feature, flat(b[K(x.feature.name)]), bad);
  }
  expect(bad).toEqual([]);
});

// The review files are what Keith checks, so they have to hold every paragraph the app shows.
test("the review files of the other kinds hold the same texts", () => {
  const own = data(),
    clean = (t) => t.replace(/^\s*- /gm, "• ").replace(/\*\*/g, ""),
    row = (r) => `| ${r.join(" | ")} |`;
  for (const [f, kinds] of [["subclasses", ["f"]], ["options", ["o"]], ["subraces", ["r"]], ["backgrounds", ["b", "bg"]]]) {
    const all = clean(file(`docs/${f}-review.md`)),
      lines = new Set(all.split("\n"));
    for (const k of kinds)
      for (const [key, ps] of Object.entries(own[k]))
        for (const p of ps)
          for (const l of typeof p === "string" ? [p] : Array.isArray(p) ? [p.join(" ")] : [p.cap, row(p.th), ...p.tr.map(row)]) expect(lines.has(l), `${key}: ${l}`).toBe(true);
    // Nothing in the file that the app doesn't show, apart from the heads and notes.
    const texts = new Set(kinds.flatMap((k) => Object.values(own[k])).flat().flatMap((p) => (typeof p === "string" ? [p] : Array.isArray(p) ? [p.join(" ")] : [p.cap, row(p.th), ...p.tr.map(row)])));
    const body = all.slice(all.indexOf("\n## ")).split(/^## Missing from the app$/m);
    expect(body[0].split("\n").filter((l) => l && !/^(#|>|\|-)/.test(l) && !texts.has(l))).toEqual([]);
  }
});

const sheetRow = (page, name) => page.locator("#sec-features ul.features > li", { has: page.locator("strong", { hasText: new RegExp(`^${name}$`) }) });
async function hero(page, change) {
  const id = await startHero(page, "Champion Fighter");
  await page.evaluate(([k, c]) => {
    const a = JSON.parse(localStorage.getItem(k));
    Object.assign(a[0], c);
    localStorage.setItem(k, JSON.stringify(a));
  }, [CHARS, change]);
  await page.reload();
  return id;
}

test("the play sheet shows ours for features, options, traits and backgrounds, and each Bear its own", async ({ page }) => {
  const errors = trackErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  const id = await hero(page, {
    classId: "barbarian", subclassId: "totem-warrior", level: 14, raceId: "elf", subraceId: "wood-elf", backgroundId: "soldier",
    choices: { "totem-spirit": ["bear"], "aspect-of-the-beast": ["bear"], "totemic-attunement": ["bear"] },
  });
  await go(page, `#/sheet/${id}`);
  await view(page, "Features");
  const open = async (name) => {
    const li = sheetRow(page, name);
    await li.locator("summary").click();
    return li.locator(".cf-srd-body");
  };
  for (const [name, text] of [["Totem Spirit", "resistance to all damage except psychic"], ["Aspect of the Beast", "Your carrying capacity doubles"], ["Totemic Attunement", "within 5 feet of you has disadvantage"]]) {
    const box = await open(name);
    await expect(box.locator(".cf-srd-sel")).toHaveCount(1);
    await expect(box.locator(".cf-srd-sel")).toContainText(text);
    await expect(box.locator(".cf-own-src")).toHaveText("In our own words · Player’s Handbook p. 50");
    await expect(box.locator(".cf-srd-src")).toHaveCount(0);
  }
  await expect(await open("Military Rank")).toContainText("those of lower rank defer to you");
  await expect((await open("Mask of the Wild")).locator(".cf-own-src")).toHaveText("In our own words · Player’s Handbook p. 24");
  // From the SRD's high elf.
  await expect((await open("Elf Weapon Training")).locator(".cf-srd-src")).toHaveCount(1);
  const rage = await open("Rage");
  await expect(rage.locator(".cf-srd-src")).toHaveCount(1);
  await expect(rage.locator(".cf-own-src")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("in the builder, text from two sources names each", async ({ page }) => {
  const id = await hero(page, { classId: "fighter", subclassId: "battle-master", level: 3, choices: {} });
  const open = async (name) => {
    await page.getByRole("button", { name: `Full description of ${name}`, exact: true }).first().click();
    return page.getByRole("group", { name, exact: true }).first();
  };
  const src = (box) => box.locator(".cf-own-src, .cf-srd-src").allTextContents();
  await go(page, `#/build/${id}/background`);
  const s = await src(await open("Acolyte"));
  expect(s).toHaveLength(2);
  expect(s[0]).toBe("In our own words · Player’s Handbook p. 127");
  expect(s[1]).toContain("System Reference Document");
  const soldier = await open("Soldier");
  await expect(soldier).toContainText("Skill proficiencies: Athletics and Intimidation");
  expect(await src(soldier)).toEqual(["In our own words · Player’s Handbook p. 140"]);
  await go(page, `#/build/${id}/class`);
  await expect(await open("Riposte")).toContainText("When a creature misses you with a melee attack");
  await expect(await open("Battle Master")).toContainText("Combat Superiority (level 3)");
  await go(page, `#/build/${id}/race`);
});

test("on a phone, a table keeps its first column on one line and the page doesn't scroll sideways", async ({ page }) => {
  await page.setViewportSize(PHONE.viewport);
  for (const [change, name] of [[{ classId: "sorcerer", subclassId: "wild-magic" }, "Wild Magic"], [{ classId: "fighter", subclassId: "eldritch-knight" }, "Eldritch Knight"]]) {
    const id = await hero(page, { ...change, level: 3, choices: {} });
    await go(page, `#/build/${id}/class`);
    await page.getByRole("button", { name: `Full description of ${name}`, exact: true }).first().click();
    const lines = await page.getByRole("group", { name, exact: true }).first().locator("table").evaluate((t) =>
      [...t.querySelectorAll("td:first-child")].map((c) => { const r = document.createRange(); r.selectNodeContents(c); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size; }));
    expect(Math.max(...lines), name).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
});

test("features used once per rest have a counter, and a saved hero keeps every choice", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const res = await appData(page, "classes");
  const mine = { classId: "wizard", subclassId: "divination", level: 10, choices: { "any-old-choice": ["kept"] } },
    id = await hero(page, mine);
  await go(page, `#/sheet/${id}`);
  await expect(page.getByText("The Third Eye", { exact: true }).first()).toBeAttached();
  const find = (n) => res.flatMap((c) => c.subclasses).flatMap((s) => s.features).find((f) => f.name === n).resource;
  for (const n of ["The Third Eye", "Visions of the Past"]) expect(find(n)).toEqual({ name: n, max: { fixed: 1 }, reset: "short" });
  const saved = await page.evaluate((k) => JSON.parse(localStorage.getItem(k))[0], CHARS);
  expect(saved).toMatchObject(mine);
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
