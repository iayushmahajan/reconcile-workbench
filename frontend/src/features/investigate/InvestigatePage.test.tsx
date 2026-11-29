import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import {scenario, evidence, id, path, summary, job, emptyReview, json, mount, postCalls, closeDetails, openControls, openSources, ready, reviewer, rationale} from "./test-support";

it.each(["overview", "table", "case"])("does not load reconciliation or review from a direct %s URL for a blocked dataset", async view => {
  scenario.custom = url => url.pathname === "/api/v1/flights/jobs/7" ? json({...job, reconciliation_readiness: {status: "blocked", reason: "flight_observation_limit", message: "This flight exceeds the 250 observation limit. Source records are preserved."}}) : null;
  mount(`/investigate?dataset=7&view=${view}&discrepancy=${view === "case" ? id : ""}`);
  expect(await screen.findByRole("alert")).toHaveTextContent("250 observation limit");
  expect(screen.getByRole("link", {name: "View source records"})).toHaveAttribute("href", "/datasets?dataset=7&view=records");
  expect(vi.mocked(fetch).mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual(["/api/v1/flights/jobs/7"]);
});

it("opens missing/invalid context without fetching and accepts a durable Flights import ID", async () => {
  const {router} = mount("/investigate?dataset=bad&job=1");
  expect(screen.getByRole("alert")).toHaveTextContent("identifier is invalid"); expect(fetch).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Flights import number"), {target: {value: "7"}});
  fireEvent.click(screen.getByRole("button", {name: "Open investigation workspace"}));
  await screen.findByRole("heading", {name: "Flights dataset"}); expect(router.state.location.search).toBe("?dataset=7");
});

it("explains investigation responsibilities without requesting AI and associates landing validation with its field", async () => {
  mount("/investigate");
  const workflow = screen.getByRole("region", {name: "Investigation workflow"});
  for (const name of ["System findings", "AI assessment", "Human review"]) expect(within(workflow).getByRole("heading", {name})).toBeInTheDocument();
  expect(screen.getByRole("link", {name: /Browse import history/})).toHaveAttribute("href", "/history");
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", {name: "Open investigation workspace"}));
  const input = screen.getByLabelText("Flights import number");
  expect(input).toHaveFocus(); expect(input).toHaveAttribute("aria-invalid", "true");
  expect(input).toHaveAccessibleDescription("Enter a valid positive Flights import number.");
  fireEvent.change(input, {target: {value: "7"}});
  expect(input).toHaveAttribute("aria-invalid", "false"); expect(input).not.toHaveAttribute("aria-describedby");
  expect(fetch).not.toHaveBeenCalled();
});

it.each(["pending", "queued", "processing", "failed"])("does not request a discrepancy queue for a %s dataset", async status => {
  scenario.custom = url => /\/jobs\/7$/.test(url.pathname) ? json({...job, status, error_message: status === "failed" ? "Import validation failed." : null}) : null;
  mount(); await screen.findByRole("heading", {name: status === "failed" ? "This import failed." : "The dataset is not ready for investigation."});
  expect(vi.mocked(fetch).mock.calls).toHaveLength(1);
});

it.each([404, 409, 503])("shows dataset HTTP %s as an error, never an empty queue", async status => {
  scenario.custom = url => /\/jobs\/7$/.test(url.pathname) ? json({detail: "Dataset unavailable or unsupported."}, status) : null;
  mount(); expect(await screen.findByRole("alert")).toHaveTextContent("Dataset unavailable"); expect(screen.queryByText(/No fields match/)).not.toBeInTheDocument();
});

it("opens a case from the table and supports back/forward", async () => {
  const {router} = mount("/investigate?dataset=7&view=table");
  await screen.findByRole("heading", {name: "Cases"}); await screen.findByText("Page 1 · 31 matching cases");
  fireEvent.click(within(screen.getByRole("table", {name: "Cases"})).getByRole("link", {name: /Open case for ZZ-1/})); await ready();
  expect(router.state.location.search).toContain(`discrepancy=${id}`);
  await act(async () => {await router.navigate(-1);}); expect(screen.queryByRole("button", {name: "Save review"})).not.toBeInTheDocument();
  await act(async () => {await router.navigate(1);}); await ready();
});

it.each([false, true])("distinguishes a filtered empty queue from request failure (%s)", async fail => {
  scenario.custom = url => url.pathname.endsWith("/discrepancies") ? fail ? json({detail: "Projection ceiling exceeded."}, 409) : json({job_id: 7, discrepancies: [], total: 0, page: 1, page_size: 15, ungroupable_observation_count: 0}) : null;
  mount("/investigate?dataset=7&view=table");
  if (fail) expect(await screen.findByRole("alert")).toHaveTextContent("Projection ceiling exceeded"); else await screen.findByText(/No cases match these filters/);
});

it("renders raw source strings, equivalent candidates, all uncertainty statuses and provenance safely", async () => {
  mount(); await ready();
  openSources();
  const table = screen.getByRole("region", {name: "Source evidence table"});
  expect(within(table).getByText(evidence.claims[6].normalization.raw, {exact: true})).toBeInTheDocument();
  expect(table.querySelector("img")).toBeNull();
  for (const status of ["parsed", "ambiguous", "missing", "placeholder", "unsupported"]) expect(within(table).getAllByText(status).length).toBeGreaterThan(0);
  expect(screen.getAllByText("09:22 AM").length).toBeGreaterThan(0);
  expect(evidence.candidates).toHaveLength(2);
  expect(screen.getByText(/Sources disagree/)).toBeInTheDocument();
  expect(screen.getByText("Equivalent formatting")).toBeInTheDocument();
  closeDetails(); fireEvent.click(screen.getAllByRole("button", {name: /View supporting reports/})[0]);
  expect(screen.getAllByText(/synthetic-0/).length).toBeGreaterThan(0);
});

it("ignores delayed evidence after selection changes and aborts requests on unmount", async () => {
  let resolve!: (response: Response) => void; let signal: AbortSignal | null | undefined;
  scenario.custom = (url, options) => url.pathname.endsWith(id) ? new Promise(done => {resolve = done; signal = options?.signal;}) : null;
  const {router, unmount} = mount(); await waitFor(() => expect(resolve).toBeDefined());
  await act(async () => {await router.navigate("/investigate?dataset=7&discrepancy=second-discrepancy");});
  await screen.findByRole("heading", {name: "Flight ZZ-2-CCC-DDD"}); expect(signal?.aborted).toBe(true);
  await act(async () => resolve(json(evidence))); expect(screen.queryByRole("heading", {name: `Flight ${evidence.flight}`})).not.toBeInTheDocument(); unmount();
});

it("handles a corrupt/unknown detail without displaying another field's evidence", async () => {
  scenario.custom = url => url.pathname.endsWith(id) ? json({...evidence, job_id: 8}) : null;
  mount(); await screen.findByText(/server returned inconsistent evidence/); expect(screen.queryByRole("region", {name: "Source evidence table"})).not.toBeInTheDocument();
});

it("times out hung read requests and never invents an empty queue", async () => {
  vi.useFakeTimers(); scenario.custom = (url, options) => /\/jobs\/7$/.test(url.pathname) ? new Promise((_resolve, reject) => options?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))) : null;
  mount(); await act(async () => {}); await act(async () => {await vi.advanceTimersByTimeAsync(15000);});
  expect(screen.getByRole("alert")).toHaveTextContent("timed out"); expect(screen.queryByRole("heading", {name: "Discrepancy queue"})).not.toBeInTheDocument();
});

