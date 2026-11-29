import {expect, test, type Page} from "@playwright/test";
import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import Papa from "papaparse";

const api = process.env.E2E_API_URL!;
const header = "tuple_id,src,flight,sched_dep_time,act_dep_time,sched_arr_time,act_arr_time";
const csv = `${header}\nfirst,source-a,ZZ-1-AAA-BBB,14:00,14:40,15:00,15:05\nsecond,source-b,ZZ-1-AAA-BBB,14:05,14:40,15:00,15:05\n`;
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

async function importCsv(page: Page, name: string, content: string) {
  await page.goto("/datasets");
  await page.getByLabel("Flights observation CSV").setInputFiles({name, mimeType: "text/csv", buffer: Buffer.from(content)});
  const accepted = page.waitForResponse(r => r.url() === `${api}/api/v1/flights/uploads` && r.request().method() === "POST");
  await page.getByRole("button", {name: "Import observations", exact: true}).click();
  const response = await accepted;
  expect(response.status()).toBe(202);
  const id = (await response.json()).job_id;
  await expect(page).toHaveURL(new RegExp(`dataset=${id}(?:&|$)`));
  await expect(page.getByRole("heading", {name: "Raw observations", exact: true})).toBeVisible({timeout: 30000});
  return id as number;
}

test("Flights: persisted import, human review, reload/history and frozen downloads without AI", async ({page, request}) => {
  const errors: string[] = [], aiPosts: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("request", r => {if (r.method() === "POST" && r.url().includes("/investigations")) aiPosts.push(r.url());});
  const job = await importCsv(page, "persisted-flights.csv", csv);
  const base = `${api}/api/v1/flights/jobs/${job}`;
  const input = await request.get(`${api}/api/v1/jobs/${job}/download/input`);
  expect(await input.body()).toEqual(Buffer.from(csv));
  const original = await (await request.get(`${base}/observations?page_size=100`)).json();
  await page.getByRole("link", {name: /Investigate evidence/}).click();
  await page.getByRole("link", {name: "Review cases", exact: true}).click();
  await page.getByRole("link", {name: /Open case for ZZ-1-AAA-BBB, Scheduled departure time/}).click();
  const caseId = new URL(page.url()).searchParams.get("discrepancy")!;
  const caseUrl = `${base}/discrepancies/${caseId}`;
  const evidence = await (await request.get(caseUrl)).json();
  expect(evidence.field).toBe("sched_dep_time");
  await page.getByRole("button", {name: "Record a review", exact: true}).click();
  await page.getByLabel("Review action").selectOption("override");
  await page.getByRole("combobox", {name: "Supported candidate", exact: true}).selectOption(evidence.candidates[0].candidate_id);
  await page.getByLabel("Reviewer name or label", {exact: true}).fill("Browser reviewer");
  await page.getByLabel(/Rationale/).fill("Synthetic source evidence reviewed for this test.");
  const saved = page.waitForResponse(r => r.url() === `${caseUrl}/review` && r.request().method() === "POST");
  await page.getByRole("button", {name: "Save review", exact: true}).click();
  const decision = await (await saved).json();
  expect(decision.revision).toBe(1);
  await expect(page.getByText(/Review saved/)).toBeVisible();
  await page.getByRole("button", {name: "Close details", exact: true}).click();
  await page.reload();
  await expect(page.getByText(`Reviewed value: ${evidence.candidates[0].canonical_clock} · source-supported value`)).toBeVisible();
  await page.getByRole("navigation", {name: "Primary", exact: true}).getByRole("link", {name: "History", exact: true}).click();
  await expect(page.getByText("Current event", {exact: true})).toBeVisible();
  await expect(page.getByText(/Browser reviewer/)).toBeVisible();
  const current = await (await request.get(`${caseUrl}/review`)).json();
  expect(current.decision.id).toBe(decision.id);
  const exportResponse = page.waitForResponse(r => r.url() === `${base}/exports` && r.request().method() === "POST");
  await page.getByRole("checkbox", {name: /I understand/}).check();
  await page.getByRole("button", {name: "Create frozen export", exact: true}).click();
  const metadata = await (await exportResponse).json();
  const contents: Record<string, Buffer> = {};
  for (const [key, label] of [["reviewed", "Reviewed CSV"], ["exceptions", "Exceptions CSV"], ["provenance", "Provenance JSON"]]) {
    const pending = page.waitForEvent("download");
    await page.getByRole("button", {name: label, exact: true}).click();
    const download = await pending;
    expect(await download.failure()).toBeNull();
    contents[key] = await readFile((await download.path())!);
    expect(sha(contents[key])).toBe(metadata.artifacts[key].sha256);
    expect(contents[key].length).toBe(metadata.artifacts[key].bytes);
  }
  const reviewed = Papa.parse<Record<string, string>>(contents.reviewed.toString(), {header: true, skipEmptyLines: true});
  expect(reviewed.errors).toEqual([]);
  expect(reviewed.data).toHaveLength(1);
  expect(reviewed.data[0].sched_dep_time).toBe(evidence.candidates[0].canonical_clock);
  for (const field of ["act_dep_time", "sched_arr_time", "act_arr_time"]) expect(reviewed.data[0][field]).toBe("");
  const provenance = JSON.parse(contents.provenance.toString());
  const frozen = provenance.snapshot.fields.find((f: {discrepancy_id: string}) => f.discrepancy_id === caseId);
  expect(frozen.decision.id).toBe(decision.id);
  expect(frozen.observations.map((o: {tuple_id: string}) => o.tuple_id).sort()).toEqual(["first", "second"]);
  expect(Papa.parse(contents.exceptions.toString(), {header: true, skipEmptyLines: true}).data).toHaveLength(3);
  // A later persisted revision must not rewrite the earlier export.
  await page.getByRole("link", {name: "Inspect evidence or revise this field"}).click();
  await page.getByRole("button", {name: "Record a review", exact: true}).click();
  await page.getByLabel("Reviewer name or label", {exact: true}).fill("Browser reviewer");
  await page.getByRole("button", {name: "Save review", exact: true}).click();
  await expect(page.getByText(/Review saved/)).toBeVisible();
  expect((await (await request.get(`${caseUrl}/review`)).json()).revision).toBe(2);
  for (const key of Object.keys(contents)) {
    const response = await request.get(`${base}/exports/${metadata.id}/download/${key}`);
    expect(response.ok()).toBe(true);
    expect(await response.body()).toEqual(contents[key]);
  }
  expect(await (await request.get(`${base}/observations?page_size=100`)).json()).toEqual(original);
  expect(await (await request.get(`${api}/api/v1/jobs/${job}/download/input`)).body()).toEqual(Buffer.from(csv));
  expect(aiPosts).toEqual([]); expect(errors).toEqual([]);
});

