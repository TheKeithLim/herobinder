// New spells, skills and feats that another choice unlocks send the player to pick them.
import { test, expect } from "@playwright/test";
import { trackErrors, startHero, go, CHARS } from "./helpers.mjs";

async function patchHero(page, id, patch) {
  await page.evaluate(
    ([k, id, patch]) => {
      const cs = JSON.parse(localStorage.getItem(k));
      Object.assign(
        cs.find((x) => x.id === id),
        patch,
      );
      localStorage.setItem(k, JSON.stringify(cs));
    },
    [CHARS, id, patch],
  );
  await page.reload();
}

async function levelUp(page) {
  await page.getByRole("button", { name: /^(Level Up$|Ready for level)/ }).first().click();
  await page.locator(".modal .btn.primary", { hasText: /^Level up:/ }).click();
}

test.use({ viewport: { width: 1280, height: 900 } });

test("levelling up a wizard goes on to Choose spells", async ({ page }) => {
  const errors = trackErrors(page);
  const id = await startHero(page, "The Wizard");
  await go(page, `#/sheet/${id}`);
  await levelUp(page);
  const modal = page.locator(".modal");
  await expect(modal.locator(".cf-newpicks")).toContainText("Spellbook: add 2 more spells");
  await expect(modal).not.toContainText("No new choices this level");
  await modal.getByRole("button", { name: "Next: choose spells →" }).click();
  await expect(page).toHaveURL(new RegExp(`#/build/${id}/spells$`));
  await expect(page.locator(".modal")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a level with nothing new to pick just says Done", async ({ page }) => {
  const id = await startHero(page, "The Fighter");
  await go(page, `#/sheet/${id}`);
  await levelUp(page);
  const modal = page.locator(".modal");
  await expect(modal.getByRole("button", { name: "Done" })).toBeVisible();
  await expect(modal.getByRole("button", { name: /Next: choose/ })).toHaveCount(0);
});

test("taking Pact of the Tome while levelling up leads to the new cantrips", async ({ page }) => {
  const id = await startHero(page, "The Wizard");
  await patchHero(page, id, { classId: "warlock", subclassId: "fiend", level: 2 });
  await go(page, `#/sheet/${id}`);
  await levelUp(page);
  const modal = page.locator(".modal");
  await modal.getByText("Pact of the Tome").first().click();
  await expect(modal.locator(".cf-newpicks")).toContainText("Cantrips: choose");
  await modal.getByRole("button", { name: "Next: choose spells →" }).click();
  await expect(page).toHaveURL(new RegExp(`#/build/${id}/spells$`));
});

test("builder: picking Pact of the Tome shows that more cantrips are waiting", async ({ page }) => {
  const id = await startHero(page, "The Wizard");
  await patchHero(page, id, { classId: "warlock", subclassId: "fiend", level: 3 });
  await go(page, `#/build/${id}/skills`);
  const cantrips = page.locator(".cf-frow > button", { hasText: "Cantrips" });
  await expect(cantrips).toContainText("of 2");
  await page.locator('#choice-warlock-pact-boon input[aria-label="Pact of the Tome"]').check({ force: true });
  await expect(cantrips).toContainText("of 5");
  await expect(page.locator(".cf-left")).toContainText("Cantrips: choose");
});

test("builder: a higher level says which picks are new, and where", async ({ page }) => {
  const id = await startHero(page, "The Wizard");
  await go(page, `#/build/${id}/class`);
  await expect(page.locator(".cf-newpicks")).toHaveCount(0);
  await page.getByRole("button", { name: "Start Higher" }).click();
  await page.getByRole("combobox", { name: "Level", exact: true }).selectOption("2");
  const banner = page.locator(".cf-newpicks");
  await expect(banner).toContainText("Spellbook: add 2 more spells");
  await banner.getByRole("button", { name: "Go to Training" }).click();
  await expect(page).toHaveURL(new RegExp(`#/build/${id}/spells$`));
  await expect(page.locator(".cf-frow > button[aria-expanded=true]")).toHaveText(/^Spellbook/);
});

test("a feat's own skill picks stay in place: no banner, no detour", async ({ page }) => {
  const id = await startHero(page, "The Fighter");
  await patchHero(page, id, { level: 3 });
  await go(page, `#/sheet/${id}`);
  await levelUp(page);
  const modal = page.locator(".modal");
  await modal.getByRole("radio", { name: /feat/i }).click();
  await modal.locator("button", { hasText: /^Skilled/ }).first().click();
  await expect(modal).toContainText("Skilled: three skills");
  await expect(modal.getByRole("button", { name: /Next: choose/ })).toHaveCount(0);
});