it("opens a focused case with records, AI controls and the review form collapsed initially", async () => {
  mount(); await screen.findByRole("heading", {name: `Flight ${evidence.flight}`});
  expect(screen.queryByRole("heading", {name: "Discrepancy queue"})).not.toBeInTheDocument();
  expect(screen.getByRole("heading", {name: "Compare reported values"})).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByRole("button", {name: "Record a review"})).toHaveAttribute("aria-haspopup", "dialog");
  expect(postCalls("/investigations")).toHaveLength(0);
});

it("follows filtered server order across both page boundaries and preserves browser/table context", async () => {
  const rows = Array.from({length: 17}, (_, n) => ({...summary, discrepancy_id: n === 14 ? id : `case-${n}`, flight: `ZZ-${n}`}));
  scenario.custom = (url, options) => {
    if (url.pathname.endsWith("/discrepancies")) { const page = Number(url.searchParams.get("page")); return json({job_id: 7, discrepancies: rows.slice((page - 1) * 15, page * 15), total: rows.length, page, page_size: 15, ungroupable_observation_count: 0}); }
    const found = rows.find(row => url.pathname.endsWith(`/discrepancies/${row.discrepancy_id}`));
    if (found) return json({...evidence, discrepancy_id: found.discrepancy_id, flight: found.flight});
    const selected = rows.find(row => url.pathname.includes(`/discrepancies/${row.discrepancy_id}/`));
    if (selected && url.pathname.endsWith("/review") && options?.method !== "POST") return json({...scenario.current, discrepancy_id: selected.discrepancy_id});
    return null;
  };
  const {router} = mount(`${path}&view=case&kind=conflict&field=act_dep_time&page=1`);
  await screen.findByText("Case 15 of 17 in this selection");
  fireEvent.click(screen.getByRole("button", {name: "Next case"}));
  await screen.findByText("Case 16 of 17 in this selection");
  expect(router.state.location.search).toContain("page=2"); expect(router.state.location.search).toContain("kind=conflict"); expect(router.state.location.search).toContain("field=act_dep_time");
  expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes("kind=conflict&page=2&page_size=15"))).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", {name: "Next case"})); await screen.findByText("Case 17 of 17 in this selection"); expect(screen.getByRole("button", {name: "Next case"})).toBeDisabled();
  fireEvent.click(screen.getByRole("button", {name: "Previous case"})); await screen.findByText("Case 16 of 17 in this selection");
  fireEvent.click(screen.getByRole("button", {name: "Previous case"})); await screen.findByText("Case 15 of 17 in this selection");
  await act(async () => { await router.navigate(-1); }); await screen.findByText("Case 16 of 17 in this selection");
  await act(async () => { await router.navigate(1); }); await screen.findByText("Case 15 of 17 in this selection");
  closeDetails(); fireEvent.click(screen.getByRole("link", {name: "Back to cases"})); await screen.findByRole("table", {name: "Cases"});
  expect(router.state.location.search).not.toContain("discrepancy="); expect(router.state.location.search).toContain("kind=conflict"); expect(postCalls("/review")).toHaveLength(0);
});