for (const [count, singleFlight, ready, reason] of [[250, true, true, null], [251, true, false, "flight_observation_limit"], [5000, false, true, null], [5001, false, false, "observation_limit"]] as const) {
  test(`Flights boundary: ${count} observations are preserved with reconciliation ${ready ? "ready" : "blocked"}`, async ({page, request}) => {
    const projectionRequests: string[] = [];
    page.on("request", r => {if (/\/(discrepancies|exports)(?:[/?]|$)/.test(r.url())) projectionRequests.push(r.url());});
    const content = [header, ...Array.from({length: count}, (_, i) => `${i},source-${i},ZZ-${singleFlight ? 1 : Math.floor(i / 20) + 1}-AAA-BBB,14:00,14:40,15:00,15:05`)].join("\n");
    const job = await importCsv(page, `boundary-${count}.csv`, content);
    const status = await (await request.get(`${api}/api/v1/flights/jobs/${job}`)).json();
    expect(status.status).toBe("completed"); expect(status.observation_count).toBe(count);
    const readiness = status.reconciliation_readiness;
    expect(readiness.status).toBe(ready ? "ready" : "blocked"); expect(readiness.reason).toBe(reason);
    expect(await (await request.get(`${api}/api/v1/jobs/${job}/download/input`)).body()).toEqual(Buffer.from(content));
    expect((await (await request.get(`${api}/api/v1/flights/jobs/${job}/observations?page_size=1`)).json()).total).toBe(count);
    if (ready) {
      await page.getByRole("link", {name: /Investigate evidence/}).click();
      await expect(page.getByRole("link", {name: "Explore cases", exact: true})).toBeVisible();
      await page.getByRole("link", {name: "Explore cases", exact: true}).click();
      await expect(page.getByRole("table", {name: "Cases", exact: true})).toBeVisible();
      return;
    }
    await expect(page.getByRole("alert")).toContainText(readiness.message);
    await expect(page.getByRole("link", {name: /Investigate evidence/})).toHaveCount(0);
    for (const view of ["overview", "table", "case"]) {
      await page.goto(`/investigate?dataset=${job}&view=${view}&discrepancy=${view === "case" ? "any-case" : ""}`);
      await expect(page.getByRole("alert")).toContainText(readiness.message);
      await expect(page.getByRole("table", {name: "Cases", exact: true})).toHaveCount(0);
      await expect(page.getByText(/No cases match/)).toHaveCount(0);
      await expect(page.getByRole("link", {name: "View source records", exact: true})).toBeVisible();
    }
    await page.goto(`/history?dataset=${job}`);
    await expect(page.getByRole("heading", {name: "Reconciliation unavailable", exact: true})).toBeVisible();
    await expect(page.getByRole("button", {name: "Create frozen export", exact: true})).toHaveCount(0);
    await expect(page.getByRole("link", {name: "Investigate this dataset", exact: true})).toHaveCount(0);
    const importRow = page.getByRole("row").filter({has: page.getByRole("button", {name: `#${job} · boundary-${count}.csv`, exact: true})});
    await expect(importRow.getByRole("link", {name: "Investigate", exact: true})).toHaveCount(0);
    expect(projectionRequests).toEqual([]);
    const refused = await request.get(`${api}/api/v1/flights/jobs/${job}/discrepancies`);
    expect(refused.status()).toBe(409); expect((await refused.json()).detail).toBe(readiness.message);
    await page.reload();
    await expect(page.getByRole("heading", {name: "Reconciliation unavailable", exact: true})).toBeVisible();
  });
}
