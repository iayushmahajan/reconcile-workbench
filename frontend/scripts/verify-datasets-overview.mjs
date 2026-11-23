// Synthetic frontend-only verification. No backend, Docker or retained data.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {mkdtemp, readFile, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {resolve, join} from "node:path";
import {chromium, expect} from "@playwright/test";
const root = resolve(import.meta.dirname, "../..");
const phase = process.argv[2] || "after";
assert(["before", "after"].includes(phase));
const output = process.argv[3] || await mkdtemp(join(tmpdir(), "reconcile-ui-2-"));
const probe = createServer(); await new Promise(done => probe.listen(0, "127.0.0.1", done));
const port = probe.address().port; await new Promise(done => probe.close(done));
const origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {cwd: join(root, "frontend"), stdio: "ignore"});
const evidence = JSON.parse(await readFile(new URL("./fixtures/investigation.json", import.meta.url), "utf8"));
const job = {id: 7, job_kind: "raha_flights_v1", contract_version: 1, status: "completed", filename_original: "source-reports.csv", filename_input_saved: "owned.csv", input_sha256: "a".repeat(64), file_size: 160, created_at: "2026-01-01", processed_at: "2026-01-01", attempts: 1, duration_ms: 15, observation_count: 37, observations_available: true, issues: [], error_message: null};
const observation = {row_number: 2, tuple_id: "sample-1", src: "source-A", flight: "ZZ-1-AAA-BBB", sched_dep_time: "9:22 a.m.", act_dep_time: "", sched_arr_time: "Contact Airline", act_arr_time: "14:40", issues: []};
const csv = "tuple_id,src,flight,sched_dep_time,act_dep_time,sched_arr_time,act_arr_time\nsample-1,source-A,ZZ-1-AAA-BBB,9:22 a.m.,,Contact Airline,14:40";
const totals = {all: 24, attention: 19, conflict: 12, missing: 17, uncertain: 9};
const errors = [], unexpected = [], api = [], measurements = [];
let browser, uploadMode = "success", jobMode = "completed", delayed = false, summaryFailure = false, release, releaseUpload;
let holdUpload = false;
const inputContrast = [];
function contrast(first, second) {
  const luminance = color => {
    const channels = color.match(/[\d.]+/g).slice(0, 3).map(Number).map(value => value / 255)
      .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
    return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
  };
  const a = luminance(first), b = luminance(second);
  return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
}
async function checkInputBoundary(control, state, width) {
  const colors = await control.evaluate(element => {
    const style = getComputedStyle(element);
    let parent = element.parentElement;
    while (parent && getComputedStyle(parent).backgroundColor === "rgba(0, 0, 0, 0)") parent = parent.parentElement;
    return {border: style.borderTopColor, fill: style.backgroundColor, surrounding: getComputedStyle(parent).backgroundColor,
      outline: style.outlineColor, outlineWidth: style.outlineWidth, outlineStyle: style.outlineStyle};
  });
  const inside = contrast(colors.border, colors.fill), outside = contrast(colors.border, colors.surrounding);
  expect(inside).toBeGreaterThanOrEqual(3); expect(outside).toBeGreaterThanOrEqual(3);
  if (state === "focused") {
    expect(colors.outline).toBe("rgb(45, 98, 87)"); expect(colors.outlineWidth).toBe("2px"); expect(colors.outlineStyle).toBe("solid");
    expect(contrast(colors.outline, colors.surrounding)).toBeGreaterThanOrEqual(3);
  }
  inputContrast.push({state, width, ...colors, inside, outside});
}
try {
  browser = await chromium.launch({headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? {executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH} : {})});
  const context = await browser.newContext();
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.pathname.startsWith("/api/")) {
      api.push(`${request.method()} ${url.pathname}`);
      if (url.pathname === "/api/v1/flights/uploads" && request.method() === "POST") {
        assert(request.postDataBuffer().includes(Buffer.from(csv)));
        if (holdUpload) await new Promise(done => {releaseUpload = done;});
        return uploadMode === "error" ? route.fulfill({status: 422, json: {detail: {code: "invalid_header", message: "Synthetic fixture: CSV header rejected."}}}) : route.fulfill({status: 202, json: {job_id: 7, status: "queued", message: "Accepted"}});
      }
      if (request.method() !== "GET") {unexpected.push(request.url()); return route.abort();}
      if (delayed && /\/jobs\/7$/.test(url.pathname)) await new Promise(done => {release = done;});
      if (/\/jobs\/7$/.test(url.pathname)) return route.fulfill({json: {...job, status: jobMode, observations_available: jobMode === "completed"}});
      if (url.pathname.endsWith("/observations")) return route.fulfill({json: {job_id: 7, observations: [observation], page: Number(url.searchParams.get("page")), page_size: 25, total: 37}});
      if (url.pathname.endsWith("/discrepancies")) {
        const size = Number(url.searchParams.get("page_size"));
        if (summaryFailure && url.searchParams.get("kind") === "attention") return route.fulfill({status: 503, json: {detail: "Synthetic summary unavailable."}});
        return route.fulfill({json: {job_id: 7, total: size === 1 ? totals[url.searchParams.get("kind")] : 1, page: 1, page_size: size, discrepancies: [size === 1 ? {} : evidence], ungroupable_observation_count: 0}});
      }
      unexpected.push(request.url()); return route.abort();
    }
    if (url.origin !== origin) {unexpected.push(request.url()); return route.abort();}
    return route.continue();
  });
  const page = await context.newPage(); page.on("pageerror", error => errors.push(error.message));
  for (let attempt = 0; attempt < 50; attempt++) {try {await page.goto(origin); break;} catch (error) {if (attempt === 49) throw error; await new Promise(done => setTimeout(done, 100));}}
  const sizes = phase === "before" ? [[1440, 900], [390, 844]] : [[1280, 720], [1440, 900], [1920, 1080], [390, 844], [320, 844]];
  for (const [width, height] of sizes) {
    await page.setViewportSize({width, height});
    for (const [name, path] of [["datasets", "/datasets"], ["overview", "/investigate?dataset=7"]]) {
      await page.goto(origin + path);
      if (name === "overview") {await expect(page.locator(".overview-issues dd").first()).toHaveText("12"); await expect(page.getByText("Loading dataset summary…")).toHaveCount(0);}
      await page.screenshot({path: join(output, `${phase}-${name}-${width}.png`), fullPage: true, animations: "disabled"});
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} ${width} overflow`);
      if (phase === "after" && name === "overview") expect(await page.locator(".overview-issues dd").evaluateAll(counts => counts.every(e => e.getBoundingClientRect().height <= parseFloat(getComputedStyle(e).lineHeight) + 1))).toBe(true);
      if (phase === "after") {
        expect(await page.locator("main").evaluate(e => getComputedStyle(e).color)).toBe("rgb(37, 51, 45)");
        if (name === "overview" && width >= 1280) {
          const bounds = await page.evaluate(() => {const a = document.querySelector(".overview-findings").getBoundingClientRect(), b = document.querySelector(".overview-aside").getBoundingClientRect(); return {top: a.top, bottom: a.bottom, asideTop: b.top, asideBottom: b.bottom};});
          expect(Math.abs(bounds.top - bounds.asideTop)).toBeLessThan(2); expect(Math.abs(bounds.bottom - bounds.asideBottom)).toBeLessThan(2); expect(bounds.bottom).toBeLessThanOrEqual(height);
          measurements.push({width, height, ...bounds});
        }
      }
    }
  }
  if (phase === "after") {
    for (const width of [1440, 320]) {
      await page.setViewportSize({width, height: 900});
      for (const [path, label, action] of [["/investigate", "Flights import number", "Open investigation workspace"], ["/datasets", "Open an existing Flights import", "Open import"]]) {
        await page.goto(origin + path); await page.mouse.move(1, 1);
        const input = page.getByLabel(label, {exact: true}); await expect(input).toBeVisible();
        await checkInputBoundary(input, "normal", width);
        await input.hover(); await checkInputBoundary(input, "hover", width);
        await input.focus(); await expect(input).toBeFocused(); await checkInputBoundary(input, "focused", width);
        await page.getByRole("button", {name: action, exact: true}).click();
        await expect(input).toHaveAttribute("aria-invalid", "true"); await expect(input).toHaveAccessibleDescription(/valid positive/);
        await checkInputBoundary(input, "invalid", width);
      }
    }
    await page.setViewportSize({width: 1440, height: 900}); await page.goto(origin + "/datasets");
    await page.keyboard.press("Tab"); await expect(page.getByRole("link", {name: "Skip to content"})).toBeFocused(); await page.keyboard.press("Enter"); await expect(page.locator("main")).toBeFocused();
    await page.getByLabel("Flights observation CSV").setInputFiles({name: "source-reports.csv", mimeType: "text/csv", buffer: Buffer.from(csv)});
    await expect(page.getByRole("region", {name: "Local CSV preview"})).toContainText("9:22 a.m.");
    await page.screenshot({path: join(output, "after-local-preview-1440.png"), fullPage: true});
    const picker = page.getByLabel("Flights observation CSV"), pickerBorder = await picker.evaluate(e => getComputedStyle(e).borderTopColor);
    uploadMode = "error"; holdUpload = true;
    await page.getByRole("button", {name: "Import observations", exact: true}).click(); await expect(picker).toBeDisabled();
    // Disabled controls are exempt from 3:1; preserve this unrelated file-picker treatment.
    expect(await picker.evaluate(e => getComputedStyle(e).borderTopColor)).toBe(pickerBorder);
    await expect.poll(() => typeof releaseUpload).toBe("function"); holdUpload = false; releaseUpload();
    await expect(page.getByRole("alert")).toContainText("CSV header rejected"); await expect(picker).toBeEnabled();
    await expect(page.getByRole("region", {name: "Local CSV preview"})).toContainText("Contact Airline");
    await page.screenshot({path: join(output, "after-upload-error-1440.png"), fullPage: true});
    uploadMode = "success"; jobMode = "processing"; await page.getByRole("button", {name: "Import observations", exact: true}).click();
    await expect(page).toHaveURL(/dataset=7/); await expect(page.getByText("The worker is parsing and persisting source observations.")).toBeVisible(); jobMode = "completed";
    await expect(page.getByRole("heading", {name: "Raw observations"})).toBeVisible({timeout: 10000});
    await page.getByRole("link", {name: /Investigate evidence/}).click(); await expect(page.locator(".overview-issues dd").first()).toHaveText("12");
    await page.getByRole("link", {name: "Review cases", exact: true}).click(); await expect(page.getByRole("heading", {name: "Cases", exact: true})).toBeVisible();
    expect(await page.locator("main").evaluate(e => getComputedStyle(e).color)).toBe("rgb(37, 51, 45)");
    await page.goBack(); await expect(page.getByRole("heading", {name: "Flights dataset"})).toBeVisible();
    await page.goto(origin + "/datasets"); await page.getByRole("button", {name: "Open import", exact: true}).click(); await expect(page.getByRole("alert")).toContainText("valid positive import");
    delayed = true; await page.getByLabel("Open an existing Flights import").fill("7"); await page.getByLabel("Open an existing Flights import").press("Enter"); await expect(page.getByText("Loading the server’s job status…")).toBeVisible();
    await page.screenshot({path: join(output, "after-loading-1440.png"), fullPage: true}); delayed = false; release();
    await expect(page.getByRole("heading", {name: "Raw observations"})).toBeVisible();
    await page.setViewportSize({width: 320, height: 844});
    job.filename_original = "long-original-filename-".repeat(12) + ".csv";
    await page.goto(origin + "/datasets?dataset=7"); await expect(page.getByRole("heading", {name: job.filename_original})).toBeVisible();
    const filenameFits = await page.getByRole("heading", {name: job.filename_original}).evaluate(e => e.scrollWidth <= e.clientWidth);
    assert(filenameFits, "Long original filename must wrap rather than clip");
    await page.screenshot({path: join(output, "after-selected-long-filename-320.png"), fullPage: true});
    job.filename_original = "source-reports.csv"; summaryFailure = true;
    await page.goto(origin + "/investigate?dataset=7"); await expect(page.getByRole("alert")).toContainText("Synthetic summary unavailable.");
    await expect(page.getByText("Loading dataset summary…")).toHaveCount(0);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    expect(await page.locator('.overview-metrics dd[data-unavailable="true"]').evaluate(e => getComputedStyle(e).fontSize)).toBe("18px");
    await page.screenshot({path: join(output, "after-summary-error-320.png"), fullPage: true});
    summaryFailure = false; await page.getByRole("button", {name: "Retry flagged cases"}).click(); await expect(page.getByRole("alert")).toHaveCount(0);
  }
  assert.deepEqual(errors, []); assert.deepEqual(unexpected, []);
  const report = {phase, output, measurements, inputContrast, disabledPickerPreserved: phase === "after", api, errors, unexpected, liveBackend: false};
  await writeFile(join(output, `${phase}-checks.json`), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report));
} finally {release?.(); releaseUpload?.(); await browser?.close(); server.kill("SIGTERM");}
