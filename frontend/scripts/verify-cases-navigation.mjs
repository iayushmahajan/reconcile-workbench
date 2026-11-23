// Production frontend with synthetic, intercepted GETs only. Never uses a backend.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {mkdtemp, readFile, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import {chromium, expect} from "@playwright/test";
const root = resolve(import.meta.dirname, "../..");
const phase = process.argv[2] || "after";
assert(["before", "after"].includes(phase));
const output = process.argv[3] || await mkdtemp(join(tmpdir(), "reconcile-ui-3-"));
const probe = createServer(); await new Promise(done => probe.listen(0, "127.0.0.1", done));
const port = probe.address().port; await new Promise(done => probe.close(done));
const origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {cwd: join(root, "frontend"), stdio: "ignore"});
const fixture = JSON.parse(await readFile(new URL("./fixtures/investigation.json", import.meta.url), "utf8"));
const fields = ["sched_dep_time", "act_dep_time", "sched_arr_time", "act_arr_time"];
const rows = Array.from({length: 31}, (_, i) => ({...fixture, discrepancy_id: i ? `synthetic-case-${i}` : fixture.discrepancy_id, flight: `ZZ-${1000 + i}-AAA-BBB`, field: fields[i % 4], candidate_count: 2, requires_attention: i % 4 !== 3,
  flags: Object.fromEntries(Object.keys(fixture.flags).map(key => [key, key === "confirmed_conflict" && i % 4 === 0 || key === "has_missing" && i % 4 === 1 || key === "has_unsupported" && i % 4 === 2]))}));
