// Frontend-only Home checks. All APIs are intercepted; no backend or Docker.
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {mkdtemp, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {resolve, join} from "node:path";
import {chromium, expect} from "@playwright/test";

const root = resolve(import.meta.dirname, "../..");
const output = process.argv[2] || await mkdtemp(join(tmpdir(), "reconcile-home-"));
const probe = createServer();
await new Promise(done => probe.listen(0, "127.0.0.1", done));
const port = probe.address().port;
await new Promise(done => probe.close(done));
const origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {cwd: join(root, "frontend"), stdio: "ignore"});
const results = [], api = [], errors = [], unexpected = [];
let browser;
try {
  browser = await chromium.launch({headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? {executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH} : {})});
  const context = await browser.newContext();
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/api/")) {
      api.push(`${route.request().method()} ${url.pathname}`);
      return route.fulfill({status: 503, json: {detail: "Synthetic read-only verification state."}});
    }
    if (url.origin !== origin) {unexpected.push(url.origin); return route.abort();}
    return route.continue();
  });
  const page = await context.newPage(); page.on("pageerror", error => errors.push(error.message));
  for (let attempt = 0; attempt < 50; attempt++) {
    try {await page.goto(origin, {waitUntil: "networkidle"}); break;}
    catch (error) {if (attempt === 49) throw error; await new Promise(done => setTimeout(done, 100));}
  }
  for (const [width, height] of [[1440, 900], [1920, 1080], [1280, 720], [1200, 900], [390, 844], [320, 844]]) {
    await page.setViewportSize({width, height}); await page.goto(origin);
    await page.getByRole("heading", {level: 1}).waitFor();
    if (width !== 1200) await page.screenshot({path: join(output, `after-home-${width}.png`), fullPage: true, animations: "disabled"});
    const metrics = await page.evaluate(() => ({width: innerWidth, height: innerHeight, documentHeight: document.documentElement.scrollHeight, scrollWidth: document.documentElement.scrollWidth,
      navFont: getComputedStyle(document.querySelector(".desktop-navigation a")).fontSize, headlineFont: getComputedStyle(document.querySelector("h1")).fontSize}));
    expect(metrics.scrollWidth).toBeLessThanOrEqual(width);
    expect(await page.locator(".home-report").evaluateAll(reports => reports.every(report => report.scrollWidth <= report.clientWidth))).toBe(true);
    if (width >= 1280) {
      expect(metrics.documentHeight).toBeLessThanOrEqual(height);
      expect(await page.locator(".home-copy h1").evaluate(heading => [...heading.children].every(line => line.scrollWidth <= heading.parentElement.clientWidth))).toBe(true);
      expect(metrics.navFont).toBe(width >= 1800 ? "19px" : "18px");
    }
    expect(await page.locator("header").evaluate(element => getComputedStyle(element).backgroundColor)).toBe("rgb(246, 246, 242)");
    await expect(page.getByRole("link", {name: "Open workspace"})).toHaveAttribute("href", "/datasets");
    if (width < 768) {
      await page.getByRole("button", {name: "Open navigation"}).click(); await expect(page.getByRole("dialog")).toBeVisible();
      await page.keyboard.press("Escape"); await expect(page.getByRole("button", {name: "Open navigation"})).toBeFocused();
    }
    results.push(metrics);
  }
  await page.setViewportSize({width: 1440, height: 900}); await page.goto(origin);
  await page.keyboard.press("Tab"); await expect(page.getByRole("link", {name: "Skip to content"})).toBeFocused();
  await page.keyboard.press("Enter"); await expect(page.locator("main")).toBeFocused();
  await page.emulateMedia({reducedMotion: "reduce"});
  for (const selector of [".home-copy", ".home-comparison"]) expect(await page.locator(selector).evaluate(element => getComputedStyle(element).animationName)).toBe("none");
  await page.getByRole("link", {name: "Open workspace"}).click(); await expect(page).toHaveURL(/\/datasets$/);
  await expect(page.getByRole("heading", {level: 1})).toBeVisible(); await page.goBack();
  await expect(page.getByRole("heading", {name: "Clarity from conflicting data."})).toBeVisible();
  for (const route of ["/datasets", "/investigate", "/history"]) {
    await page.goto(origin + route);
    const styles = await page.locator("main").evaluate(element => ({color: getComputedStyle(element).color, width: document.querySelector(".workspace-container")?.getBoundingClientRect().width}));
    expect(styles.color).toBe(route === "/history" ? "rgb(227, 234, 225)" : "rgb(37, 51, 45)");
    expect(styles.width).toBe(route === "/history" ? 1280 : 1440);
    results.push({route, styles});
  }
  expect(api.every(request => request.startsWith("GET"))).toBe(true); expect(errors).toEqual([]); expect(unexpected).toEqual([]);
  const report = {passed: true, results, api, errors, unexpected, liveBackend: false, keyboard: true, reducedMotion: true};
  await writeFile(join(output, "after-checks.json"), JSON.stringify(report, null, 2)); console.log(JSON.stringify({output, ...report}));
} finally {await browser?.close(); server.kill("SIGTERM");}
