// Shared-shell screenshots and keyboard checks; synthetic GETs only, no backend.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {mkdir, mkdtemp, readFile, writeFile} from "node:fs/promises";
import {resolve, join} from "node:path";
import {tmpdir} from "node:os";
import {chromium, expect} from "@playwright/test";
const phase = process.argv[2] ?? "after";
assert(["before", "after"].includes(phase));
const root = resolve(import.meta.dirname, "../..");
const output = process.argv[3] ? resolve(process.argv[3]) : await mkdtemp(join(tmpdir(), "reconcile-shared-shell-"));
await mkdir(output, {recursive: true});
const fixture = JSON.parse(await readFile(new URL("./fixtures/investigation.json", import.meta.url), "utf8"));
const summaries = ["sched_dep_time", "act_dep_time", "sched_arr_time", "act_arr_time"].map((field, index) => ({...fixture, field, discrepancy_id: index ? `synthetic-field-${index}` : fixture.discrepancy_id, candidate_count: fixture.candidates.length}));
const job = {id: 7, job_kind: "raha_flights_v1", contract_version: 1, status: "completed", filename_original: "source-reports.csv", filename_input_saved: "synthetic.csv", input_sha256: "a".repeat(64), file_size: 160, created_at: "2026-01-01", processed_at: "2026-01-01", attempts: 1, duration_ms: 15, observation_count: 7, observations_available: true, issues: [], error_message: null, reconciliation_readiness: {status: "ready", reason: null, message: null}};
const routes = [["home", "/"], ["datasets", "/datasets"], ["overview", "/investigate?dataset=7"], ["cases", "/investigate?dataset=7&view=table&kind=all"], ["investigation", `/investigate?dataset=7&view=case&kind=all&discrepancy=${fixture.discrepancy_id}`], ["history", "/history"]];
const probe = createServer(); await new Promise(done => probe.listen(0, "127.0.0.1", done));
const port = probe.address().port; await new Promise(done => probe.close(done));
const origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {cwd: join(root, "frontend"), stdio: "ignore"});
const errors = [], unexpected = [], measurements = [];
let browser;
function contrast(a, b) {
  const luminance = color => color.match(/[\d.]+/g).slice(0, 3).map(Number).map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
  const x = luminance(a), y = luminance(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
}
try {
  browser = await chromium.launch({headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? {executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH} : {})});
  const context = await browser.newContext({reducedMotion: "reduce"});
  await context.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    if (path.startsWith("/api/")) {
      if (req.method() !== "GET") {unexpected.push(`${req.method()} ${path}`); return route.abort();}
      if (path === "/api/v1/flights/jobs") return route.fulfill({json: {jobs: [job], total: 1, page: 1, page_size: 15}});
      if (path === "/api/v1/flights/jobs/7") return route.fulfill({json: job});
      if (path === "/api/v1/flights/jobs/7/discrepancies") return route.fulfill({json: {job_id: 7, total: 4, page: Number(url.searchParams.get("page")), page_size: Number(url.searchParams.get("page_size")), discrepancies: summaries.slice(0, Number(url.searchParams.get("page_size"))), ungroupable_observation_count: 0}});
      const detail = `/api/v1/flights/jobs/7/discrepancies/${fixture.discrepancy_id}`;
      if (path === detail) return route.fulfill({json: fixture});
      if (path === `${detail}/investigations`) return route.fulfill({json: {status: "not_requested", investigation: null}});
      if (path === `${detail}/review`) return route.fulfill({json: {job_id: 7, discrepancy_id: fixture.discrepancy_id, evidence_digest: fixture.evidence_digest, state: "unreviewed", stale: false, revision: 0, decision: null, resolution: null, reviewer_identity_verified: false}});
      if (path === `${detail}/review/history`) return route.fulfill({json: {events: [], total: 0, page: 1, page_size: 5}});
      unexpected.push(`${req.method()} ${path}`); return route.abort();
    }
    if (url.origin !== origin) {unexpected.push(req.url()); return route.abort();}
    return route.continue();
  });
  const page = await context.newPage(); page.on("pageerror", error => errors.push(error.message));
  for (let attempt = 0; attempt < 50; attempt++) {try {await page.goto(origin); break;} catch (error) {if (attempt === 49) throw error; await new Promise(done => setTimeout(done, 100));}}
  for (const width of [1440, 390, ...(phase === "after" ? [768, 320] : [])]) {
    await page.setViewportSize({width, height: width < 768 ? 844 : 900});
    let reference;
    for (const [name, path] of routes) {
      await page.goto(origin + path);
      await expect(page.locator("main h1")).toBeVisible();
      if (name === "overview") await expect(page.locator(".overview-issues dd").first()).toHaveText("4");
      if (name === "cases") await expect(page.getByRole("table", {name: "Cases"})).toBeVisible();
      if (name === "investigation") await expect(page.getByRole("heading", {name: "Compare reported values"})).toBeVisible();
      if (name === "history") await expect(page.getByRole("button", {name: "#7 · source-reports.csv"})).toBeVisible();
      // Compare normal navigation styles, independent of the previous viewport pointer position.
      await page.mouse.move(0, 0);
      await page.evaluate(async () => {await document.fonts.ready; await Promise.all([...document.querySelectorAll("header img")].map(img => img.decode()));});
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} ${width}: document overflow`);
      const shell = await page.evaluate(() => {
        const header = document.querySelector("header.site-header"), nav = header.querySelector(".nav-link:not([aria-current])"), brand = header.querySelector(".brand-name > span");
        const h = getComputedStyle(header), n = getComputedStyle(nav), b = getComputedStyle(brand), s = getComputedStyle(document.querySelector("main").parentElement);
        return {background: h.backgroundColor, radius: h.borderRadius, left: header.getBoundingClientRect().left, padding: h.padding, height: header.getBoundingClientRect().height, font: n.fontSize, nav: n.color, brand: b.color, canvas: s.backgroundColor, canvasText: s.color, canvasMuted: `rgb(${s.getPropertyValue("--muted").trim().replaceAll(" ", ", ")})`, family: s.fontFamily};
      });
      measurements.push({name, width, ...shell, navContrast: contrast(shell.nav, shell.background), brandContrast: contrast(shell.brand, shell.background)});
      if (phase === "after") {
        if (reference) assert.deepEqual(shell, reference, `${name} ${width}: inconsistent shell`); else reference = shell;
        assert(contrast(shell.nav, shell.background) >= 4.5, `${name}: nav contrast`);
        assert(contrast(shell.brand, shell.background) >= 4.5, `${name}: brand caption contrast`);
        assert(contrast(shell.canvasText, shell.canvas) >= 4.5 && contrast(shell.canvasMuted, shell.canvas) >= 4.5, `${name}: canvas text contrast`);
        const nav = page.locator(".desktop-navigation");
        await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
        if (width >= 768) {
          await page.getByRole("link", {name: "Skip to content"}).focus();
          await expect(page.getByRole("link", {name: "Skip to content"})).toBeFocused();
          await page.keyboard.press("Tab"); await expect(page.getByRole("link", {name: "Reconcile Workbench home"})).toBeFocused();
          const focus = await page.locator(":focus").evaluate(el => ({width: getComputedStyle(el).outlineWidth, style: getComputedStyle(el).outlineStyle, color: getComputedStyle(el).outlineColor}));
          assert(parseFloat(focus.width) >= 2 && focus.style !== "none"); assert(contrast(focus.color, shell.background) >= 3);
          if (name === "home" && width === 1440) await page.screenshot({path: join(output, "after-focus-1440.png"), animations: "disabled"});
          await page.locator(":focus").evaluate(el => el.blur());
        }
      }
      await page.evaluate(() => {document.activeElement?.blur(); window.scrollTo(0, 0);});
      await page.evaluate(() => new Promise(requestAnimationFrame));
      if ([1440, 390].includes(width)) await page.screenshot({path: join(output, `${phase}-${name}-${width}.png`), fullPage: true, animations: "disabled"});
      if (width < 768) {
        await page.getByRole("button", {name: "Open navigation"}).click();
        const menu = page.getByRole("dialog", {name: "Navigation"}); await expect(menu).toBeVisible();
        await expect(menu.getByRole("button", {name: "Close navigation"})).toBeFocused();
        if (name === "home" && width === 390) await page.screenshot({path: join(output, `${phase}-navigation-390.png`), animations: "disabled"});
        if (phase === "after") {
          const menuStyle = await menu.evaluate(el => ({color: getComputedStyle(el).color, background: getComputedStyle(el).backgroundColor}));
          assert(contrast(menuStyle.color, menuStyle.background) >= 4.5);
          await expect(menu.locator('[aria-current="page"]')).toHaveCount(1);
          for (const link of await menu.getByRole("link").all()) {
            const colors = await link.evaluate(el => ({color: getComputedStyle(el).color, background: getComputedStyle(el).backgroundColor}));
            assert(contrast(colors.color, colors.background === "rgba(0, 0, 0, 0)" ? menuStyle.background : colors.background) >= 4.5, "Mobile navigation link contrast");
          }
          await page.keyboard.press("Shift+Tab"); await expect(menu.getByRole("link", {name: "History"})).toBeFocused();
        }
        await page.keyboard.press("Escape"); await expect(menu).toHaveCount(0); await expect(page.getByRole("button", {name: "Open navigation"})).toBeFocused();
      }
    }
  }
  assert.deepEqual(errors, []); assert.deepEqual(unexpected, []);
  await writeFile(join(output, `${phase}-checks.json`), JSON.stringify({phase, liveBackend: false, measurements, errors, unexpected}, null, 2));
  console.log(JSON.stringify({phase, output, routes: measurements.length, errors, unexpected}));
} finally {await browser?.close(); server.kill("SIGTERM");}
