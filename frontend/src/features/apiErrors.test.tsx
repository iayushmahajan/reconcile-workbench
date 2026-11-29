import {fireEvent, render, screen, waitFor} from "@testing-library/react";
import {createMemoryRouter, RouterProvider} from "react-router-dom";
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {applicationRoutes} from "../routes";
import {readExportRequest} from "./history/exportRecovery";

const digest = `sha256:${"b".repeat(64)}`;
const job = {id: 7, job_kind: "raha_flights_v1", reconciliation_readiness: {status: "ready", reason: null, message: null}, contract_version: 1, status: "completed", filename_original: "synthetic.csv", filename_input_saved: "owned.csv", input_sha256: "a".repeat(64), file_size: 100, created_at: "2026-01-01", processed_at: "2026-01-01", attempts: 1, duration_ms: 1, observation_count: 1, observations_available: true, issues: [], error_message: null};
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), {status, headers: {"Content-Type": "application/json"}});
let custom: (url: URL, options?: RequestInit) => Response | null;
let routers: ReturnType<typeof createMemoryRouter>[] = [];
function mount(path: string) {
  const router = createMemoryRouter(applicationRoutes, {initialEntries: [path], future: {v7_relativeSplatPath: true}});
  routers.push(router); render(<RouterProvider router={router} future={{v7_startTransition: true}} />);
}
const posts = () => vi.mocked(fetch).mock.calls.filter(([, options]) => options?.method === "POST");
beforeEach(() => {
  sessionStorage.clear(); custom = () => null;
  vi.stubGlobal("matchMedia", vi.fn(() => ({matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn()})));
  vi.stubGlobal("scrollTo", vi.fn()); Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("fetch", vi.fn(async (input: string, options?: RequestInit) => {
    const url = new URL(input); const response = custom(url, options); if (response) return response;
    if (url.pathname === "/api/v1/flights/jobs") return json({jobs: [job], total: 1, page: 1, page_size: 15});
    if (url.pathname.endsWith("/snapshot")) return json({job_id: 7, snapshot_digest: digest, field_count: 4, ungroupable_observation_count: 0});
    if (url.pathname.endsWith("/exports")) return json({exports: [], total: 0, page: 1, page_size: 5});
    if (url.pathname.endsWith("/observations")) return json({job_id: 7, observations: [], total: 0, page: 1, page_size: 25});
    return json(job);
  }));
});
afterEach(() => {routers.forEach(router => router.dispose()); routers = []; vi.unstubAllGlobals(); vi.restoreAllMocks(); Reflect.deleteProperty(Element.prototype, "scrollIntoView");});

const consumers = [
  {name: "Investigation", path: "/investigate?dataset=7", endpoint: "/api/v1/flights/jobs/7"},
  {name: "History", path: "/history", endpoint: "/api/v1/flights/jobs"},
  {name: "Datasets", path: "/datasets?dataset=7", endpoint: "/api/v1/flights/jobs/7"},
  {name: "Exports", path: "/history?dataset=7", endpoint: "/api/v1/flights/jobs/7/exports/snapshot"},
];
it.each(consumers)("$name distinguishes a fetch failure from an application error", async ({path, endpoint}) => {
  custom = url => {if (url.pathname === endpoint) throw new TypeError("Failed to fetch"); return null;};
  mount(path); await screen.findByText(/backend could not be reached/);
  expect(screen.queryByText(/unexpected application error/)).not.toBeInTheDocument(); expect(posts()).toHaveLength(0);
});
it.each(consumers)("$name reports unreadable JSON without diagnosing a connection failure", async ({path, endpoint}) => {
  custom = url => url.pathname === endpoint ? new Response("<html>private diagnostic</html>") : null;
  mount(path); await screen.findByText(/backend returned an unreadable response/);
  expect(screen.queryByText(/backend could not be reached|private diagnostic/)).not.toBeInTheDocument(); expect(posts()).toHaveLength(0);
});
it.each(consumers)("$name preserves structured HTTP feedback", async ({path, endpoint}) => {
  custom = url => url.pathname === endpoint ? json({detail: "Access denied by test policy."}, 403) : null;
  mount(path); await screen.findByText(/Access denied by test policy/);
  expect(screen.queryByText(/backend could not be reached/)).not.toBeInTheDocument();
});
it.each(consumers.filter(({name}) => name !== "Exports"))("$name does not call a post-fetch TypeError a backend outage", async ({name, path, endpoint}) => {
  custom = url => {
    if (name === "Datasets" && url.pathname.endsWith("/observations")) return json({job_id: 7, observations: [null], total: 1, page: 1, page_size: 25});
    if (name !== "Datasets" && url.pathname === endpoint) return json(name === "History" ? {jobs: [null], total: 1, page: 1, page_size: 15} : null);
    return null;
  };
  mount(path); await screen.findByText(/unexpected application error/);
  expect(screen.queryByText(/backend could not be reached|Cannot read properties/)).not.toBeInTheDocument(); expect(posts()).toHaveLength(0);
});
it("does not classify a pre-POST export programming error as a connection failure or send a request", async () => {
  vi.spyOn(crypto, "randomUUID").mockImplementation(() => {throw new TypeError("private implementation detail");});
  mount("/history?dataset=7"); await screen.findByText(/Current snapshot: 4 fields/);
  fireEvent.click(screen.getByRole("checkbox", {name: /I understand/})); fireEvent.click(screen.getByRole("button", {name: "Create frozen export"}));
  await screen.findByText(/unexpected application error/);
  expect(screen.queryByText(/backend could not be reached|private implementation detail/)).not.toBeInTheDocument(); expect(posts()).toHaveLength(0);
});
it("retains the exact export identity after an unreadable POST response until an explicit successful retry", async () => {
  custom = (url, options) => {
    if (!url.pathname.endsWith("/exports") || options?.method !== "POST") return null;
    if (posts().length === 1) return new Response("invalid JSON");
    const body = JSON.parse(options.body as string);
    return json({id: "c".repeat(32), request_id: body.request_id, job_id: 7, snapshot_digest: body.expected_snapshot_digest, input_sha256: "a".repeat(64), policy_version: "flight_reviewed_export_v1", created_at: "2026-01-01", artifacts: Object.fromEntries(["reviewed", "exceptions", "provenance"].map(key => [key, {sha256: "d".repeat(64), bytes: 3}]))});
  };
  mount("/history?dataset=7"); await screen.findByText(/Current snapshot: 4 fields/);
  fireEvent.click(screen.getByRole("checkbox", {name: /I understand/})); fireEvent.click(screen.getByRole("button", {name: "Create frozen export"}));
  await screen.findByText(/unreadable response.*outcome is uncertain/);
  const original = JSON.parse(posts()[0][1]!.body as string);
  expect(readExportRequest(7)).toEqual(original); expect(posts()).toHaveLength(1); expect(screen.getByRole("checkbox")).toBeDisabled();
  fireEvent.click(screen.getByRole("button", {name: "Retry exact export request"})); await screen.findByText(/server recorded a frozen export/);
  expect(posts()).toHaveLength(2); expect(posts()[1][1]!.body).toBe(posts()[0][1]!.body);
  await waitFor(() => expect(readExportRequest(7)).toBeNull());
});
