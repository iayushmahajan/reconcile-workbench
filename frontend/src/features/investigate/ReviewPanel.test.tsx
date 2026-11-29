import {reviewDecision, json} from "../../test/flights";
import { createRef } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Dialog } from "../../components/ui/dialog";
import fixture from "../../../scripts/fixtures/investigation.json";
import { ReviewPanel } from "./ReviewPanel";
import { type Evidence, type Review } from "./contracts";

const evidence = fixture as unknown as Evidence;
const review: Review = {job_id: 7, discrepancy_id: evidence.discrepancy_id, evidence_digest: evidence.evidence_digest, state: "unreviewed", stale: false, revision: 0, decision: null, resolution: null, reviewer_identity_verified: false};
const manualError = "Manual replacement requires an explicit supported clock under normalization v1.";
const refresh = vi.fn(), onDraftChange = vi.fn();
function mount() {
  return render(<Dialog open><ReviewPanel evidence={evidence} ai={{status: "not_requested", investigation: null}} review={review} history={{events: [], total: 0, page: 1, page_size: 5}} errors={[]} ready refresh={refresh} setAI={vi.fn()} setHistory={vi.fn()} onDraftChange={onDraftChange} detail={{kind: "review-form"}} openDetail={vi.fn()} returnFocus={createRef<HTMLElement>()} /></Dialog>);
}
function field(label: string | RegExp) {return screen.getByLabelText(label);}
function edit(label: string | RegExp, value: string) {fireEvent.change(field(label), {target: {value}});}
function save() {fireEvent.click(screen.getByRole("button", {name: "Save review"}));}
function chooseManual(value = "") {
  edit("Review action", "override"); edit("Replacement origin", "manual");
  edit("Manual clock", value); edit("Reviewer name or label", "Local analyst"); edit(/Rationale/, "Evidence supports this judgment.");
}
function descriptions(node: HTMLElement) {
  const ids = node.getAttribute("aria-describedby")?.split(" ").filter(Boolean) ?? [];
  return ids.map(id => {const element = document.getElementById(id); expect(element).not.toBeNull(); return element!;});
}
beforeEach(() => {vi.clearAllMocks(); vi.stubGlobal("fetch", vi.fn());});
afterEach(() => vi.unstubAllGlobals());

it("associates an empty manual clock with its error and existing guidance, focuses it, and clears only its stale error on edit", () => {
  mount(); chooseManual(); const manual = field("Manual clock"); const id = manual.id;
  const guidance = descriptions(manual)[0];
  expect(guidance).toHaveTextContent("The server validates normalization v1; ambiguous values are rejected.");
  save(); expect(fetch).not.toHaveBeenCalled(); expect(manual).toHaveFocus();
  expect(manual).toHaveAttribute("aria-invalid", "true");
  expect(descriptions(manual)).toEqual([guidance, screen.getByText("Enter a manual clock.")]);
  expect(manual).toHaveAccessibleDescription(/A human assertion.*Enter a manual clock/);
  edit("Manual clock", "14:40");
  expect(manual).toHaveAttribute("aria-invalid", "false"); expect(manual.id).toBe(id);
  expect(descriptions(manual)).toEqual([guidance]); expect(screen.queryByText("Enter a manual clock.")).not.toBeInTheDocument();
  expect(onDraftChange).toHaveBeenLastCalledWith(true, false);
});

it("associates the existing server normalization rejection with the unchanged manual value", async () => {
  vi.mocked(fetch).mockResolvedValue(json({detail: manualError}, 422));
  mount(); chooseManual("9:22"); save(); await screen.findByText(manualError);
  const manual = field("Manual clock"), ids = descriptions(manual).map(node => node.id);
  expect(manual).toHaveFocus(); expect(manual).toHaveValue("9:22"); expect(manual).toHaveAttribute("aria-invalid", "true");
  expect(manual).toHaveAccessibleDescription(/A human assertion.*Manual replacement requires/);
  expect(fetch).toHaveBeenCalledTimes(1); expect(JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string).manual_value).toBe("9:22");
  edit("Manual clock", " 2:40 p.m. "); expect(manual).toHaveAttribute("aria-invalid", "false");
  expect(descriptions(manual).map(node => node.id)).toEqual([ids[0]]);
  expect(field("Reviewer name or label")).toHaveValue("Local analyst"); expect(field(/Rationale/)).toHaveValue("Evidence supports this judgment.");
});

it("collects required reviewer and rationale errors, preserves attribution guidance, and focuses the first invalid control in form order", () => {
  mount(); edit("Review action", "override"); edit("Supported candidate", evidence.candidates[0].candidate_id); save();
  const reviewer = field("Reviewer name or label"), rationale = field(/Rationale/);
  expect(fetch).not.toHaveBeenCalled(); expect(reviewer).toHaveFocus();
  expect(reviewer).toHaveAttribute("aria-invalid", "true"); expect(rationale).toHaveAttribute("aria-invalid", "true");
  expect(reviewer).toHaveAccessibleDescription("Local attribution, not a verified identity. Enter a reviewer name or label.");
  expect(rationale).toHaveAccessibleDescription("Explain your value selection or rejection.");
  edit("Reviewer name or label", "Local analyst"); expect(reviewer).toHaveAttribute("aria-invalid", "false"); expect(reviewer).toHaveAccessibleDescription("Local attribution, not a verified identity.");
  save(); expect(rationale).toHaveFocus(); edit(/Rationale/, "Reviewed available records.");
  expect(rationale).toHaveAttribute("aria-invalid", "false"); expect(rationale).not.toHaveAttribute("aria-describedby");
});

