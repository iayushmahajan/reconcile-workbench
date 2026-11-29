import {flightJob, emptyReview, investigation as proposal, json, reviewDecision, unexpectedRequest} from "../../test/flights";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, expect, vi } from "vitest";
import { applicationRoutes } from "../../routes";
import fixture from "../../../scripts/fixtures/investigation.json";
import { type Decision, type Evidence, type LatestAI, type Review, type ReviewRequest } from "./contracts";
export const evidence = fixture as unknown as Evidence;
export const id = evidence.discrepancy_id;
export const path = `/investigate?dataset=7&discrepancy=${id}`;
export const summary = {...evidence, candidate_count: evidence.candidates.length};
export const second = {...evidence, discrepancy_id: "second-discrepancy", flight: "ZZ-2-CCC-DDD", evidence_digest: `sha256:${"b".repeat(64)}`};
export const job = flightJob({filename_original: "synthetic-flights.csv", observation_count: 26});
export const scenario: {current: Review; ai: LatestAI; events: Decision[]; custom: ((url: URL, options?: RequestInit) => Promise<Response | null> | Response | null) | null} = {current: emptyReview(), ai: {status: "not_requested", investigation: null}, events: [], custom: null};
let routers: ReturnType<typeof createMemoryRouter>[] = [];
export function mount(url = path) {
  const router = createMemoryRouter(applicationRoutes, {initialEntries: [url], future: {v7_relativeSplatPath: true}}); routers.push(router);
  return {router, ...render(<RouterProvider router={router} future={{v7_startTransition: true}} />)};
}
export const postCalls = (suffix: string) => vi.mocked(fetch).mock.calls.filter(([url, options]) => String(url).endsWith(suffix) && options?.method === "POST");
export function record(body: ReviewRequest) { return reviewDecision(body, evidence, scenario.current.revision + 1); }
beforeEach(() => {
  scenario.current = emptyReview(); scenario.ai = {status: "not_requested", investigation: null}; scenario.events = []; scenario.custom = null;
  vi.stubGlobal("matchMedia", vi.fn(() => ({matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn()})));
  vi.stubGlobal("scrollTo", vi.fn()); Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("fetch", vi.fn(async (input: string, options?: RequestInit) => {
    const url = new URL(input); const intercepted = await scenario.custom?.(url, options); if (intercepted) return intercepted;
    const method = options?.method ?? "GET";
    if (method !== "GET" && !(method === "POST" && /\/(review|investigations)$/.test(url.pathname))) return unexpectedRequest(input, options);
    if (url.pathname === "/api/v1/flights/jobs") return json({jobs: [job], total: 1, page: 1, page_size: 15});
    if (url.pathname.endsWith("/exports/snapshot")) return json({job_id: 7, snapshot_digest: evidence.evidence_digest, field_count: 40, ungroupable_observation_count: 1});
    if (url.pathname.endsWith("/exports")) return json({exports: [], total: 0, page: 1, page_size: 5});
    if (/\/jobs\/7$/.test(url.pathname)) return json(job);
    if (url.pathname === "/api/v1/flights/jobs/8") return json({detail: "Synthetic target import does not exist."}, 404);
    if (/\/discrepancies$/.test(url.pathname) && url.searchParams.get("page_size") === "1") return json({job_id: 7, discrepancies: [summary], total: url.searchParams.get("kind") === "all" ? 40 : 31, page: 1, page_size: 1, ungroupable_observation_count: 1});
    if (/\/discrepancies$/.test(url.pathname)) return json({job_id: 7, discrepancies: [summary, {...summary, ...second, candidate_count: 2}], total: 31, page: Number(url.searchParams.get("page")), page_size: 15, ungroupable_observation_count: 1, raw_observations_url: "unused"});
    if (url.pathname.endsWith("/review/history")) return json({events: scenario.events, total: scenario.events.length, page: Number(url.searchParams.get("page")), page_size: 5});
    if (url.pathname.endsWith("/review")) {
      if (options?.method === "POST") {
        const body = JSON.parse(options.body as string) as ReviewRequest; const event = record(body); scenario.events.push(event);
        scenario.current = {...scenario.current, revision: event.revision, state: ({accept: "accepted", override: "overridden", reject: "rejected", unresolved: "unresolved"} as const)[body.action], decision: event, resolution: event.resolution};
        return json(event);
      }
      return json(scenario.current);
    }
    if (url.pathname.endsWith("/investigations")) {
      if (options?.method === "POST") {scenario.ai = {status: "proposed", investigation: proposal()}; return json(scenario.ai.investigation);}
      return json(scenario.ai);
    }
    if (url.pathname.includes("/investigations/")) return json(scenario.ai.investigation);
    if (url.pathname.endsWith("second-discrepancy") || url.pathname.endsWith(id)) return json(url.pathname.endsWith("second-discrepancy") ? second : evidence);
    return unexpectedRequest(input, options);
  }));
});
afterEach(() => {routers.forEach(r => r.dispose()); routers = []; vi.useRealTimers(); vi.unstubAllGlobals(); Reflect.deleteProperty(Element.prototype, "scrollIntoView");});
export function closeDetails() {
  const button = screen.queryByRole("button", {name: "Close details"}); if (button) fireEvent.click(button);
  const keep = screen.queryByRole("button", {name: "Keep draft and view case"}); if (keep) fireEvent.click(keep);
}
export function openControls() {
  if (screen.queryByRole("heading", {name: "Record your review"})) return;
  closeDetails(); const node = screen.queryByRole("button", {name: /^(Record a review|Resume review)$/}); if (node) fireEvent.click(node);
}
export function openAI() { closeDetails(); fireEvent.click(screen.getByRole("button", {name: "View AI assessment"})); }
export function openReviewDetails() { closeDetails(); fireEvent.click(screen.getByRole("button", {name: "View review details"})); }
export function openSources() { closeDetails(); fireEvent.click(screen.getByRole("button", {name: /View source records/})); }
export function aiButton() { closeDetails(); return screen.getByRole("button", {name: "Investigate with AI"}); }
export async function modelExplanation() { openAI(); await within(screen.getByRole("dialog")).findByText(/Synthetic model explanation/); closeDetails(); }
export async function ready() {await screen.findByText("Your review", {selector: "h3"}); openControls(); await waitFor(() => expect(screen.getByRole("button", {name: "Save review"})).toBeEnabled());}
export function reviewer() {openControls(); fireEvent.change(screen.getByLabelText(/Reviewer name or label/), {target: {value: "Local analyst"}});}
export function rationale() {openControls(); fireEvent.change(screen.getByLabelText(/Rationale/), {target: {value: "Reviewed the source evidence."}});}


export {emptyReview, json, proposal};
