import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import {scenario, job, id, json, evidence, mount, posts, ready} from "./test-support";
import {vi} from "vitest";

it.each(["blocked", "missing"])("shows source history without reconciliation actions or requests when readiness is %s", async state => {
  const unready = {...job, reconciliation_readiness: state === "blocked" ? {status: "blocked", reason: "observation_limit", message: "Import smaller datasets with at most 5,000 observations."} : undefined};
  scenario.custom = url => url.pathname === "/api/v1/flights/jobs/7" ? json(unready) : url.pathname === "/api/v1/flights/jobs" ? json({jobs: [unready], total: 1, page: 1, page_size: 15}) : null;
  mount("/history?dataset=7");
  await screen.findByRole("heading", {name: "Reconciliation unavailable"});
  expect(screen.getByRole("link", {name: "View source dataset"})).toHaveAttribute("href", "/datasets?dataset=7");
  expect(screen.queryByRole("button", {name: "Create frozen export"})).not.toBeInTheDocument();
  expect(screen.queryByRole("link", {name: /^Investigate this dataset$/})).not.toBeInTheDocument();
  expect(within(await screen.findByRole("region", {name: "Flights import history"})).queryByRole("link", {name: /^Investigate$/})).not.toBeInTheDocument();
  expect(vi.mocked(fetch).mock.calls.every(([url]) => !/\/(discrepancies|exports)(?:[/?]|$)/.test(String(url)))).toBe(true);
});

it("loads bounded Flights history, filters and paginates using URLs", async () => {
  const {router} = mount("/history"); await screen.findByRole("button", {name: "#7 · synthetic.csv"});
  expect(screen.getByRole("button", {name: "Previous imports"})).toBeDisabled();
  fireEvent.click(screen.getByRole("button", {name: "Next imports"})); await screen.findByText("Page 2 · 31 imports");
  fireEvent.change(screen.getByLabelText("Processing status"), {target: {value: "failed"}}); await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining("page=1&page_size=15&status=failed"), expect.anything()));
  fireEvent.click(screen.getByRole("button", {name: "#7 · synthetic.csv"})); await ready(); expect(router.state.location.search).toContain("dataset=7");
});

it("distinguishes loading, empty history and absence of benchmark claims", async () => {
  scenario.custom = url => url.pathname === "/api/v1/flights/jobs" ? json({jobs: [], total: 0, page: 1, page_size: 15}) : null;
  mount("/history"); expect(screen.getByRole("status")).toHaveTextContent("Loading Flights"); await screen.findByText(/No datasets yet/);
  expect(screen.queryByText(/accuracy|precision|F1/i)).not.toBeInTheDocument();
  expect(screen.queryByRole("button", {name: "Previous imports"})).not.toBeInTheDocument();
  expect(screen.queryByRole("button", {name: "Next imports"})).not.toBeInTheDocument();
  expect(posts()).toHaveLength(0);
});

it("does not turn a failed history request into empty history", async () => {
  scenario.custom = url => url.pathname === "/api/v1/flights/jobs" ? json({detail: "History unavailable"}, 503) : null;
  mount("/history"); expect(await screen.findByRole("alert")).toHaveTextContent("History unavailable"); expect(screen.queryByText(/No datasets yet/)).not.toBeInTheDocument();
});

it("handles network errors, malformed responses and invalid dataset IDs", async () => {
  scenario.custom = url => {if (url.pathname === "/api/v1/flights/jobs") throw new TypeError("offline"); return null;}; mount("/history?dataset=bad&job=1");
  await screen.findByText(/backend could not be reached/); expect(screen.getByText(/Invalid dataset identifier/)).toBeInTheDocument();
  scenario.custom = url => url.pathname === "/api/v1/flights/jobs" ? json({jobs: "not a list"}) : null;
  fireEvent.click(screen.getByRole("button", {name: "Refresh imports"})); await screen.findByText("Inconsistent Flights history response.");
});

it.each(["pending", "queued", "processing", "failed"])("shows %s as an import state without creating exports", async status => {
  scenario.custom = url => /\/jobs\/7$/.test(url.pathname) ? json({...job, status, error_message: status === "failed" ? "Invalid observation IDs." : null}) : null;
  mount(); await screen.findByText("Review and export creation require a completed import."); expect(screen.queryByRole("button", {name: "Create frozen export"})).not.toBeInTheDocument(); expect(posts()).toHaveLength(0);
});

it("retrieves one selected field's current review and superseded history", async () => {
  const event = {id: "event-old", job_id: 7, discrepancy_id: id, action: "unresolved", revision: 1, resolution: null, reviewer_label: "Local analyst", rationale: "Previous uncertainty", created_at: "2026-01-01", evidence_digest: evidence.evidence_digest, candidate_id: null, investigation_id: null, manual_value: null};
  scenario.custom = url => url.pathname.endsWith("/review/history") ? json({events: [event], total: 1, page: 1, page_size: 5}) : url.pathname.endsWith("/review") ? json({job_id: 7, discrepancy_id: id, state: "overridden", stale: false, revision: 2, evidence_digest: evidence.evidence_digest, decision: {...event, id: "current"}, resolution: {canonical_clock: "14:40"}}) : null;
  const {router} = mount(`/history?dataset=7&discrepancy=${id}`); await screen.findByText("Superseded event"); expect(screen.getByText("overridden")).toBeInTheDocument(); expect(screen.getByText("Revision 2 · 14:40")).toBeInTheDocument();
  expect(screen.getByRole("link", {name: "Inspect evidence or revise this field"})).toHaveAttribute("href", `/investigate?dataset=7&discrepancy=${id}`);
  expect(router.state.location.search).toContain(id);
});

it("aborts abandoned dataset requests and does not display stale responses", async () => {
  let signal: AbortSignal | null | undefined;
  scenario.custom = (url, options) => /\/jobs\/7$/.test(url.pathname) ? new Promise((_resolve, reject) => {signal = options?.signal; signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));}) : null;
  const {unmount} = mount(); await waitFor(() => expect(signal).toBeDefined()); unmount(); expect(signal?.aborted).toBe(true);
});

it("does not label a newly arrived concurrent revision as superseded", async () => {
  scenario.custom = url => url.pathname.endsWith('/review/history') ? json({events: [{id: 'new', job_id: 7, discrepancy_id: id, action: 'unresolved', revision: 2, resolution: null, reviewer_label: 'Local analyst', rationale: '', created_at: '2026-01-01', manual_value: null}], total: 1, page: 1, page_size: 5}) : null;
  mount(`/history?dataset=7&discrepancy=${id}`); await screen.findByText('Newer event · refresh review'); expect(screen.queryByText('Superseded event')).not.toBeInTheDocument();
});
