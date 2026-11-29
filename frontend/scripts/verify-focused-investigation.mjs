// Frontend-only, intercepted synthetic APIs. Never connects to retained data or a provider.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {mkdtemp, readFile, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import {chromium, expect} from "@playwright/test";

const phase = process.argv[2] || "after";
assert(["before", "after"].includes(phase));
const output = await mkdtemp(join(tmpdir(), "reconcile-ui-4-"));
const fixture = JSON.parse(await readFile(new URL("./fixtures/investigation.json", import.meta.url), "utf8"));
const probe = createServer(); await new Promise(done => probe.listen(0, "127.0.0.1", done));
const port = probe.address().port; await new Promise(done => probe.close(done));
const origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {cwd: resolve(import.meta.dirname, ".."), stdio: "ignore"});
const requests = [], errors = [], unexpected = [], checks = [];
let browser, state = "not_requested", requested = false, scenario = "conflict";
const evidence = (id = fixture.discrepancy_id) => {
  const e = structuredClone(fixture);
  e.discrepancy_id = id;
  e.claims[0].src = "synthetic-reporting-source-".repeat(12);
  if (scenario === "missing") {
    e.candidates = []; e.candidate_state = "no_supported_candidate";
    e.flags = Object.fromEntries(Object.keys(e.flags).map(key => [key, key === "has_missing" || key === "insufficient_support"]));
    e.counts = {parsed: 0, missing: e.claims.length, placeholder: 0, ambiguous: 0, unsupported: 0};
    e.claims.forEach(c => {c.normalization = {...c.normalization, raw: "", status: "missing", canonical_clock: null, precision: null, qualifiers: [], reason: null};});
    e.baseline = {...e.baseline, status: "abstain", candidate_id: null, abstention_reasons: ["no_supported_candidates"]};
  }
  return e;
};
function assessment(id = fixture.discrepancy_id) {
  const proposed = state === "proposed" || state === "stale";
  return {id: "synthetic-assessment", request_id: "synthetic-request", job_id: 7, discrepancy_id: id,
    evidence_digest: fixture.evidence_digest, status: state, stored_status: state, current: state !== "stale", authoritative: false,
    recommendation: proposed || state === "abstained" ? {recommendation: proposed ? "propose" : "abstain", candidate_id: proposed ? fixture.candidates[0].candidate_id : null,
      supporting_claim_ids: ["claim-1"], contradicting_claim_ids: ["claim-2"], explanation: proposed ? "Synthetic assessment: the observed reports support this candidate, but do not verify it." : "Synthetic assessment: the reports do not establish which time to trust.", uncertainty: "Reporting sources may share an upstream error."} : null,
    claim_references: [{claim_id: "claim-1", observation_id: "synthetic-0", source_id: "source-0"}, {claim_id: "claim-2", observation_id: "synthetic-2", source_id: "source-2"}],
    provider: "synthetic-provider", model: "synthetic-model", resolved_model: null, usage: {}, error_code: ["unavailable", "invalid_response", "failed"].includes(state) ? state : null,
    policy_version: "flight_investigation_v1", prompt_version: "fixture", schema_version: "fixture", created_at: "2026-01-01", completed_at: null};
}
try {
  browser = await chromium.launch({headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? {executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH} : {})});
  const context = await browser.newContext();
  await context.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (!url.pathname.startsWith("/api/")) {
      if (url.origin !== origin) {unexpected.push(req.url()); return route.abort();}
      return route.continue();
    }
    requests.push(`${req.method()} ${url.pathname}`);
    const caseId = url.pathname.split("/discrepancies/")[1]?.split("/")[0] ?? fixture.discrepancy_id;
    if (req.method() === "POST" && url.pathname.endsWith("/investigations")) {
      const body = req.postDataJSON(); assert.equal(body.expected_evidence_digest, fixture.evidence_digest); assert(body.request_id);
      requested = true; state = "running"; return route.fulfill({json: assessment()});
    }
    if (req.method() !== "GET") {unexpected.push(`${req.method()} ${req.url()}`); return route.abort();}
    if (/\/jobs\/7$/.test(url.pathname)) return route.fulfill({json: {id: 7, job_kind: "raha_flights_v1", reconciliation_readiness: {status: "ready", reason: null, message: null}, contract_version: 1, status: "completed", filename_original: "synthetic-reports.csv", observation_count: 7}});
    if (url.pathname.endsWith("/discrepancies")) return route.fulfill({json: {job_id: 7, discrepancies: [{...evidence(), candidate_count: evidence().candidates.length}, {...evidence(), candidate_count: evidence().candidates.length, discrepancy_id: "synthetic-next"}], total: 2, page: 1, page_size: 15, ungroupable_observation_count: 0}});
    if (url.pathname.endsWith("/review/history")) return route.fulfill({json: {events: [], total: 0, page: 1, page_size: 5}});
    if (url.pathname.endsWith("/review")) return route.fulfill({json: {job_id: 7, discrepancy_id: caseId, evidence_digest: fixture.evidence_digest, state: "unreviewed", stale: false, revision: 0, decision: null, resolution: null, reviewer_identity_verified: false}});
    if (url.pathname.endsWith("/investigations/synthetic-assessment")) {state = "proposed"; return route.fulfill({json: assessment()});}
    if (url.pathname.endsWith("/investigations")) return route.fulfill({json: {status: state, investigation: state === "not_requested" ? null : assessment(caseId)}});
    if (url.pathname.endsWith(`/discrepancies/${caseId}`) && [fixture.discrepancy_id,"synthetic-next"].includes(caseId)) return route.fulfill({json: evidence(caseId)});
    unexpected.push(req.url()); return route.abort();
  });
  const page = await context.newPage(); page.on("pageerror", e => errors.push(e.message));
  const path = `/investigate?dataset=7&view=case&kind=all&discrepancy=${fixture.discrepancy_id}`;
  const open = async () => {await page.goto(origin + path); await expect(page.getByRole("button", {name: "Record a review", exact: true})).toBeVisible();};
  for (let attempt = 0; attempt < 50; attempt++) {try {await page.goto(origin); break;} catch (error) {if (attempt === 49) throw error; await new Promise(done => setTimeout(done, 100));}}
  for (const [width, height] of [[1280,720], [1440,900], [1920,1080], [390,844], [320,844]]) {
    await page.setViewportSize({width, height}); await open();
    await expect(page.getByText("Case 1 of 2 in this selection",{exact:true})).toBeVisible();
    await expect(page.getByRole("button",{name:"Previous case",exact:true})).toBeDisabled();
    await expect(page.getByRole("button",{name:"Next case",exact:true})).toBeEnabled();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Overflow at ${width}`);
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.screenshot({path: join(output, `${phase}-case-${width}.png`), fullPage: true, animations: "disabled"});
    if(width===1440) await page.screenshot({path:join(output,`${phase}-viewport-1440.png`),animations:"disabled"});
    if (phase === "after") {
      await expect(page.getByRole("region", {name: "AI assessment", exact: true})).toBeVisible();
      // Panel placement may evolve; both stages must remain reachable and usable.
      for (const selector of [".case-system", ".case-ai", ".case-human"]) {
        await expect(page.locator(selector)).toBeVisible();
        assert(await page.locator(selector).evaluate(e => e.scrollWidth <= e.clientWidth));
      }
      expect(await page.locator(".case-secondary-actions button").evaluateAll(buttons=>buttons.every(e=>e.getBoundingClientRect().height>=44 && e.scrollWidth<=e.clientWidth))).toBe(true);
      if(width===1440) {
        const contrasts=await page.evaluate(()=>{
          const luminance=color=>color.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
          return [".case-ai > p.text-muted-foreground", ".case-human > p.text-muted-foreground"].map(selector=>{
            const el=document.querySelector(selector), surface=el.closest(".case-ai,.case-human");
            const a=luminance(getComputedStyle(el).color), b=luminance(getComputedStyle(surface).backgroundColor);
            return {selector,ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};
          });
        });
        contrasts.forEach(c=>assert(c.ratio>=4.5,`${c.selector}: contrast ${c.ratio}`));checks.push({contrasts});
      }
      checks.push({width, height, panelsReachable: true});
    }
  }
  assert(!requested, "Navigation must not request AI");
  if (phase === "after") {
    await page.setViewportSize({width:1440,height:900}); await open();
    await page.getByRole("button", {name:"Investigate with AI",exact:true}).click(); await expect(page.getByText("running",{exact:true})).toBeVisible();
    await expect(page.getByText(/Suggested value:/)).toBeVisible({timeout:8000}); assert(requested);
    await page.screenshot({path:join(output,"after-ai-suggestion-1440.png"),fullPage:true});
    for (const status of ["abstained", "unavailable", "invalid_response", "failed", "stale", "ineligible"]) {
      state=status; await open(); await expect(page.locator(".case-ai")).toContainText(status.replaceAll("_"," "));
      if (["abstained","unavailable"].includes(status)) await page.screenshot({path:join(output,`after-ai-${status}-1440.png`),fullPage:true});
      await page.getByRole("button",{name:"Record a review",exact:true}).click();
      await expect(page.getByRole("option",{name:"Accept current AI proposal"})).toHaveCount(0);
      await expect(page.getByRole("option",{name:"Leave unresolved"})).toHaveCount(1);
      await page.getByRole("button",{name:"Close details"}).click(); checks.push({aiState:status});
    }
    for (const width of [1440,390,320]) {
      state="abstained"; await page.setViewportSize({width,height:900}); await open();
      const sourceButton=page.getByRole("button",{name:/View source records/}); await sourceButton.click();
      await expect(page.getByRole("dialog")).toContainText("9:22 a.m.");
      assert(await page.getByRole("dialog").evaluate(e=>e.scrollWidth<=e.clientWidth));
      if(width<640) await page.getByRole("button",{name:/Show details for source record/}).first().click();
      await page.screenshot({path:join(output,`after-evidence-${width}.png`),animations:"disabled"});
      await page.keyboard.press("Escape"); await expect(sourceButton).toBeFocused();
      await page.getByRole("button",{name:"Record a review",exact:true}).click();
      await page.getByLabel("Reviewer name or label",{exact:true}).fill("Synthetic reviewer");
      await page.screenshot({path:join(output,`after-review-${width}.png`),animations:"disabled"});
      await page.getByRole("button",{name:"Close details"}).click(); await page.getByRole("button",{name:"Keep draft and view case"}).click();
      await sourceButton.click(); await page.keyboard.press("Escape");
      await page.getByRole("button",{name:"Resume review",exact:true}).click(); await expect(page.getByLabel("Reviewer name or label",{exact:true})).toHaveValue("Synthetic reviewer");
      await page.getByRole("button",{name:"Close details"}).click(); await page.getByRole("button",{name:"Discard draft",exact:true}).click();
    }
    scenario="missing";state="not_requested";await open();await expect(page.getByText("No supported clock candidate. Unsupported text is retained below.")).toBeVisible();await expect(page.getByRole("button",{name:"Investigate with AI",exact:true})).toBeDisabled();
    await page.screenshot({path:join(output,"after-missing-320.png"),fullPage:true});
    scenario="conflict";await page.emulateMedia({reducedMotion:"reduce"});await open();
    const next=page.getByRole("button",{name:"Next case",exact:true});await next.focus();await page.keyboard.press("Enter");await expect(page).toHaveURL(/discrepancy=synthetic-next/);
    await expect(page.getByText("Case 2 of 2 in this selection",{exact:true})).toBeVisible();await expect(next).toBeDisabled();
    await page.getByRole("button",{name:"Previous case",exact:true}).click();await expect(page).toHaveURL(new RegExp(fixture.discrepancy_id));await expect(page).toHaveURL(/kind=all/);
    await page.getByRole("link",{name:"Back to cases",exact:true}).click();await expect(page).toHaveURL(/view=table/);await page.goBack();await expect(page).toHaveURL(/view=case/);await page.goForward();await expect(page).toHaveURL(/view=table/);
    await page.keyboard.press("Tab");
    assert.equal(requests.filter(r=>r.startsWith("POST")).length,1,"Only the single explicit synthetic AI request is permitted");
    checks.push({draftPreserved:true, evidenceFocusReturn:true, reducedMotion:true, backForward:true,keyboardNextPrevious:true});
  }
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  const report={phase,output,checks,errors,unexpected,syntheticAIPosts:requests.filter(r=>r.startsWith("POST")).length,liveBackend:false};
  await writeFile(join(output,"checks.json"),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
} finally {await browser?.close();server.kill("SIGTERM");}
