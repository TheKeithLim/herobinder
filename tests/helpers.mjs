export const DRAFT = "cfpublic.draft.v1";
export const CHARS = "cfpublic.characters.v1";
export const HOMEBREW = "cfpublic.homebrew.v1";

export const PHONE = { viewport: { width: 390, height: 664 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true };

/** Collect uncaught page errors so a test can assert there were none. */
export function trackErrors(page) {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  return errors;
}

export async function storage(page, key) {
  return page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "null"), key);
}

// Keeps every fold on the Actions page open, so a test can go straight to a row.
const FOLDS = ["attack", "cast", "feature", "other"];
export const openFolds = (page) => page.evaluate((ids) => ids.forEach((x) => localStorage.setItem(`cfp.fold.${x}`, "1")), FOLDS);

/** Pick a ready-made hero on Home ("The Cleric"); returns the new character's id. */
export async function startHero(page, name = "The Cleric") {
  await page.goto("./");
  await openFolds(page);
  await page.locator(".cf-starter", { hasText: name }).click();
  await page.waitForURL(/#\/build\//);
  return keepHero(page);
}

/** Keep the new hero that's open in the builder, as the Player does, and go on in the builder. Returns its id. */
export async function keepHero(page) {
  const at = new URL(page.url()).hash;
  await page.getByRole("button", { name: "Save and Close" }).click();
  await page.waitForURL((u) => u.hash !== at);
  await page.evaluate((h) => (location.hash = h), at);
  await page.waitForURL((u) => u.hash === at);
  await page.locator(".cf-save").waitFor();
  return at.split("/")[2];
}

export async function go(page, hash) {
  await page.evaluate((h) => (location.hash = h), hash);
  await page.waitForTimeout(150);
}

/** Seed localStorage before the app reads it. */
export async function seed(page, entries) {
  await page.goto("./");
  await page.evaluate((e) => {
    localStorage.clear();
    for (const [k, v] of Object.entries(e)) localStorage.setItem(k, v);
  }, entries);
  await openFolds(page);
  await page.reload();
}

/** Text with a solid background whose contrast is below WCAG AA. */
export function contrastFailures(page) {
  return page.evaluate(() => {
    const parse = (c) => c.match(/[\d.]+/g).map(Number);
    const lum = (m) => {
      const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]);
    };
    const bgOf = (el) => {
      for (; el; el = el.parentElement) {
        const c = parse(getComputedStyle(el).backgroundColor);
        if (c.length < 4 || c[3] >= 0.99) return c;
        if (c[3] > 0.05) return null; // translucent layer: skip, can't judge reliably
      }
      return [255, 255, 255];
    };
    const out = [];
    for (const el of document.querySelectorAll("body *")) {
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === "hidden" || Number(cs.opacity) === 0) continue;
      const bg = bgOf(el);
      if (!bg) continue;
      const a = lum(parse(cs.color));
      const b = lum(bg);
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      const size = parseFloat(cs.fontSize);
      const large = size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700);
      if (ratio < (large ? 3 : 4.5)) out.push(`${ratio.toFixed(2)} "${el.textContent.trim().slice(0, 30)}"`);
    }
    return [...new Set(out)];
  });
}

// Opens a page of the play sheet: a side tab on wide screens, the bar at the bottom on phones.
// Stats, saving throws and skills are always in sight on wide screens.
export async function view(page, name) {
  const btn = page.locator(".cf-vbar:visible button, .cf-dock:visible button").filter({ hasText: name });
  if (name !== "Skills" || (await btn.count())) await btn.click();
}

// Takes damage, or adds hit points, with the Hurt and Heal buttons.
export async function hurt(page, n) {
  await page.getByRole("button", { name: "Hurt", exact: true }).click();
  await page.getByLabel("Amount of damage or healing").fill(String(n));
  await page.getByRole("button", { name: "Take Damage" }).click();
}
export async function heal(page, n, how = "Add Hit Points") {
  await page.getByRole("button", { name: "Heal", exact: true }).click();
  await page.getByLabel("Amount of damage or healing").fill(String(n));
  await page.getByRole("button", { name: how }).click();
}

/** The builder's name field, and one of its answers. */
export const nameField = (page) => page.getByRole("textbox", { name: "Name", exact: true });
export const option = (scope, name) => scope.locator(`.cf-op input[aria-label="${name}"]`);
/** Open "Read about" for one answer and "Read Everything" in it; gives the full text's box. */
export async function readAll(page, name) {
  const arrow = page.getByRole("button", { name: `Read about ${name}`, exact: true }).first();
  await arrow.or(page.getByRole("button", { name: `Read Everything: ${name}`, exact: true })).first().waitFor();
  if ((await arrow.count()) && (await arrow.getAttribute("aria-expanded")) === "false") await arrow.click();
  await page.getByRole("button", { name: `Read Everything: ${name}`, exact: true }).click();
  return page.getByRole("group", { name, exact: true }).first();
}

/** Open the Level Up window at the choice of class; a hero without enough XP confirms first. */
export async function openLevelUp(page) {
  await page.locator(".cf-lvup").click();
  const early = page.getByRole("button", { name: "Level Up Anyway" });
  if (await early.count()) await early.click();
}
