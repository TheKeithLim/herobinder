// A save that reached the server but whose answer never came back: the device has to
// recognise it as its own, and still treat every other device's change as before.
import { test, expect } from "@playwright/test";
import { CHARS, storage, keepHero } from "./helpers.mjs";
import { PGRST, DB, CLOUD, device, rpc, sql, offline, uniq, cleanup, useProfile, profileId, heroesOf } from "./cloud/helpers.mjs";

test.skip(!PGRST || !DB, "needs the local Supabase stand-in (CF_PGRST, CF_DB_URL, CF_JWT_SECRET)");
test.describe.configure({ timeout: 90_000 });
test.afterEach(() => cleanup());

const poll = (f) => expect.poll(f, { timeout: 20_000, intervals: [250, 500, 1000] });
const wake = (page) => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
const local = async (page) => (await storage(page, CHARS))[0]?.name;
const stored = (who) => heroesOf(who)[0];
const clashes = (id) => Number(sql(`select count(*) from cf_versions where hero_id = '${id}' and kind = 'conflict'`));
const NOTES = ".cf-sync-notes";

async function edit(page, id, name) {
  await page.goto(`./#/build/${id}/details`);
  await page.getByRole("textbox", { name: "Name", exact: true }).fill(name);
}
async function begin(browser, first = "Brann") {
  const who = uniq("own");
  const a = await device(browser);
  await useProfile(a, who);
  await a.goto("./");
  await a.locator(".cf-starter", { hasText: "The Fighter" }).click();
  await a.waitForURL(/#\/build\//);
  await keepHero(a);
  const id = (await storage(a, CHARS))[0].id;
  await edit(a, id, first);
  await poll(() => stored(who)?.name).toBe(first);
  await a.waitForTimeout(1200);
  return { who, a, id };
}
/** From now on saves reach the server, but the device never gets the answer and is
 *  offline from then on. Returns how many got through; `back` ends it. */
async function loseAnswer(page) {
  const ctx = page.context(), lost = { n: 0 };
  const h = async (r) => {
    if (ctx.cfOffline) return r.abort("internetdisconnected");
    await r.fetch({ url: PGRST + "/rpc/cf_save" });
    (lost.n++, (ctx.cfOffline = true));
    await r.abort("connectionreset");
  };
  await ctx.route(`${CLOUD}/rest/v1/rpc/cf_save`, h);
  lost.back = async () => (await ctx.unroute(`${CLOUD}/rest/v1/rpc/cf_save`, h), (ctx.cfOffline = false));
  return lost;
}
/** Save as another device of the same profile would, on top of what's stored. */
async function other(who, id, name) {
  const h = JSON.parse(sql(`select json_build_object('rev', rev, 'data', data) from cf_heroes where id = '${id}'`));
  const r = await rpc("cf_save", { p_profile: profileId(who), p_id: id, p_base_rev: h.rev, p_data: { ...h.data, name, updatedAt: new Date().toISOString() } });
  expect(r.body.ok).toBe(true);
}

for (const [what, reload] of [["a dropped connection", false], ["a reload", true]])
  test(`after ${what} the next edit is kept, not sent to the History`, async ({ browser }) => {
    const { who, a, id } = await begin(browser);
    const lost = await loseAnswer(a);
    await edit(a, id, "Brann One");
    await poll(() => lost.n).toBe(1);
    expect(stored(who).name).toBe("Brann One");
    if (reload) await a.reload();
    await edit(a, id, "Brann Two");
    await a.waitForTimeout(600);
    expect(stored(who).name).toBe("Brann One");
    await lost.back();
    await wake(a);
    await poll(() => stored(who).name).toBe("Brann Two");
    expect(await local(a)).toBe("Brann Two");
    await expect(a.locator(NOTES)).toHaveCount(0);
    expect(clashes(id)).toBe(0);
  });

test("a hero that's new online, and several lost answers in a row", async ({ browser }) => {
  const who = uniq("own");
  const a = await device(browser);
  await useProfile(a, who);
  await a.goto("./");
  let lost = await loseAnswer(a);
  await a.locator(".cf-starter", { hasText: "The Fighter" }).click();
  await a.waitForURL(/#\/build\//);
  await keepHero(a);
  const id = (await storage(a, CHARS))[0].id;
  await poll(() => lost.n).toBe(1);
  await lost.back();
  lost = await loseAnswer(a);
  await edit(a, id, "Brann One");
  await wake(a);
  await poll(() => lost.n).toBe(1);
  await a.reload();
  await edit(a, id, "Brann Two");
  await lost.back();
  await wake(a);
  await poll(() => stored(who).name).toBe("Brann Two");
  expect(await local(a)).toBe("Brann Two");
  await expect(a.locator(NOTES)).toHaveCount(0);
  expect(clashes(id)).toBe(0);
});

test("a save that arrives only after the device has tried again", async ({ browser }) => {
  const { who, a, id } = await begin(browser);
  // The first try is held up on its way; the second goes out before it arrives.
  let held = null, tries = 0;
  await a.context().route(`${CLOUD}/rest/v1/rpc/cf_save`, async (r) => {
    if (++tries === 1) return ((held = r.request().postData()), r.abort("connectionreset"));
    if (tries === 2) await rpc("cf_save", JSON.parse(held));
    await r.fallback();
  });
  await edit(a, id, "Brann One");
  await poll(() => tries).toBe(1);
  await edit(a, id, "Brann Two");
  await wake(a);
  await poll(() => stored(who).name).toBe("Brann Two");
  expect(await local(a)).toBe("Brann Two");
  await expect(a.locator(NOTES)).toHaveCount(0);
});

test("a hero deleted after the lost answer stays deleted", async ({ browser }) => {
  const { who, a, id } = await begin(browser);
  const lost = await loseAnswer(a);
  await edit(a, id, "Brann One");
  await poll(() => lost.n).toBe(1);
  await a.goto("./");
  a.on("dialog", (d) => d.accept());
  await a.getByRole("button", { name: /More for/ }).click();
  await a.getByRole("menuitem", { name: /Delete/ }).click();
  await poll(async () => (await storage(a, CHARS)).length).toBe(0);
  await lost.back();
  await wake(a);
  await poll(() => stored(who).deleted).toBe(true);
  expect((await storage(a, CHARS)).length).toBe(0);
});

for (const reload of [false, true])
  test(`another device's change after the lost answer still wins, and the edit goes to the History${reload ? " (after a reload)" : ""}`, async ({ browser }) => {
    const { who, a, id } = await begin(browser);
    const lost = await loseAnswer(a);
    await edit(a, id, "Brann One");
    await poll(() => lost.n).toBe(1);
    await other(who, id, "Brann Elsewhere");
    if (reload) await a.reload();
    await edit(a, id, "Brann Two");
    await a.waitForTimeout(600);
    await lost.back();
    await wake(a);
    await poll(() => local(a)).toBe("Brann Elsewhere");
    await expect(a.locator(NOTES)).toContainText("changed on another device at the same time");
    expect(stored(who).name).toBe("Brann Elsewhere");
    expect(sql(`select string_agg(data->>'name', ',') from cf_versions where hero_id = '${id}' and kind = 'conflict'`)).toBe("Brann Two");
  });

test("a save that never arrived isn't mistaken for another device's", async ({ browser }) => {
  const { who, a, id } = await begin(browser);
  let tries = 0;
  const h = (r) => (tries++, (a.context().cfOffline = true), r.abort("connectionreset"));
  await a.context().route(`${CLOUD}/rest/v1/rpc/cf_save`, h);
  await edit(a, id, "Brann One");
  await poll(() => tries).toBe(1);
  await other(who, id, "Brann Elsewhere");
  await edit(a, id, "Brann Two");
  await a.context().unroute(`${CLOUD}/rest/v1/rpc/cf_save`, h);
  a.context().cfOffline = false;
  await wake(a);
  await poll(() => local(a)).toBe("Brann Elsewhere");
  await expect(a.locator(NOTES)).toContainText("changed on another device at the same time");
  expect(stored(who).name).toBe("Brann Elsewhere");
});

test("an older copy from a second tab doesn't pass for an edit of the lost save", async ({ browser }) => {
  const { who, a, id } = await begin(browser);
  const b = await a.context().newPage();
  await b.goto(`./#/build/${id}/details`);
  await expect(b.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("Brann");
  await b.waitForTimeout(1500);
  const lost = await loseAnswer(a);
  await edit(a, id, "Brann One");
  await poll(() => lost.n).toBe(1);
  await a.close();
  // This tab still has the hero from before "Brann One".
  await b.getByRole("textbox", { name: "Name", exact: true }).fill("Brann Old Tab");
  await b.waitForTimeout(600);
  await b.reload();
  await lost.back();
  await wake(b);
  await poll(() => local(b)).toBe("Brann One");
  await expect(b.locator(NOTES)).toContainText("Your edits are kept in its History");
  expect(stored(who).name).toBe("Brann One");
});
