import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { type Investigation, currentProposal } from "./contracts";
import {scenario, evidence, id, second, proposal, json, mount, postCalls, closeDetails, openControls, openAI, openReviewDetails, aiButton, modelExplanation, ready, reviewer} from "./test-support";

it("does not post AI or review on load and provides human review without configured AI", async () => {
  scenario.ai = {status: "unavailable", investigation: proposal("unavailable")}; mount(); await ready();
  expect(postCalls("/investigations")).toHaveLength(0); expect(postCalls("/review")).toHaveLength(0);
  expect(screen.queryByRole("option", {name: "Accept current AI proposal"})).not.toBeInTheDocument();
  reviewer(); fireEvent.click(screen.getByRole("button", {name: "Save review"}));
  await screen.findByText(/Review saved/); expect(scenario.events[0].action).toBe("unresolved"); expect(scenario.events[0].candidate_id).toBeNull();
});

it.each(["proposed", "abstained"] as const)("shows the current %s assessment and uncertainty beside independent human review", async status => {
  scenario.ai = {status, investigation: proposal(status)}; mount(); await ready(); closeDetails();
  const assessment = screen.getByRole("region", {name: "AI assessment"});
  expect(within(assessment).getByText(scenario.ai.investigation!.recommendation!.explanation)).toBeInTheDocument();
  expect(within(assessment).getByText(scenario.ai.investigation!.recommendation!.uncertainty, {exact: false})).toBeInTheDocument();
  expect(screen.getByRole("region", {name: "System findings"})).toBeInTheDocument();
  expect(screen.getByRole("region", {name: "Your review"})).toHaveTextContent("No current approved value");
  expect(postCalls("/investigations")).toHaveLength(0); expect(postCalls("/review")).toHaveLength(0);
});

it("keeps stale model explanations in details rather than presenting them as a current assessment", async () => {
  scenario.ai = {status: "stale", investigation: proposal("stale")}; mount(); await ready(); closeDetails();
  const assessment = screen.getByRole("region", {name: "AI assessment"});
  expect(assessment).toHaveTextContent("historical or stale evidence");
  expect(within(assessment).queryByText(/Synthetic model explanation/)).not.toBeInTheDocument();
  openAI(); expect(within(screen.getByRole("dialog")).getByText(/Synthetic model explanation/)).toBeInTheDocument();
});

it("requests AI explicitly with a digest/request ID, then accepts only the current proposal", async () => {
  mount(); await ready(); fireEvent.click(aiButton());
  await modelExplanation();
  const body = JSON.parse(postCalls("/investigations")[0][1]!.body as string);
  expect(body).toEqual({expected_evidence_digest: evidence.evidence_digest, request_id: expect.any(String)});
  openAI(); expect(screen.getByText(/Observation synthetic-0 · Source source-0/)).toBeInTheDocument();
  closeDetails(); openControls(); fireEvent.change(screen.getByLabelText("Review action"), {target: {value: "accept"}}); reviewer(); fireEvent.click(screen.getByRole("button", {name: "Save review"}));
  await screen.findByText(/Review saved/);
  const decision = JSON.parse(postCalls("/review")[0][1]!.body as string);
  expect(decision).toMatchObject({action: "accept", investigation_id: "investigation-1", expected_revision: 0, expected_evidence_digest: evidence.evidence_digest}); expect(decision).not.toHaveProperty("candidate_id");
  openReviewDetails(); await waitFor(() => expect(screen.getByText(/Server revision 1/)).toBeInTheDocument());
});

it.each(["abstained", "unavailable", "invalid_response", "failed", "stale", "ineligible"] as const)("keeps AI %s distinct and prevents accepting it", async status => {
  scenario.ai = {status, investigation: proposal(status)}; mount(); await ready();
  expect(screen.queryByRole("option", {name: "Accept current AI proposal"})).not.toBeInTheDocument();
  expect(screen.getAllByText(status.replace(/_/g, " ")).length).toBeGreaterThan(0);
  if (status === "abstained") expect(screen.getByText(/Not enough evidence to suggest a value/)).toBeInTheDocument();
});