it("associates candidate selection errors and removes irrelevant errors when action/origin changes without clearing values", () => {
  mount(); edit("Review action", "override"); edit("Reviewer name or label", "Local analyst"); edit(/Rationale/, "Keep this rationale."); save();
  const candidate = field("Supported candidate"); expect(candidate).toHaveFocus(); expect(candidate).toHaveAttribute("aria-invalid", "true");
  expect(candidate).toHaveAccessibleDescription("Select a current supported candidate.");
  edit("Replacement origin", "manual"); edit("Manual clock", "14:40");
  expect(screen.queryByText("Select a current supported candidate.")).not.toBeInTheDocument();
  edit("Review action", "unresolved");
  expect(field(/Rationale/)).not.toHaveAttribute("required"); expect(field(/Rationale/)).toHaveValue("Keep this rationale.");
  edit("Review action", "override"); expect(field("Manual clock")).toHaveValue("14:40"); expect(fetch).not.toHaveBeenCalled();
});

it("does not require a rationale or selected value for unresolved review", async () => {
  vi.mocked(fetch).mockImplementation(async (_input, options) => {
    const body = JSON.parse(options!.body as string); return json(reviewDecision(body, evidence, 1));
  });
  mount(); edit("Reviewer name or label", "Local analyst"); save(); await screen.findByText(/Review saved/);
  expect(JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string)).toMatchObject({action: "unresolved", rationale: "", reviewer_label: "Local analyst", expected_revision: 0, expected_evidence_digest: evidence.evidence_digest});
  expect(onDraftChange).toHaveBeenLastCalledWith(false, false); expect(refresh).toHaveBeenCalledTimes(1);
});

it("maps known API field prefixes to reviewer/rationale and leaves unrelated server errors at form level", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(json({detail: [{loc: ["body", "reviewer_label"], msg: "Label is invalid"}, {loc: ["body", "rationale"], msg: "Rationale is invalid"}]}, 422));
  mount(); chooseManual("14:40"); save(); await screen.findByText("reviewer_label: Label is invalid");
  expect(field("Reviewer name or label")).toHaveFocus(); expect(field("Reviewer name or label")).toHaveAccessibleDescription(/Local attribution.*Label is invalid/);
  expect(field(/Rationale/)).toHaveAccessibleDescription("rationale: Rationale is invalid");
  edit("Reviewer name or label", "Revised analyst"); edit(/Rationale/, "Revised rationale.");
  vi.mocked(fetch).mockResolvedValueOnce(json({detail: "Review service unavailable"}, 503));
  save(); await screen.findByText(/Review service unavailable/);
  for (const control of [field("Manual clock"), field("Reviewer name or label"), field(/Rationale/)]) expect(control).toHaveAttribute("aria-invalid", "false");
  expect(field("Manual clock")).toHaveAccessibleDescription(/A human assertion/);
  expect(field("Reviewer name or label")).toHaveValue("Revised analyst"); expect(field(/Rationale/)).toHaveValue("Revised rationale.");
  expect(screen.getByRole("button", {name: "Retry exact review request"})).toBeEnabled();
  await waitFor(() => expect(onDraftChange).toHaveBeenLastCalledWith(true, true));
});

it("keeps an unrecognized validation response as a form alert instead of guessing a field", async () => {
  vi.mocked(fetch).mockResolvedValue(json({detail: "Review request cannot be validated"}, 422));
  mount(); edit("Reviewer name or label", "Local analyst"); save();
  expect(await screen.findByRole("alert")).toHaveTextContent("Review request cannot be validated");
  expect(field("Reviewer name or label")).toHaveAttribute("aria-invalid", "false");
  expect(field("Reviewer name or label")).toHaveAccessibleDescription("Local attribution, not a verified identity.");
});

it("preserves a manual draft and exact recovery payload when an uncertain retry returns a field validation error", async () => {
  vi.mocked(fetch).mockRejectedValueOnce(new TypeError("Response lost"))
    .mockResolvedValueOnce(json({detail: manualError}, 422))
    .mockImplementation(async (_input, options) => json(reviewDecision(JSON.parse(options!.body as string), evidence, 1)));
  mount(); chooseManual("14:40"); save();
  fireEvent.click(await screen.findByRole("button", {name: "Retry exact review request"}));
  expect(await screen.findByRole("alert")).toHaveTextContent(manualError + " The outcome is uncertain.");
  expect(field("Manual clock")).toHaveValue("14:40");
  expect(field("Manual clock")).toHaveAttribute("aria-invalid", "false");
  expect(field(/Rationale/)).toHaveValue("Evidence supports this judgment.");
  for (const control of [field("Manual clock"), field("Reviewer name or label"), field(/Rationale/)]) expect(control).toBeDisabled();
  expect(fetch).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("button", {name: "Retry exact review request"}));
  await screen.findByText(/Review saved/);
  expect(new Set(vi.mocked(fetch).mock.calls.map(([, options]) => options!.body)).size).toBe(1);
  expect(onDraftChange).toHaveBeenLastCalledWith(false, false);
});

it("keeps a definitely rejected first review editable without creating recovery state", async () => {
  vi.mocked(fetch).mockResolvedValue(json({detail: "Review request forbidden."}, 403));
  mount(); chooseManual("14:40"); save();
  expect(await screen.findByRole("alert")).toHaveTextContent("Review request forbidden.");
  expect(screen.queryByRole("button", {name: "Retry exact review request"})).not.toBeInTheDocument();
  expect(field("Manual clock")).toBeEnabled(); expect(field("Manual clock")).toHaveValue("14:40");
  expect(field(/Rationale/)).toHaveValue("Evidence supports this judgment.");
  expect(fetch).toHaveBeenCalledTimes(1);
});
