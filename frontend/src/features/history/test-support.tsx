import {flightJob, exportReceipt as exported, json, unexpectedRequest} from "../../test/flights";
import { fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, vi } from "vitest";
import { applicationRoutes } from "../../routes";
import evidence from "../../../scripts/fixtures/investigation.json";
import { type ReviewedExport } from "./contracts";
export const digest = `sha256:${"b".repeat(64)}`;
export const job = flightJob();
export const id = evidence.discrepancy_id;


export const scenario: {entries: ReviewedExport[]; total: number; custom: ((url: URL, options?: RequestInit) => Response | null | Promise<Response | null>) | null} = {entries: [], total: 31, custom: null};
let routers: ReturnType<typeof createMemoryRouter>[] = [];
export function mount(url = "/history?dataset=7") {const router = createMemoryRouter(applicationRoutes, {initialEntries: [url], future: {v7_relativeSplatPath: true}}); routers.push(router); return {router, ...render(<RouterProvider router={router} future={{v7_startTransition: true}} />)};}
export const posts = () => vi.mocked(fetch).mock.calls.filter(([, options]) => options?.method === "POST");
beforeEach(() => {
  sessionStorage.clear();
  scenario.entries = []; scenario.total = 31; scenario.custom = null;
  vi.stubGlobal("matchMedia", vi.fn(() => ({matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn()})));
  vi.stubGlobal("scrollTo", vi.fn()); Element.prototype.scrollIntoView = vi.fn();
  URL.createObjectURL = vi.fn(() => "blob:synthetic-export"); URL.revokeObjectURL = vi.fn(); vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn(async (input: string, options?: RequestInit) => {
    const url = new URL(input); const response = await scenario.custom?.(url, options); if (response) return response;
    if (options?.method && options.method !== "GET" && !(options.method === "POST" && url.pathname.endsWith("/exports"))) return unexpectedRequest(input, options);
    if (url.pathname === "/api/v1/flights/jobs") return json({jobs: [job], total: scenario.total, page: Number(url.searchParams.get("page")), page_size: 15});
    if (url.pathname.endsWith("/snapshot")) return json({job_id: 7, snapshot_digest: digest, field_count: 4, ungroupable_observation_count: 1});
    if (url.pathname.includes("/download/")) return new Response("abc");
    if (url.pathname.endsWith("/exports")) {
      if (options?.method === "POST") {const item = exported(JSON.parse(options.body as string).request_id); scenario.entries.unshift(item); return json(item);}
      return json({exports: scenario.entries, total: scenario.entries.length, page: Number(url.searchParams.get("page")), page_size: 5});
    }
    if (url.pathname.endsWith("/discrepancies")) return json({job_id: 7, discrepancies: [evidence], total: 1, page: Number(url.searchParams.get("page")), page_size: 15, ungroupable_observation_count: 1});
    if (url.pathname.endsWith("/review/history")) return json({events: [], total: 0, page: 1, page_size: 5});
    if (url.pathname.endsWith("/review")) return json({job_id: 7, discrepancy_id: id, evidence_digest: evidence.evidence_digest, state: "unreviewed", stale: false, revision: 0, decision: null, resolution: null, reviewer_identity_verified: false});
    if (url.pathname === "/api/v1/flights/jobs/7") return json(job);
    return unexpectedRequest(input, options);
  }));
});
afterEach(() => {routers.forEach(r => r.dispose()); routers = []; vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); Reflect.deleteProperty(Element.prototype, "scrollIntoView");});
export async function ready() {await screen.findByText(/Current snapshot: 4 fields/);}
export function acknowledge() {fireEvent.click(screen.getByRole("checkbox", {name: /I understand/}));}

export {exported, json, evidence};