it("polls a running investigation with GET only and stops at completion", async () => {
  vi.useFakeTimers(); scenario.ai = {status: "running", investigation: proposal("running")}; mount(); await act(async () => {}); openControls();
  expect(aiButton()).toBeDisabled();
  scenario.ai = {status: "proposed", investigation: proposal()}; await act(async () => {await vi.advanceTimersByTimeAsync(2000);});
  openAI(); expect(within(screen.getByRole("dialog")).getByText(/Synthetic model explanation/)).toBeInTheDocument(); closeDetails();
  const count = vi.mocked(fetch).mock.calls.length; await act(async () => {await vi.advanceTimersByTimeAsync(10000);}); expect(vi.mocked(fetch).mock.calls).toHaveLength(count); expect(postCalls("/investigations")).toHaveLength(0);
});

it("retries uncertain AI with the same ID and blocks duplicate clicks while waiting", async () => {
  let reject!: (error: Error) => void;
  scenario.custom = (url, options) => url.pathname.endsWith("/investigations") && options?.method === "POST" ? new Promise((_resolve, fail) => {reject = fail;}) : null;
  mount(); await ready(); const button = aiButton(); fireEvent.click(button); fireEvent.click(button);
  await waitFor(() => expect(postCalls("/investigations")).toHaveLength(1)); await act(async () => reject(new TypeError("disconnected")));
  scenario.custom = null; fireEvent.click(screen.getByRole("button", {name: "Retry same AI request"})); await modelExplanation();
  expect(postCalls("/investigations")[0][1]!.body).toBe(postCalls("/investigations")[1][1]!.body);
});

it("shows AI capacity errors without submitting a review", async () => {
  scenario.custom = (url, options) => url.pathname.endsWith("/investigations") && options?.method === "POST" ? json({detail: "AI capacity exhausted. Retry later."}, 429) : null;
  mount(); await ready(); fireEvent.click(aiButton()); await screen.findByText(/capacity exhausted/); expect(postCalls("/review")).toHaveLength(0); openControls(); expect(screen.getByRole("button", {name: "Save review"})).toBeEnabled();
});

it("refuses cross-scope or digest-mismatched AI proposals as current", () => {
  const valid = proposal(); expect(currentProposal({status: "proposed", investigation: valid}, evidence)).toEqual(valid);
  for (const change of [{job_id: 8}, {discrepancy_id: "other"}, {evidence_digest: "wrong"}, {current: false}, {recommendation: {...valid.recommendation!, candidate_id: "other-candidate"}}]) expect(currentProposal({status: "proposed", investigation: {...valid, ...change}}, evidence)).toBeNull();
});

it("bounds running GET polling without another provider call", async () => {
  vi.useFakeTimers(); scenario.ai = {status: "running", investigation: proposal("running")}; mount(); await act(async () => {});
  await act(async () => {await vi.advanceTimersByTimeAsync(92000);});
  expect(screen.getByText(/Automatic investigation checks stopped/)).toBeInTheDocument();
  const count = vi.mocked(fetch).mock.calls.length; await act(async () => {await vi.advanceTimersByTimeAsync(20000);}); expect(vi.mocked(fetch).mock.calls).toHaveLength(count); expect(postCalls("/investigations")).toHaveLength(0);
});

it("refreshes changed evidence after an AI 409 without retrying the provider automatically", async () => {
  let changed = false; const newDigest = `sha256:${"f".repeat(64)}`;
  scenario.custom = (url, options) => {
    if (url.pathname.endsWith("/investigations") && options?.method === "POST") {changed = true; return json({detail: "Evidence changed."}, 409);}
    if (changed && url.pathname.endsWith(id)) return json({...evidence, evidence_digest: newDigest});
    if (changed && options?.method !== "POST" && url.pathname.endsWith("/review")) return json({...scenario.current, evidence_digest: newDigest});
    return null;
  };
  mount(); await ready(); fireEvent.click(aiButton()); await screen.findByText("Evidence changed."); await ready();
  expect(postCalls("/investigations")).toHaveLength(1); reviewer(); fireEvent.click(screen.getByRole("button", {name: "Save review"})); await screen.findByText(/Review saved/);
  expect(JSON.parse(postCalls("/review")[0][1]!.body as string).expected_evidence_digest).toBe(newDigest);
});

