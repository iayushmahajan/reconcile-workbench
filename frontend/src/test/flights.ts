import responses from "../../scripts/fixtures/flights-responses.json";
import {afterEach, expect} from "vitest";
import type { FlightsJob } from "../features/datasets/flights";
import type { Decision, Evidence, Investigation, Review, ReviewRequest } from "../features/investigate/contracts";
import type { ReviewedExport } from "../features/history/contracts";

// These complete representative responses are also validated by backend contract tests.
export const flightJob = (overrides: Partial<FlightsJob> = {}): FlightsJob => ({...responses.job, ...overrides} as FlightsJob);
export const emptyReview = (): Review => structuredClone(responses.review) as Review;
export const exportReceipt = (request_id = responses.export.request_id): ReviewedExport => ({...structuredClone(responses.export), request_id});
export const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), {status, headers: {"Content-Type": "application/json"}});

export function investigation(status: Investigation["status"] = "proposed"): Investigation {
  const result = structuredClone(responses.investigation) as Investigation;
  result.status = result.stored_status = status;
  result.current = status !== "stale";
  if (status === "abstained") result.recommendation = {recommendation: "abstain", candidate_id: null, supporting_claim_ids: [], contradicting_claim_ids: [], explanation: "The supplied evidence is insufficient.", uncertainty: "No reliable distinction."};
  else if (!["proposed", "stale"].includes(status)) result.recommendation = null;
  result.error_code = ({unavailable: "unconfigured", invalid_response: "invalid_response", failed: "provider_timeout"} as Record<string, string>)[status] ?? null;
  return result;
}

// The caller supplies a manual result; this fixture builder does not normalize clocks.
export function reviewDecision(body: ReviewRequest, evidence: Evidence, revision: number, manualClock = "14:40"): Decision {
  const candidate = evidence.candidates.find(c => c.candidate_id === body.candidate_id) ?? evidence.candidates[0];
  const approves = body.action === "accept" || body.action === "override";
  return {...structuredClone(responses.decision), ...body,
    id: `decision-${revision}`, job_id: evidence.job_id, discrepancy_id: evidence.discrepancy_id,
    flight: evidence.flight, field: evidence.field, evidence_digest: evidence.evidence_digest, revision,
    candidate_id: body.action === "unresolved" || body.manual_value ? null : candidate.candidate_id,
    investigation_id: body.investigation_id ?? null, manual_value: body.manual_value ?? null,
    resolution: !approves ? null : body.manual_value
      ? {origin: "human_assertion", canonical_clock: manualClock, precision: "minute", qualifiers: [], supporting_observation_ids: [], supporting_source_ids: []}
      : {origin: "observed_candidate", canonical_clock: candidate.canonical_clock, precision: candidate.precision, qualifiers: candidate.qualifiers, supporting_observation_ids: candidate.supporting_observation_ids, supporting_source_ids: candidate.supporting_source_ids},
  } as Decision;
}

const unexpected: string[] = [];
afterEach(() => expect(unexpected.splice(0), "Unexpected mocked API requests").toEqual([]));
export function unexpectedRequest(input: string | URL, options?: RequestInit): never {
  const message = `${options?.method ?? "GET"} ${input}`;
  unexpected.push(message);
  throw new Error(`Unexpected mocked API request: ${message}`);
}