it("does not invent neighbors for a bookmarked case outside the confirmed page", async () => {
  scenario.custom = url => url.pathname.endsWith("/discrepancies") ? json({job_id: 7, discrepancies: [], total: 0, page: 1, page_size: 15, ungroupable_observation_count: 0}) : null;
  mount(); await ready(); closeDetails(); expect(screen.getByRole("button", {name: "Previous case"})).toBeDisabled(); expect(screen.getByRole("button", {name: "Next case"})).toBeDisabled();
  expect(screen.getByText(/Case position unavailable/)).toBeInTheDocument(); expect(screen.getByRole("link", {name: "Back to cases"})).toBeInTheDocument();
});

it.each(["/investigate?dataset=7&view=table", "/investigate?dataset=8", "/history?dataset=7", "/investigate?dataset=7&discrepancy=second-discrepancy"])("protects unfinished review on navigation to %s", async destination => {
  const {router} = mount(); await ready(); reviewer(); rationale();
  const unload = new Event("beforeunload", {cancelable: true}); window.dispatchEvent(unload); expect(unload.defaultPrevented).toBe(true);
  await act(async () => { await router.navigate(destination); });
  expect(await screen.findByRole("dialog")).toHaveTextContent("Leave your unfinished review?");
  fireEvent.click(screen.getByRole("button", {name: "Continue editing"}));
  expect(router.state.location.search).toBe(new URL(`http://test${path}`).search); expect(screen.getByLabelText(/Rationale/)).toHaveValue("Reviewed the source evidence.");
  expect(postCalls("/review")).toHaveLength(0);
  await act(async () => { await router.navigate(destination); }); fireEvent.click(screen.getByRole("button", {name: "Discard changes and leave"}));
  await waitFor(() => expect(router.state.location.pathname + router.state.location.search).toBe(destination));
});

