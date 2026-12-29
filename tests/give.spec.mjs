// Temporary HP and XP from the DM's table, on the database and on the sheet.
// The DM's side is played with plain calls, as in tables.spec.mjs.
// Runs against the local Supabase stand-in, like cloud.spec.mjs.
import { test, expect } from "@playwright/test";
import { CHARS, PHONE, storage, contrastFailures, keepHero } from "./helpers.mjs";
import { PGRST, DB, device, rpc, sql, uniq, cleanup, offline, useProfile, profileId, heroesOf } from "./cloud/helpers.mjs";

test.skip(!PGRST || !DB, "needs the local Supabase stand-in (CF_PGRST, CF_DB_URL, CF_JWT_SECRET)");
test.describe.configure({ timeout: 120_000 });
const tables = [];
test.afterEach(() => {
  const n = tables.splice(0).map((x) => `'${x}'`).join(",");
  n && sql(`delete from cf_tables where name in (${n})`);
  cleanup();
});
const PC = { viewport: { width: 1280, height: 900 } };
const poll = (f, timeout = 20_000) => expect.poll(f, { timeout, intervals: [200, 400, 800] });
const wake = (page) => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
const tag = () => Math.random().toString(36).replace(/[^a-z]/g, "").slice(0, 7).padEnd(7, "q");
const key = () => `ev_${tag()}${tag()}`;
const evOf = (id) => JSON.parse(sql(`select row_to_json(e) from cf_events e where id = ${id}`));
const data = (h) => JSON.parse(sql(`select data from cf_heroes where id = '${h}'`));
const claim = async (p, id, action = "apply") => (await rpc("cf_resolve", { p_profile: p.id, p_event: id, p_action: action })).body;
// Save the hero as another device would: f gives the changed copy.
async function save(p, f) {
  const cur = JSON.parse(sql(`select json_build_object('rev', rev, 'data', data) from cf_heroes where id = '${p.h}'`));
  const r = await rpc("cf_save", { p_profile: p.id, p_id: p.h, p_base_rev: cur.rev, p_data: f(cur.data) });
  expect(r.body.ok, JSON.stringify(r.body)).toBe(true);
}
async function dm() {
  const name = `T-Give-${tag()}`;
  tables.push(name);
  const k = (await rpc("cf_table_create", { p_name: name })).body.key,
    call = async (fn, args = {}) => (await rpc("cf_table_" + fn, { p_key: k, ...args })).body;
  return {
    call,
    temp: (h, n, e = key()) => call("hp", { p_hero: h, p_kind: "temp_hp", p_amount: n, p_event_key: e }),
    xp: (h, n, note = null, e = key()) => call("xp", { p_hero: h, p_amount: n, p_event_key: e, p_note: note }),
    undo: (h, of) => call("undo", { p_hero: h, p_of: of, p_event_key: key() }),
    seat: async (h) => (await call("read")).heroes.find((x) => x.id === h),
    sit: async (p) => {
      await call("invite", { p_room: "DRAGON-1234", p_channel: "live", p_heroes: [p.h], p_parties: [] });
      const i = (await rpc("cf_inbox", { p_profile: p.id })).body.table_invites.find((x) => x.hero === p.h);
      expect((await rpc("cf_table_answer", { p_profile: p.id, p_invite: i.id, p_accept: true })).body.ok).toBe(true);
    },
  };
}
// A hero without a browser: 20 of 30 HP, 3 temporary HP, level 3 by XP.
async function plain(more = {}) {
  const id = (await rpc("cf_add_profile", { p_name: uniq("gv") })).body.id,
    h = `t-give-${tag()}${tag()}`;
  await rpc("cf_save", { p_profile: id, p_id: h, p_base_rev: 0, p_data: { name: "Bors", level: 3, classId: "fighter", levelling: "xp", play: { hp: 20, temp: 3 }, cfSum: { max: 30 }, ...more } });
  return { id, h };
}
async function heroOn(browser, opts = PC) {
  const name = uniq("gs"),
    page = await device(browser, opts);
  await useProfile(page, name);
  await page.goto("./");
  await page.locator(".cf-starter", { hasText: "The Fighter" }).click();
  await page.waitForURL(/#\/build\//);
  await keepHero(page);
  const h = (await storage(page, CHARS)).find((c) => !c.name).id;
  await page.goto(`./#/build/${h}/details`);
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Bors");
  await poll(() => heroesOf(name).map((x) => x.name)).toEqual(["Bors"]);
  await page.goto(`./#/sheet/${h}`);
  const p = { page, name, h, id: profileId(name), msgs: page.getByRole("region", { name: "Party messages" }) };
  // Another device's save, and this one has it.
  p.set = async (f) => {
    const mark = tag();
    await save(p, (c) => {
      const n = f(c);
      return { ...n, play: { ...n.play, mark } };
    });
    await wake(page);
    await poll(async () => (await storage(page, CHARS)).find((c) => c.id === h).play.mark).toBe(mark);
  };
  return p;
}
const done = (id, page) => poll(async () => (await wake(page), evOf(id).saved_at)).not.toBeNull();

test("temporary HP and XP are checked, and sending one again returns the first", async () => {
  const t = await dm(), p = await plain();
  expect((await t.call("read")).give).toBe(true);
  expect(await t.temp(p.h, 5)).toEqual({ error: "cf:not-joined" });
  expect(await t.xp(p.h, 5)).toEqual({ error: "cf:not-joined" });
  await t.sit(p);
  for (const n of [0, -5, 1.5, 1000, "5", null]) expect(await t.temp(p.h, n), `temp ${n}`).toEqual({ error: "cf:bad-payload" });
  for (const n of [0, -5, 1.5, 1000000, "5", null]) expect(await t.xp(p.h, n), `xp ${n}`).toEqual({ error: "cf:bad-payload" });
  expect(await t.xp(p.h, 5, "x".repeat(81))).toEqual({ error: "cf:bad-payload" });
  const e = key(), a = await t.xp(p.h, 450, "  Goblin ambush ", e);
  expect(a.status).toBe("waiting");
  expect((await t.xp(p.h, 450, "Goblin ambush", e)).id).toBe(a.id);
  expect(await t.xp(p.h, 451, "Goblin ambush", e)).toEqual({ error: "cf:bad-payload" });
  expect(evOf(a.id).payload).toEqual({ amount: 450, note: "Goblin ambush" });
});

test("the map sees the higher temporary HP at once, and the XP that's on its way apart from HP changes", async () => {
  const t = await dm(), p = await plain();
  await t.sit(p);
  expect(await t.seat(p.h)).toMatchObject({ level: 3, levelling: "xp", xp_waiting: 0 });
  await t.temp(p.h, 2);
  expect((await t.seat(p.h)).now.temp).toBe(3);
  await t.temp(p.h, 8);
  expect((await t.seat(p.h)).now.temp).toBe(8);
  await t.xp(p.h, 300);
  const k = key();
  await t.xp(p.h, 50, null, k);
  expect(await t.seat(p.h)).toMatchObject({ xp_waiting: 350, now: { hp: 20 } });
  expect((await t.call("read")).waiting.map((w) => w.kind)).toEqual(["temp_hp", "temp_hp"]);
  expect((await t.undo(p.h, k)).status).toBe("cancelled");
  expect((await t.seat(p.h)).xp_waiting).toBe(300);
  const old = await plain({ levelling: undefined });
  await t.sit(old);
  expect((await t.seat(old.h)).levelling).toBe("milestone");
});

test("XP waits 90 days, is never late, and outlives leaving the table and the table's clean-up", async () => {
  const t = await dm(), p = await plain();
  await t.sit(p);
  const { id } = await t.xp(p.h, 100), hit = await t.temp(p.h, 9);
  await rpc("cf_table_leave", { p_profile: p.id, p_hero: p.h });
  expect([evOf(id).status, evOf(hit.id).status]).toEqual(["pending", "declined"]);
  sql(`update cf_events set created_at = now() - interval '60 days' where id = ${id}`);
  sql(`update cf_tables set read_at = now() - interval '60 days' where id = '${evOf(id).table_id}'`);
  sql("select cf_prune()");
  const ev = (await rpc("cf_inbox", { p_profile: p.id })).body.table_events;
  expect(ev.map((x) => [x.id, x.kind, x.late])).toEqual([[id, "xp", false]]);
  sql(`update cf_events set created_at = now() - interval '91 days' where id = ${id}`);
  sql("select cf_prune()");
  expect(sql(`select count(*) from cf_events where id = ${id}`)).toBe("0");
});

for (const [name, opts] of [["1280 mouse", PC], ["390 touch", PHONE]])
  test(`XP reaches the sheet with its note, and can be taken back, at ${name}`, async ({ browser }) => {
    const t = await dm(), a = await heroOn(browser, opts);
    await t.sit(a);
    await a.set((c) => ({ ...c, level: 3, levelling: "xp", xp: 1000, xpLog: [] }));
    const k = key(), { id } = await t.xp(a.h, 1700, "Goblin ambush", k);
    await done(id, a.page);
    expect(data(a.h)).toMatchObject({ xp: 2700, level: 3, xpLog: [{ n: 1700, note: "Goblin ambush" }] });
    await expect(a.msgs).toContainText("DM: 1,700 XP to Bors (Goblin ambush). Ready for level 4.");
    expect(await a.page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expect(await contrastFailures(a.page)).toEqual([]);
    process.env.CF_SHOTS && (await a.page.screenshot({ path: `${process.env.CF_SHOTS}/xp-${opts.viewport.width}.png` }));
    // The player adds some of their own: only the DM's goes.
    await a.set((c) => ({ ...c, xp: c.xp + 25, xpLog: [{ at: 1, n: 25 }, ...c.xpLog] }));
    expect((await t.undo(a.h, k)).status).toBe("undoing");
    await done(id, a.page);
    expect(data(a.h)).toMatchObject({ xp: 1025, level: 3, xpLog: [{ n: 25 }] });
    expect(data(a.h).xpLog.length).toBe(1);
    await expect(a.msgs).toContainText("The DM took back 1,700 XP to Bors. XP is now 1,025.");
    expect((await t.undo(a.h, k)).status).toBe("undone");
  });

test("XP the player took off with Undo isn't taken off again by the DM", async ({ browser }) => {
  const t = await dm(), a = await heroOn(browser);
  await t.sit(a);
  await a.set((c) => ({ ...c, level: 3, levelling: "xp", xp: 1000, xpLog: [] }));
  const k = key(), { id } = await t.xp(a.h, 100, null, k);
  await done(id, a.page);
  await a.page.getByRole("button", { name: "+ XP" }).click();
  await a.page.getByRole("button", { name: "Undo +100 XP" }).click();
  await poll(() => data(a.h).xp).toBe(1000);
  await t.undo(a.h, k);
  await done(id, a.page);
  for (let i = 0; i < 2; i++) (await wake(a.page), await a.page.waitForTimeout(500));
  expect(data(a.h).xp).toBe(1000);
});

test("with two devices open XP counts once, also when one took it and closed before saving", async ({ browser }) => {
  const t = await dm(), a = await heroOn(browser), two = await device(browser, PC);
  await useProfile(two, a.name);
  await two.goto(`./#/sheet/${a.h}`);
  await expect(two.locator(".sheet-title")).toContainText("Bors");
  await t.sit(a);
  await a.set((c) => ({ ...c, level: 3, levelling: "xp", xp: 1000, xpLog: [] }));
  const both = async () => { for (let i = 0; i < 3; i++) (await Promise.all([wake(a.page), wake(two)]), await two.waitForTimeout(600)); };
  const { id } = await t.xp(a.h, 100);
  await Promise.all([wake(a.page), wake(two)]);
  await done(id, a.page);
  await both();
  expect(data(a.h).xp).toBe(1100);
  // Taken by a device that never saved it.
  await offline(a.page, true);
  await offline(two, true);
  const b = await t.xp(a.h, 50);
  await claim(a, b.id);
  sql(`update cf_events set applied_at = now() - interval '1 minute' where id = ${b.id}`);
  expect((await t.seat(a.h)).xp_waiting).toBe(50);
  await offline(a.page, false);
  await offline(two, false);
  await done(b.id, two);
  await both();
  expect(data(a.h).xp).toBe(1150);
  for (const x of [a.page, two]) await poll(async () => (await storage(x, CHARS)).find((c) => c.id === a.h).xp).toBe(1150);
});

test("temporary HP on the sheet: the higher counts, and what's left goes when the DM takes it back", async ({ browser }) => {
  const t = await dm(), a = await heroOn(browser);
  await t.sit(a);
  const temp = () => data(a.h).play.temp;
  const send = async (n, kind = "temp_hp") => {
    const k = key(), { id } = await t.call("hp", { p_hero: a.h, p_kind: kind, p_amount: n, p_event_key: k });
    await done(id, a.page);
    return { k, id };
  };
  const back = async (e) => (await t.undo(a.h, e.k), await done(e.id, a.page));
  await a.set((c) => ({ ...c, play: { ...c.play, temp: 3 } }));
  let g = await send(10);
  await expect(a.msgs).toContainText("DM: 10 temporary HP to Bors.");
  expect(temp()).toBe(10);
  const low = await send(6);
  await expect(a.msgs).toContainText("Bors kept their 10 (they don't add up).");
  await back(low); // it did nothing
  expect(temp()).toBe(10);
  // A hit of 4 would have used up the 3 from before; HP aren't touched.
  const full = () => { const d = data(a.h); return (d.play.hp ?? d.cfSum.max) === d.cfSum.max; },
    hit = await send(4, "damage");
  expect(temp()).toBe(6);
  await back(g);
  await expect(a.msgs).toContainText("The DM took back 10 temporary HP to Bors. Temporary HP are now 0.");
  expect([temp(), full()]).toEqual([0, true]);
  await back(hit); // and then the hit: the 3 are back
  expect(temp()).toBe(3);
  // Newer, higher ones stay.
  g = await send(5);
  await send(8);
  await back(g);
  expect(temp()).toBe(8);
});
