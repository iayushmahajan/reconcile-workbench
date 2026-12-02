// README showcase of the production build. Synthetic GET fixtures; no theme injection.
// Synthetic GETs only. Never contacts a backend or AI provider.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {mkdir, readFile, writeFile} from "node:fs/promises";
import {resolve, join} from "node:path";
import {createRequire} from "node:module";
const root = resolve(import.meta.dirname, "../..");
const {chromium, expect} = createRequire(join(root, "frontend/package.json"))("@playwright/test");
const output = process.argv[2] ? resolve(process.argv[2]) : join(root, "docs/screenshots");
await mkdir(output, {recursive: true});
const fixture = JSON.parse(await readFile(join(root, "frontend/scripts/fixtures/investigation.json"), "utf8"));
const summaries = ["sched_dep_time", "act_dep_time", "sched_arr_time", "act_arr_time"].map((field, index) => ({
  ...fixture, field, discrepancy_id: index ? `synthetic-field-${index}` : fixture.discrepancy_id,
  review_status: ["unreviewed", "approved", "unresolved", "stale"][index],
  candidate_count: index ? 1 : fixture.candidates.length, requires_attention: index < 2,
  flags: index === 0 ? fixture.flags : Object.fromEntries(Object.keys(fixture.flags).map(key => [key, index === 1 && key === "has_missing"]))
}));
const job = {id: 7, job_kind: "raha_flights_v1", contract_version: 1, status: "completed", filename_original: "source-reports.csv", filename_input_saved: "synthetic.csv", input_sha256: "a".repeat(64), file_size: 160, created_at: "2026-01-01", processed_at: "2026-01-01", attempts: 1, duration_ms: 15, observation_count: 7, observations_available: true, issues: [], error_message: null, reconciliation_readiness: {status: "ready", reason: null, message: null}};
const routes = [["home", "/"], ["datasets", "/datasets"], ["overview", "/investigate?dataset=7"], ["cases", "/investigate?dataset=7&view=table&kind=all"], ["investigation", `/investigate?dataset=7&view=case&kind=all&discrepancy=${fixture.discrepancy_id}`], ["history", "/history"]];
const probe = createServer(); await new Promise(done => probe.listen(0, "127.0.0.1", done));
const port = probe.address().port; await new Promise(done => probe.close(done));
const origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {cwd: join(root, "frontend"), stdio: "ignore"});
const errors = [], unexpected = [], measurements = [];
let browser;
try {
  browser = await chromium.launch({headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? {executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH} : {})});
  const context = await browser.newContext({reducedMotion: "reduce"});
  await context.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    if (path.startsWith("/api/")) {
      if (req.method() !== "GET") {unexpected.push(`${req.method()} ${path}`); return route.abort();}
      if (path === "/api/v1/flights/jobs") return route.fulfill({json: {jobs: [job], total: 1, page: 1, page_size: 15}});
      if (path === "/api/v1/flights/jobs/7") return route.fulfill({json: job});
      if (path === "/api/v1/flights/jobs/7/discrepancies") {
        const kind = url.searchParams.get("kind"), field = url.searchParams.get("field");
        const reviewStatus = url.searchParams.get("review_status");
        const selected = summaries.filter(row => (!reviewStatus || row.review_status === reviewStatus) && (!field || row.field === field) && (kind === "all" || kind === "attention" && row.requires_attention || kind === "conflict" && row.flags.confirmed_conflict || kind === "missing" && row.flags.has_missing || kind === "uncertain" && row.flags.has_unsupported));
        const page = Number(url.searchParams.get("page")), size = Number(url.searchParams.get("page_size"));
        return route.fulfill({json: {job_id: 7, total: selected.length, page, page_size: size, discrepancies: selected.slice((page - 1) * size, page * size), ungroupable_observation_count: 0}});
      }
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

  for (const width of [1440,390]) {
    await page.setViewportSize({width,height:width===1440?1000:844});
    for (const [name,path] of routes) {
      if(width===390 && !['cases','investigation'].includes(name))continue;
      await page.goto(origin+path);
      await expect(page.locator('main h1')).toBeVisible();
      if(name==='cases')await expect(page.getByRole('table',{name:'Cases'}).getByText('Approved value',{exact:true})).toBeVisible();
      if(name==='overview')await expect(page.locator('.overview-issues dd').first()).toHaveText('1');
      if(name==='history')await expect(page.getByRole('button',{name:'#7 · source-reports.csv'})).toBeVisible();
      if(name==='investigation'){
        await expect(page.getByRole('heading',{name:'Compare reported values'})).toBeVisible();
        await expect(page.getByText('Refreshing authoritative evidence and review…',{exact:true})).toHaveCount(0);
        if(width===390)await expect(page.getByRole('button',{name:'Review this case',exact:true})).toBeVisible();
      }
      await page.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(img=>img.decode()));if(document.activeElement instanceof HTMLElement)document.activeElement.blur();window.scrollTo(0,0);});
      await page.mouse.move(0,0);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`${name} ${width}: horizontal overflow`);
      assert.equal(await page.locator('[role="alert"]').count(),0,`${name}: no error capture`);
      assert.equal(await page.locator('[role="dialog"]').count(),0,`${name}: no incidental modal`);
      assert.equal(await page.locator('script[type="module"]').evaluateAll(els=>els.some(el=>el.src.includes('/assets/'))),true,'Use production bundle');
      const file=`${name}-${width===1440?'desktop':'mobile'}.png`;
      await page.screenshot({path:join(output,file),fullPage:true});
      measurements.push({route:name,file,width,source:'production build; synthetic intercepted GET responses'});
    }
  }
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  console.log(JSON.stringify({screenshots:measurements,errors,unexpected,liveBackend:false,themeInjected:false}));
}finally{await browser?.close();server.kill();}
