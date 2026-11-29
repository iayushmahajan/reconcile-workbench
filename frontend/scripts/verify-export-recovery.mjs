// Run after `pnpm --dir frontend build`. Built frontend + intercepted synthetic
// APIs only: no backend, Docker, uploads, reviews or real export files.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { chromium, expect } from "@playwright/test";

const dist = resolve(import.meta.dirname, "../dist");
const output = await mkdtemp(join(tmpdir(), "reconcile-export-recovery-"));
const server = createServer(async (req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  const file = resolve(dist, `.${pathname}`);
  if (!file.startsWith(dist + sep) && file !== dist) {res.writeHead(403).end(); return;}
  const asset = pathname.startsWith("/assets/") || pathname.startsWith("/brand/");
  try {
    const target = asset ? file : join(dist, "index.html");
    const mime = {".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2"};
    res.setHeader("Content-Type", asset ? mime[extname(target)] ?? "application/octet-stream" : "text/html");
    res.end(await readFile(target));
  } catch {res.writeHead(404).end();}
});
await new Promise(done => server.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${server.address().port}`;
const digest = `sha256:${"b".repeat(64)}`, changed = `sha256:${"9".repeat(64)}`;
const job = {id: 7, job_kind: "raha_flights_v1", reconciliation_readiness: {status: "ready", reason: null, message: null}, contract_version: 1, status: "completed", filename_original: "synthetic-export.csv", created_at: "2026-01-01", processed_at: "2026-01-01", observation_count: 7, file_size: 100, input_sha256: "a".repeat(64), attempts: 1, duration_ms: 1, issues: [], error_message: null};
const receipt = (id, body) => ({id, request_id: body.request_id, job_id: 7, snapshot_digest: body.expected_snapshot_digest, input_sha256: "a".repeat(64), policy_version: "flight_reviewed_export_v1", created_at: "2026-01-01", artifacts: Object.fromEntries(["reviewed", "exceptions", "provenance"].map(key => [key, {sha256: "d".repeat(64), bytes: 3}]))});
// Five newer records keep the uncertain request off the first bounded page.
const newer = Array.from({length: 5}, (_, i) => receipt(String(i + 10).padStart(32, "0"), {request_id: `synthetic-newer-${i}`, expected_snapshot_digest: digest}));
const created = new Map(), posts = [], errors = [], unexpected = [];
let browser, releaseFirst;
try {
  browser = await chromium.launch({headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? {executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH} : {})});
  const context = await browser.newContext({viewport: {width: 1440, height: 900}});
  await context.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.pathname.startsWith("/api/v1/")) {
      if (url.pathname === "/api/v1/flights/jobs") return route.fulfill({json: {jobs: [job], total: 1, page: 1, page_size: 15}});
      if (url.pathname.endsWith("/snapshot")) return route.fulfill({json: {job_id: 7, snapshot_digest: posts.length ? changed : digest, field_count: 4, ungroupable_observation_count: 0}});
      if (url.pathname === "/api/v1/flights/jobs/7/exports") {
        if (req.method() === "POST") {
          const body = req.postDataJSON(); posts.push(req.postData());
          if (!created.has(body.request_id)) created.set(body.request_id, receipt(String(created.size + 1).padStart(32, "0"), body));
          if (posts.length === 1) {await new Promise(done => {releaseFirst = done;}); return route.abort("failed").catch(() => {});}
          return route.fulfill({json: created.get(body.request_id)});
        }
        const page = Number(url.searchParams.get("page"));
        const rows = [...newer, ...created.values()];
        return route.fulfill({json: {exports: rows.slice((page - 1) * 5, page * 5), total: rows.length, page, page_size: 5}});
      }
      if (url.pathname.endsWith("/discrepancies") && req.method() === "GET") return route.fulfill({json: {job_id: 7, discrepancies: [], total: 0, page: 1, page_size: 15, ungroupable_observation_count: 0}});
      if (url.pathname === "/api/v1/flights/jobs/7" && req.method() === "GET") return route.fulfill({json: job});
      unexpected.push(`${req.method()} ${url.pathname}`); return route.abort();
    }
    if (url.origin === origin && req.method() === "GET") return route.continue();
    unexpected.push(req.url()); return route.abort();
  });
  const page = await context.newPage(); page.on("pageerror", error => errors.push(error.message));
  let unloadWarnings = 0;
  page.on("dialog", async dialog => {assert.equal(dialog.type(), "beforeunload"); unloadWarnings++; await dialog.accept();});
  const saved = () => page.evaluate(() => {
    const key = Object.keys(sessionStorage).find(value => value.startsWith("reconcile:pending-export:v1:") && value.endsWith(":7"));
    return key ? JSON.parse(sessionStorage.getItem(key)) : null;
  });
  await page.goto(`${origin}/history?dataset=7`);
  await expect(page.getByText(/Current snapshot: 4 fields/)).toBeVisible();
  await page.getByRole("checkbox", {name: /I understand/}).check();
  await page.getByRole("button", {name: "Create frozen export", exact: true}).click();
  await expect.poll(() => posts.length).toBe(1);
  const original = JSON.parse(posts[0]); assert.deepEqual(await saved(), original);
  await page.getByRole("navigation", {name: "Primary", exact: true}).getByRole("link", {name: "Home", exact: true}).click();
  releaseFirst();
  await page.getByRole("navigation", {name: "Primary", exact: true}).getByRole("link", {name: "History", exact: true}).click();
  await expect(page.getByRole("button", {name: "Retry exact export request"})).toBeVisible();
  assert.equal(posts.length, 1); assert.deepEqual(await saved(), original);
  await page.goBack(); await expect(page).toHaveURL(origin + "/"); await page.goForward();
  await expect(page.getByRole("button", {name: "Retry exact export request"})).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", {name: "Retry exact export request"})).toBeVisible();
  assert.deepEqual(await saved(), original); assert.equal(posts.length, 1);
  await page.screenshot({path: join(output, "recovered-after-reload.png"), fullPage: true});
  await page.getByRole("button", {name: "Retry exact export request"}).click();
  await expect(page.getByText(/server recorded a frozen export/)).toBeVisible();
  assert.equal(posts[1], posts[0]); assert.equal(created.size, 1); assert.equal(await saved(), null);
  const warningsBeforeResolvedReload = unloadWarnings;
  await page.reload(); await expect(page.getByText(/Current snapshot: 4 fields/)).toBeVisible();
  assert.equal(unloadWarnings, warningsBeforeResolvedReload); assert.equal(posts.length, 2);
  await page.getByRole("checkbox", {name: /I understand/}).check();
  await page.getByRole("button", {name: "Create frozen export", exact: true}).click();
  await expect(page.getByText(/server recorded a frozen export/)).toBeVisible();
  assert.equal(created.size, 2); assert.notEqual(JSON.parse(posts[2]).request_id, original.request_id);
  assert.equal(JSON.parse(posts[2]).expected_snapshot_digest, changed); assert.equal(await saved(), null);
  assert.deepEqual(unexpected, []); assert.deepEqual(errors, []);
  const report = {passed: true, pendingNavigation: true, backForward: true, reloadRecovered: true, exactReplay: true, authoritativeCleanup: true, genuinelyNewExport: true, syntheticPostAttempts: posts.length, syntheticExportsCreated: created.size, unloadWarnings, liveBackend: false, errors};
  await writeFile(join(output, "checks.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({...report, evidence: output}));
} catch (error) {
  const page = browser?.contexts()[0]?.pages()[0];
  const text = page ? await page.locator("body").innerText() : "No page";
  await writeFile(join(output, "failure.json"), JSON.stringify({errors, unexpected, text}, null, 2));
  console.error(JSON.stringify({evidence: output, errors, unexpected, text: text.slice(0, 1600)}));
  throw error;
} finally {
  releaseFirst?.();
  if (browser) await browser.close();
  await new Promise(done => server.close(done));
}