it("protects browser Back and clears the draft guard after a successful review", async () => {
  const {router} = mount("/investigate?dataset=7&view=table"); await screen.findByRole("table", {name: "Cases"});
  fireEvent.click(screen.getByRole("link", {name: /Open case for ZZ-1/})); await ready(); reviewer();
  await act(async () => { await router.navigate(-1); }); await screen.findByRole("dialog"); fireEvent.click(screen.getByRole("button", {name: "Continue editing"}));
  expect(screen.getByLabelText(/Reviewer name or label/)).toHaveValue("Local analyst");
  await waitFor(() => expect(screen.getByRole("dialog")).toContainElement(document.activeElement as HTMLElement));
  fireEvent.click(screen.getByRole("button", {name: "Save review"})); await screen.findByText(/Review saved/); await ready();
  const unload = new Event("beforeunload", {cancelable: true}); window.dispatchEvent(unload); expect(unload.defaultPrevented).toBe(false);
  closeDetails(); fireEvent.click(screen.getByRole("link", {name: "Back to cases"})); await screen.findByRole("table", {name: "Cases"}); expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("keeps the first case bounded and refuses an inconsistent adjacent page", async () => {
  const rows = Array.from({length: 15}, (_, n) => ({...summary, discrepancy_id: n === 0 ? id : `edge-${n}`}));
  scenario.custom = url => {
    if (url.pathname.endsWith("/edge-14")) return json({...evidence, discrepancy_id: "edge-14"});
    if (url.pathname.endsWith("/edge-14/review")) return json({...emptyReview(), discrepancy_id: "edge-14"});
    if (!url.pathname.endsWith("/discrepancies")) return null;
    const page = Number(url.searchParams.get("page"));
    return json({job_id: 7, discrepancies: page === 1 ? rows : [{...summary, discrepancy_id: "changed-result"}], total: page === 1 ? 16 : 17, page, page_size: 15, ungroupable_observation_count: 0});
  };
  const {router} = mount(`${path}&page=1`); await ready();
  await screen.findByText("Case 1 of 16 in this selection"); closeDetails(); expect(screen.getByRole("button", {name: "Previous case"})).toBeDisabled();
  await act(async () => {await router.navigate("/investigate?dataset=7&page=1&discrepancy=edge-14");});
  await screen.findByText("Case 15 of 16 in this selection"); fireEvent.click(screen.getByRole("button", {name: "Next case"}));
  await screen.findByText(/The case selection changed/); expect(router.state.location.search).toContain("discrepancy=edge-14"); expect(postCalls("/review")).toHaveLength(0);
});

it("opens contextual evidence without changing the URL or losing a retained review draft, and restores trigger focus", async () => {
  const {router} = mount(); await ready(); reviewer(); rationale();
  const before = router.state.location.search;
  closeDetails(); const trigger = screen.getByRole("button", {name: /View source records/}); trigger.focus(); fireEvent.click(trigger);
  const dialog = await screen.findByRole("dialog"); expect(dialog).toHaveTextContent(`Flight ${evidence.flight}`);
  expect(within(dialog).getByRole("region", {name: "Source evidence table"})).toBeInTheDocument();
  expect(router.state.location.search).toBe(before); expect(screen.getAllByRole("dialog")).toHaveLength(1);
  closeDetails(); await waitFor(() => expect(trigger).toHaveFocus());
  openControls(); expect(screen.getByLabelText(/Rationale/)).toHaveValue("Reviewed the source evidence.");
  expect(screen.getByLabelText(/Reviewer name or label/)).toHaveValue("Local analyst");
  closeDetails(); fireEvent.click(screen.getAllByRole("button", {name: /View supporting reports/})[0]);
  const candidate = screen.getByRole("dialog"); expect(candidate).toHaveTextContent(`Reports for ${evidence.candidates[0].canonical_clock}`);
  expect(candidate).toHaveTextContent("Supports selected value"); expect(candidate).toHaveTextContent("Conflicts with selected value");
  closeDetails(); expect(postCalls("/review")).toHaveLength(0); expect(postCalls("/investigations")).toHaveLength(0);
});

it("closes read-only detail before a browser-history draft warning, retaining only one modal and the same draft", async () => {
  const {router} = mount("/investigate?dataset=7&view=table"); await screen.findByRole("table", {name: "Cases"});
  fireEvent.click(screen.getByRole("link", {name: /Open case for ZZ-1/})); await ready(); reviewer(); rationale();
  openSources(); await screen.findByRole("dialog");
  await act(async () => {await router.navigate(-1);});
  await waitFor(() => expect(screen.getAllByRole("dialog")).toHaveLength(1));
  expect(screen.getByRole("dialog")).toHaveTextContent("Leave your unfinished review?");
  fireEvent.click(screen.getByRole("button", {name: "Continue editing"}));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument(); openControls();
  expect(screen.getByLabelText(/Rationale/)).toHaveValue("Reviewed the source evidence.");
  expect(screen.getByRole("dialog")).toHaveTextContent("Record your review"); expect(postCalls("/review")).toHaveLength(0);
});

it("distinguishes unavailable history from an empty history without retrying on panel open", async () => {
  scenario.custom = url => url.pathname.endsWith("/review/history") ? json({detail: "History read unavailable."}, 503) : null;
  mount(); await ready(); closeDetails(); const count = vi.mocked(fetch).mock.calls.length;
  fireEvent.click(screen.getByRole("button", {name: "View review history"}));
  expect(screen.getByRole("dialog")).toHaveTextContent("Review history is unavailable.");
  expect(screen.queryByText("No human decisions recorded.")).not.toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(count); closeDetails();
  openControls(); expect(screen.getByRole("button", {name: "Save review"})).toBeEnabled();
});
