import { test, expect } from "@playwright/test";

test("without a Supabase project configured, nothing about sync shows", async ({ browser }) => {
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  await ctx.route("**/cloud-config.js", (r) =>
    r.fulfill({ contentType: "text/javascript", body: 'window.CF_CLOUD = { url: "", key: "" };' }),
  );
  const page = await ctx.newPage();
  await page.goto("./");
  await expect(page.locator(".cf-syncbar")).toHaveCount(0);
  await expect(page.locator(".cf-prof-btn")).toHaveCount(0);
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: /Profile/ })).toHaveCount(0);
});

test("with it configured, the home page offers profiles but contacts nothing until you pick one", async ({ page }) => {
  const calls = [];
  page.on("request", (r) => r.url().includes("supabase.co") && calls.push(r.url()));
  await page.goto("./");
  await expect(page.locator(".cf-keep")).toContainText("Keep Them Online Too");
  await expect(page.getByRole("banner").getByRole("button", { name: /^Profiles: none in use/ })).toBeVisible();
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Sign In to a Profile" })).toBeVisible();
  await page.waitForTimeout(1500);
  expect(calls).toEqual([]);
});