it("disables an ineligible agreement case without calling the provider", async () => {
  scenario.custom = url => url.pathname.endsWith(id) ? json({...evidence, flags: {...evidence.flags, confirmed_conflict: false, has_ambiguous: false, has_unsupported: false, incomparable_supported_values: false}}) : null;
  mount(); await ready(); expect(aiButton()).toBeDisabled(); expect(screen.getByText(/not eligible for AI investigation/)).toBeInTheDocument(); expect(postCalls("/investigations")).toHaveLength(0);
});

it("protects a pending AI request from navigation and never mixes its output", async () => {
  let resolve!: (response: Response) => void; let signal: AbortSignal | null | undefined;
  scenario.custom = (url, options) => url.pathname.endsWith("/investigations") && options?.method === "POST" ? new Promise(done => {resolve = done; signal = options.signal;}) : null;
  const {router} = mount(); await ready(); fireEvent.click(aiButton()); await waitFor(() => expect(resolve).toBeDefined());
  await act(async () => {await router.navigate("/investigate?dataset=7&discrepancy=second-discrepancy");}); await screen.findByRole("dialog"); expect(signal?.aborted).toBe(false);
  expect(screen.queryByRole("button", {name: "Discard changes and leave"})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", {name: "Continue editing"}));
  await act(async () => resolve(json(proposal()))); await modelExplanation();
  await act(async () => {await router.navigate("/investigate?dataset=7&discrepancy=second-discrepancy");});
  await screen.findByRole("heading", {name: `Flight ${second.flight}`}); expect(screen.queryByText(/Synthetic model explanation/)).not.toBeInTheDocument();
});

it("shows not-requested AI in a contextual view without calling a provider or mounting nested details", async () => {
  mount(); await ready(); openAI();
  expect(screen.getByRole("dialog")).toHaveTextContent("No AI assessment has been requested for this case.");
  expect(screen.getByRole("dialog").querySelector("details")).toBeNull(); closeDetails();
  expect(postCalls("/investigations")).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", {name: "View review history (0)"}));
  expect(screen.getByRole("dialog")).toHaveTextContent("No human decisions recorded."); closeDetails();
  openControls(); expect(screen.getByRole("button", {name: "Save review"})).toBeEnabled();
});

it.each([503, 403, 409, 422])("retains a committed AI request after a lost response and HTTP %s retry failure", async status => {
  let calls = 0; let charged = 0; let receipt: Investigation;
  scenario.custom = (url, options) => {
    if (!url.pathname.endsWith("/investigations") || options?.method !== "POST") return null;
    const body = JSON.parse(options.body as string);
    if (++calls === 1) {
      charged++; receipt = {...proposal(), request_id: body.request_id};
      scenario.ai = {status: "proposed", investigation: receipt};
      throw new TypeError("Response lost after provider result was committed");
    }
    if (calls === 2) return json({detail: "Synthetic retry could not confirm the committed assessment."}, status);
    return json(receipt);
  };
  mount(); await ready(); fireEvent.click(aiButton());
  await screen.findByText(/outcome is uncertain/);
  fireEvent.click(screen.getByRole("button", {name: "Retry same AI request"}));
  await screen.findByText(/Synthetic retry could not confirm/);
  expect(screen.getByText(/Synthetic retry could not confirm/)).toHaveTextContent("The outcome is uncertain.");
  expect(calls).toBe(2);
  expect(screen.getByRole("button", {name: "Retry same AI request"})).toBeEnabled();
  fireEvent.click(screen.getByRole("button", {name: "Retry same AI request"}));
  await modelExplanation();
  expect(charged).toBe(1);
  expect(new Set(postCalls("/investigations").map(([, options]) => options!.body)).size).toBe(1);
});

it("reports an initial AI authorization rejection without inventing an uncertain write or retrying", async () => {
  scenario.custom = (url, options) => url.pathname.endsWith("/investigations") && options?.method === "POST" ? json({detail: "AI request forbidden."}, 403) : null;
  mount(); await ready(); fireEvent.click(aiButton());
  expect(await screen.findByText("AI request forbidden.")).toBeVisible();
  expect(screen.queryByRole("button", {name: "Retry same AI request"})).not.toBeInTheDocument();
  expect(screen.queryByText(/outcome is uncertain/)).not.toBeInTheDocument();
  expect(postCalls("/investigations")).toHaveLength(1);
});