const job = {id: 7, job_kind: "raha_flights_v1", contract_version: 1, status: "completed", filename_original: "source-reports.csv", observation_count: 37};
const requests = [], errors = [], unexpected = [], checks = [];
let browser, mode = "populated", release;
try {
  browser = await chromium.launch({headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? {executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH} : {})});
  const context = await browser.newContext();
  await context.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.pathname.startsWith("/api/")) {
      requests.push(`${req.method()} ${url.pathname}${url.search}`);
      if (req.method() !== "GET") {unexpected.push(req.url()); return route.abort();}
      if (url.pathname === "/api/v1/flights/jobs/7") return route.fulfill({json: job});
      if (url.pathname.endsWith("/discrepancies")) {
        if (mode === "loading") await new Promise(done => {release = done;});
        if (mode === "error") return route.fulfill({status: 503, json: {detail: "Synthetic case projection unavailable."}});
        const kind = url.searchParams.get("kind"), field = url.searchParams.get("field"), page = Number(url.searchParams.get("page")), size = Number(url.searchParams.get("page_size"));
        const selected = mode === "empty" ? [] : rows.filter(row => (!field || row.field === field) && (kind === "all" || kind === "attention" && row.requires_attention || kind === "conflict" && row.flags.confirmed_conflict || kind === "missing" && row.flags.has_missing || kind === "uncertain" && row.flags.has_unsupported));
        return route.fulfill({json: {job_id: 7, total: selected.length, page, page_size: size, discrepancies: selected.slice((page - 1) * size, page * size), ungroupable_observation_count: 0}});
      }
      const id = url.pathname.split("/discrepancies/")[1]?.split("/")[0], item = rows.find(row => row.discrepancy_id === id);
      if (item) {
        if (url.pathname.endsWith("/investigations")) return route.fulfill({json: {status: "not_requested", investigation: null}});
        if (url.pathname.endsWith("/review/history")) return route.fulfill({json: {events: [], total: 0, page: 1, page_size: 5}});
        if (url.pathname.endsWith("/review")) return route.fulfill({json: {job_id: 7, discrepancy_id: id, evidence_digest: fixture.evidence_digest, state: "unreviewed", stale: false, revision: 0, decision: null, resolution: null, reviewer_identity_verified: false}});
        return route.fulfill({json: {...fixture, discrepancy_id: id, flight: item.flight, field: item.field}});
      }
      unexpected.push(req.url()); return route.abort();
    }
    if (url.origin !== origin) {unexpected.push(req.url()); return route.abort();}
    return route.continue();
  });
  const page = await context.newPage(); page.on("pageerror", error => errors.push(error.message));
  for (let attempt = 0; attempt < 50; attempt++) {try {await page.goto(origin); break;} catch (error) {if (attempt === 49) throw error; await new Promise(done => setTimeout(done, 100));}}
  const sizes = phase === "before" ? [[1440, 900], [390, 844]] : [[1280, 720], [1440, 900], [1920, 1080], [390, 844], [320, 844]];
  for (const [width, height] of sizes) {
    await page.setViewportSize({width, height});
    for (const [name, path] of [["landing", "/investigate"], ["cases", "/investigate?dataset=7&view=table&kind=all&keep=yes"]]) {
      await page.goto(origin + path);
      if (name === "cases") await expect(page.getByRole("table", {name: "Cases"})).toBeVisible();
      else await expect(page.getByLabel("Flights import number")).toBeVisible();
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} ${width} overflow`);
      if (phase === "after" && name === "landing") assert(await page.locator(".investigate-open button").evaluateAll(buttons => buttons.every(button => button.scrollWidth <= button.clientWidth && button.getBoundingClientRect().right <= button.closest("section").getBoundingClientRect().right)), "Landing action must remain fully visible");
      await page.screenshot({path: join(output, `${phase}-${name}-${width}.png`), fullPage: true, animations: "disabled"});
      checks.push({name, width, height, overflow: false});
    }
  }
  if (phase === "after") {
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto(origin + "/investigate?dataset=7&view=table&kind=all&keep=yes");
    await expect(page.getByRole("table", {name: "Cases"})).toBeVisible();
    await page.getByRole("button", {name: "Next cases"}).click(); await expect(page.getByText("Page 2 · 31 matching cases")).toBeVisible();
    const link = page.getByRole("table", {name: "Cases"}).getByRole("link").first(), href = await link.getAttribute("href");
    assert(href.includes("page=2") && href.includes("keep=yes"));
    await link.focus(); await page.keyboard.press("Enter"); await expect(page.getByRole("heading", {name: "Compare reported values"})).toBeVisible();
    expect(await page.locator(".focused-case").evaluate(e => getComputedStyle(e).backgroundColor)).toBe("rgb(227, 234, 225)");
    await page.goBack(); await expect(page.getByText("Page 2 · 31 matching cases")).toBeVisible(); await page.goForward(); await expect(page).toHaveURL(/discrepancy=synthetic-case-15/);
    await page.goto(origin + href); await expect(page.getByRole("heading", {name: "Compare reported values"})).toBeVisible();
    await page.getByRole("link", {name: "Back to cases", exact: true}).click(); await expect(page.getByText("Page 2 · 31 matching cases")).toBeVisible();
    await page.getByRole("combobox", {name: "Finding", exact: true}).selectOption("conflict"); await expect(page).toHaveURL(/kind=conflict/); assert(!new URL(page.url()).searchParams.has("page"));
    await expect(page.getByText("Page 1 · 8 matching cases")).toBeVisible();
    await page.screenshot({path: join(output, "after-filtered-cases-1440.png"), fullPage: true});
    await page.getByRole("combobox", {name: "Time field", exact: true}).selectOption("act_arr_time"); await expect(page.getByText(/No cases match these filters/)).toBeVisible();
    await page.screenshot({path: join(output, "after-empty-1440.png"), fullPage: true});
    mode = "error"; await page.goto(origin + "/investigate?dataset=7&view=table"); await expect(page.getByRole("alert")).toContainText("Synthetic case projection unavailable.");
    await page.screenshot({path: join(output, "after-error-1440.png"), fullPage: true}); mode = "populated"; await page.getByRole("button", {name: "Retry cases"}).click(); await expect(page.getByRole("table", {name: "Cases"})).toBeVisible();
    mode = "loading"; await page.goto(origin + "/investigate?dataset=7&view=table"); await expect(page.getByText("Loading cases…")).toBeVisible();
    await page.screenshot({path: join(output, "after-loading-1440.png"), fullPage: true}); mode = "populated"; release(); await expect(page.getByRole("table", {name: "Cases"})).toBeVisible();
    await page.goto(origin + "/investigate"); const count = requests.length;
    await page.getByRole("button", {name: "Open investigation workspace"}).click(); await expect(page.getByRole("alert")).toContainText("valid positive"); assert.equal(requests.length, count);
    await page.getByLabel("Flights import number").fill("7"); await page.getByLabel("Flights import number").press("Enter"); await expect(page.getByRole("heading", {name: "Flights dataset", exact: true})).toBeVisible();
    await page.setViewportSize({width: 320, height: 844}); await page.goto(origin + "/investigate?dataset=7&view=table&kind=all");
    await page.getByRole("combobox", {name: "Finding", exact: true}).selectOption("uncertain"); await expect(page.getByText("Page 1 · 8 matching cases")).toBeVisible();
    await page.screenshot({path: join(output, "after-filtered-cases-320.png"), fullPage: true});
  }
  assert.deepEqual(errors, []); assert.deepEqual(unexpected, []);
  const report = {phase, output, checks, requests, errors, unexpected, liveBackend: false}; await writeFile(join(output, `${phase}-checks.json`), JSON.stringify(report, null, 2)); console.log(JSON.stringify({phase, output, checks: checks.length, errors, unexpected}));
} catch (error) {
  const page = browser?.contexts()[0]?.pages()[0];
  if (page) {
    await writeFile(join(output, "failure.txt"), `${page.url()}\n${await page.locator("body").innerText()}\n${await page.locator("main").ariaSnapshot()}`);
    console.error(await page.getByRole("combobox").count(), page.url());
  }
  throw error;
} finally {release?.(); await browser?.close(); server.kill("SIGTERM");}
