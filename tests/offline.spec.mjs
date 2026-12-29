// The offline cache: works with no network, and offers a reload after a deploy.
import { test, expect } from "@playwright/test";
import { cp, mkdtemp, appendFile, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "./serve.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = ["index.html", "app.js", "cloud-config.js", "app.css", "boot.js", "srd.json", "own-text.json", "sw.js", "manifest.webmanifest", "icon-192.png", "icon-512.png", "fonts", "img"];

let dir, server, url;
test.beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "cf-site-"));
  for (const f of SITE) await cp(path.join(ROOT, f), path.join(dir, f), { recursive: true });
  server = await serve(dir);
  url = `http://127.0.0.1:${server.address().port}/`;
});
test.afterEach(async () => {
  server.close();
  await rm(dir, { recursive: true, force: true });
});

async function installed(page) {
  await page.goto(url);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
}

test("the app opens with no network once it has been loaded", async ({ page, context }) => {
  await installed(page);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator(".cf-starter").first()).toBeVisible();
  await context.setOffline(false);
});

test("no update prompt when nothing changed", async ({ page }) => {
  await installed(page);
  await page.reload();
  await page.waitForTimeout(1500);
  await expect(page.locator("#cf-upd")).toHaveCount(0);
});

test("a changed file brings up the Reload prompt, and Reload loads it", async ({ page }) => {
  await installed(page);
  await appendFile(path.join(dir, "app.css"), "\n/* deploy-marker */\n");
  await page.reload();
  await expect(page.locator("#cf-upd")).toContainText("A new version of Herobinder is ready");
  await page.locator("#cf-upd").getByRole("button", { name: "Reload" }).click();
  await page.waitForLoadState();
  const css = await page.evaluate(() => fetch("app.css").then((r) => r.text()));
  expect(css).toContain("deploy-marker");
  await expect(page.locator("#cf-upd")).toHaveCount(0);
});

test("a change made while an earlier check is still running is found too", async ({ page }) => {
  await installed(page);
  // One slow file keeps the next check busy after it has read the old app.css.
  const [serveFile] = server.listeners("request");
  server.removeAllListeners("request");
  server.on("request", (q, r) => (q.url.endsWith("manifest.webmanifest") ? setTimeout(() => serveFile(q, r), 1200) : serveFile(q, r)));
  await page.waitForTimeout(500);
  await page.reload();
  await page.waitForTimeout(500);
  await appendFile(path.join(dir, "app.css"), "\n/* deploy-marker */\n");
  await page.reload();
  await expect(page.locator("#cf-upd")).toContainText("A new version of Herobinder is ready");
});

test("our own descriptions work offline, and an update replaces them", async ({ page, context }) => {
  await installed(page);
  const own = () => page.evaluate(() => fetch("own-text.json").then((r) => r.json())).then((d) => d.feat.alert[0]);
  await context.setOffline(true);
  await page.reload();
  expect(await own()).toContain("5");
  await context.setOffline(false);
  const f = path.join(dir, "own-text.json"), d = JSON.parse(await readFile(f, "utf8"));
  d.feat.alert[0] = "A corrected line.";
  await writeFile(f, JSON.stringify(d));
  await page.reload();
  await page.locator("#cf-upd").getByRole("button", { name: "Reload" }).click();
  await page.waitForLoadState();
  expect(await own()).toBe("A corrected line.");
});
