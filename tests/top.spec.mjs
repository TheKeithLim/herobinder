// The top of the play sheet (Rest, Level Up, Inspiration, Initiative) and the explanations that open from it.
import { test, expect } from "@playwright/test";
import { CHARS, PHONE, contrastFailures, go, startHero, storage, view } from "./helpers.mjs";

const at = async (browser, width) => (await browser.newContext(width < 1000 ? { ...PHONE, viewport: { width, height: 800 } } : { viewport: { width, height: 900 } })).newPage();
async function sheet(page, name, patch = {}) {
  const id = await startHero(page, name);
  await page.evaluate(([k, p]) => {
    const a = JSON.parse(localStorage.getItem(k));
    a[0] = { ...a[0], name: "Ash", ...p, play: { ...a[0].play, ...p.play } };
    localStorage.setItem(k, JSON.stringify(a));
  }, [CHARS, patch]);
  await go(page, `#/sheet/${id}`);
  await page.reload();
  await expect(page.locator(".cf-insp")).toBeVisible();
}
const play = async (page) => (await storage(page, CHARS))[0].play;

for (const width of [390, 1280]) {
  test(`${width}: Inspiration says what it is before it's switched on, and how to use it`, async ({ browser }) => {
    const page = await at(browser, width);
    await sheet(page, "The Fighter");
    const token = page.getByRole("button", { name: /^Inspiration:/ }),
      box = page.getByRole("dialog", { name: /^Inspiration:/ });
    await expect(token).toHaveAccessibleName("Inspiration: none right now");
    await expect(token).toContainText("none right now");
    await token.click();
    await expect(box).toContainText("Your DM gives you Inspiration for good roleplay");
    await box.getByRole("button", { name: "Cancel" }).click();
    expect((await play(page)).inspiration).toBeFalsy();
    await token.click();
    await box.getByRole("button", { name: "My DM Gave Me Inspiration" }).click();
    await expect(token).toHaveAccessibleName("Inspiration: ready to use");
    expect((await play(page)).inspiration).toBe(true);
    await token.click();
    await expect(box).toContainText("advantage");
    await box.getByRole("button", { name: "Use It" }).click();
    await expect(page.locator(".cf-peek")).toContainText("Roll with advantage");
    await expect(token).toHaveAccessibleName("Inspiration: none right now");
    expect((await play(page)).inspiration).toBe(false);
  });

  test(`${width}: the whole Initiative box rolls, and the roll says what it's for`, async ({ browser }) => {
    const page = await at(browser, width);
    await sheet(page, "The Fighter");
    const box = page.getByRole("button", { name: "Initiative +2. Roll initiative" });
    expect((await box.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await box.click({ position: { x: 5, y: 5 } });
    await expect(page.locator(".cf-peek")).toContainText(/Initiative.*\+ 2 = \d+.*Highest goes first/);
  });

  test(`${width}: search finds Rest, Level Up, Inspiration and XP at the top`, async ({ browser }) => {
    const page = await at(browser, width);
    await sheet(page, "The Fighter");
    for (const [words, name, sel] of [["rest", "Rest", ".cf-rest"], ["level up", "Level Up", ".cf-lvup"], ["inspiration", "Inspiration", ".cf-insp"], ["xp", "XP", ".cf-lvline"]]) {
      await page.locator(".cf-find input").fill(words);
      await page.locator(".cf-hits button").filter({ has: page.getByText(name, { exact: true }) }).first().click();
      await expect(page.locator(".cf-hits")).toHaveCount(0);
      // In sight, and not behind the hit points that stay at the top.
      await expect.poll(() => page.locator(sel).evaluate((e) => {
        const r = e.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !!hit && (e.contains(hit) || hit.contains(e));
      }), { message: name }).toBe(true);
    }
  });
}

test("the top fits at every width, and everything you tap is at least 44px high", async ({ browser }) => {
  test.setTimeout(120_000);
  for (const width of [320, 345, 360, 390, 1000, 1280]) {
    const page = await at(browser, width);
    for (const patch of [
      { name: "Bartholomew Thistlewood-Underhill", level: 17, xp: 240000, play: { conditions: ["poisoned", "prone", "restrained"], exhaustion: 2, inspiration: true } },
      { name: "Bartholomew Thistlewood-Underhill", level: 17, xp: 265000, play: { hp: 0 } },
      { levelling: "milestone", level: 20 }, { levelling: "milestone", level: 17 },
    ]) {
      await sheet(page, "The Fighter", patch);
      const bad = await page.evaluate(() => {
        const out = [], root = document.documentElement;
        if (root.scrollWidth > innerWidth) out.push(`page ${root.scrollWidth}`);
        const side = document.querySelector(".cf-page.l"), max = side ? side.getBoundingClientRect().right : innerWidth;
        const all = [...document.querySelectorAll(".cf-lvline, .cf-lvline > *, .cf-insp, .cf-rest .btn, .cf-vit > *")];
        for (const e of all) {
          const r = e.getBoundingClientRect(), n = e.className || e.textContent;
          if (r.right > max + 0.5 || r.left < 0) out.push(`${n} runs off`);
          if (e.matches("button") && r.height < 44) out.push(`${n} is ${r.height} high`);
        }
        const tap = all.filter((e) => e.matches("button"));
        for (const e of tap) for (const f of tap) {
          const a = e.getBoundingClientRect(), b = f.getBoundingClientRect();
          if (e !== f && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push(`${e.className} covers ${f.className}`);
        }
        const vit = [...document.querySelectorAll(".cf-vit > *")].map((e) => Math.round(e.getBoundingClientRect().top));
        if (new Set(vit).size > 1) out.push("the numbers wrap");
        return out;
      });
      expect(bad, `${width} ${JSON.stringify(patch)}`).toEqual([]);
    }
    await page.context().close();
  }
});

for (const colorScheme of ["light", "dark"])
  test(`the top is readable in ${colorScheme}`, async ({ browser }) => {
    for (const viewport of [{ width: 390, height: 800 }, { width: 1280, height: 900 }]) {
      const page = await (await browser.newContext({ viewport, colorScheme })).newPage();
      for (const patch of [{ xp: 100 }, { xp: 300, play: { inspiration: true } }, { levelling: "milestone" }]) {
        await sheet(page, "The Fighter", patch);
        await page.locator(".cf-insp").click();
        expect(await contrastFailures(page)).toEqual([]);
      }
    }
  });

test("an explanation shows whole: nothing covers it or cuts it off", async ({ browser }) => {
  test.setTimeout(120_000);
  for (const width of [1000, 1280, 390]) {
    const page = await at(browser, width);
    await sheet(page, "The Wizard", { level: 5 });
    await view(page, "Spells");
    const names = page.locator("#sec-spells .spell-name .term-btn");
    for (const [what, el] of [["the first spell", names.first()], ["the last spell", names.last()], ["Armor", page.locator(".cf-vit .term-btn").first()], ["the save DC", page.locator("#sec-spells .cf-castrow .val-btn").first()]]) {
      await el.scrollIntoViewIfNeeded();
      await el.click();
      const tip = page.locator(".tip:visible");
      await expect(tip, `${width} ${what}`).toHaveCount(1);
      // Its text loads later; ask until it has settled.
      await expect.poll(() => tip.evaluate((t) => {
        const r = t.getBoundingClientRect();
        if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) return "off the screen";
        for (const x of [r.left + 9, r.left + r.width / 2, r.right - 9]) for (const y of [r.top + 9, r.top + r.height / 2, r.bottom - 9]) if (!t.contains(document.elementFromPoint(x, y))) return "covered or cut off";
        return "whole";
      }), { message: `${width} ${what}` }).toBe("whole");
      await expect(tip).not.toContainText("¶");
      await page.evaluate(() => document.activeElement.blur());
      await page.mouse.move(0, 0);
      await expect(tip).toHaveCount(0);
    }
  }
});
