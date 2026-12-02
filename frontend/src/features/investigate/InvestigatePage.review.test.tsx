import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { type Decision, type ReviewRequest } from "./contracts";
import {record, scenario, evidence, summary, path, proposal, json, mount, postCalls, closeDetails, openControls, openReviewDetails, openSources, ready, reviewer, rationale} from "./test-support";

it.each(["candidate", "manual"])("submits a %s override with provenance and re-review revision", async origin => {
  scenario.current = {...scenario.current, revision: 2, state: "unresolved"}; scenario.ai = {status: "abstained", investigation: proposal("abstained")}; mount(); await ready();
  fireEvent.change(screen.getByLabelText("Review action"), {target: {value: "override"}}); reviewer(); rationale();
  if (origin === "manual") {fireEvent.change(screen.getByLabelText("Replacement origin"), {target: {value: "manual"}}); fireEvent.change(screen.getByLabelText("Manual clock"), {target: {value: " 2:40 p.m. "}});}
  else fireEvent.change(screen.getByLabelText("Supported candidate"), {target: {value: evidence.candidates[1].candidate_id}});
  fireEvent.click(screen.getByRole("button", {name: "Save review"})); await screen.findByText(/Review saved/);
  const sent = JSON.parse(postCalls("/review")[0][1]!.body as string);
  expect(sent).toMatchObject({action: "override", expected_revision: 2, rationale: "Reviewed the source evidence."}); expect(sent).not.toHaveProperty("investigation_id");
  if (origin === "manual") expect(sent.manual_value).toBe(" 2:40 p.m. "); else expect(sent.candidate_id).toBe(evidence.candidates[1].candidate_id);
  openReviewDetails(); await waitFor(() => expect(screen.getByText(/Server revision 3/)).toBeInTheDocument()); closeDetails(); fireEvent.click(screen.getByRole("button", {name: "View review history (1)"})); expect(screen.getByText(/Revision 3 · override/)).toBeInTheDocument();
});

it("rejects a proposal without showing an approved value", async () => {
  scenario.ai = {status: "proposed", investigation: proposal()}; mount(); await ready(); reviewer(); fireEvent.change(screen.getByLabelText("Review action"), {target: {value: "reject"}}); rationale();
  fireEvent.click(screen.getByRole("button", {name: "Save review"})); await screen.findByText(/Review saved/); expect(scenario.events[0].resolution).toBeNull(); await screen.findByText(/No current approved value/);
});

it("keeps a rejected ambiguous manual clock and server validation message for correction", async () => {
  scenario.custom = (url, options) => options?.method === "POST" && url.pathname.endsWith("/review") ? json({detail: "Manual replacement requires an explicit supported clock under normalization v1."}, 422) : null;
  mount(); await ready(); reviewer(); fireEvent.change(screen.getByLabelText("Review action"), {target: {value: "override"}}); rationale(); fireEvent.change(screen.getByLabelText("Replacement origin"), {target: {value: "manual"}}); fireEvent.change(screen.getByLabelText("Manual clock"), {target: {value: "9:22"}});
  fireEvent.click(screen.getByRole("button", {name: "Save review"})); await screen.findByText(/Manual replacement requires/); expect(screen.getByLabelText("Manual clock")).toHaveValue("9:22"); expect(screen.queryByText(/Review saved/)).not.toBeInTheDocument();
});

it("holds an ambiguous review response for exact same-ID retry without optimistic approval", async () => {
  let attempts = 0;
  scenario.custom = (url, options) => {if (options?.method === "POST" && url.pathname.endsWith("/review") && ++attempts === 1) throw new TypeError("disconnected"); return null;};
  mount(); await ready(); reviewer(); fireEvent.click(screen.getByRole("button", {name: "Save review"}));
  await screen.findByText(/outcome is uncertain/); expect(screen.getByLabelText(/Reviewer name or label/)).toBeDisabled(); expect(scenario.events).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", {name: "Retry exact review request"})); await screen.findByText(/Review saved/);
  expect(postCalls("/review")[0][1]!.body).toBe(postCalls("/review")[1][1]!.body);
});

it("refreshes after revision conflict without silently resubmitting or clearing rationale", async () => {
  let conflict = true;
  scenario.custom = (url, options) => {if (options?.method === "POST" && url.pathname.endsWith("/review") && conflict) {conflict = false; scenario.current = {...scenario.current, revision: 3}; return json({detail: "Decision revision changed."}, 409);} return null;};
  mount(); await ready(); reviewer(); rationale(); fireEvent.click(screen.getByRole("button", {name: "Save review"}));
  await screen.findByText(/inspect the current state/); await ready(); openReviewDetails(); expect(screen.getByText(/Server revision 3/)).toBeInTheDocument(); closeDetails(); openControls(); expect(screen.getByLabelText(/Rationale/)).toHaveValue("Reviewed the source evidence."); expect(postCalls("/review")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", {name: "Save review"})); await screen.findByText(/Review saved/); expect(JSON.parse(postCalls("/review")[1][1]!.body as string).expected_revision).toBe(3);
});

it("disables writes when current review cannot be loaded while keeping evidence readable", async () => {
  scenario.custom = url => url.pathname.endsWith("/review") ? json({detail: "Review storage unavailable."}, 503) : null;
  mount(); await screen.findByText(/Review storage unavailable/);
  openControls(); openSources(); expect(screen.getByRole("region", {name: "Source evidence table"})).toBeInTheDocument(); closeDetails(); openControls(); expect(screen.getByRole("button", {name: "Save review"})).toBeDisabled();
});

it("handles timed out writes as uncertain and retains their request identity", async () => {
  vi.useFakeTimers(); scenario.custom = (url, options) => url.pathname.endsWith("/review") && options?.method === "POST" ? new Promise((_resolve, reject) => options.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))) : null;
  mount(); await act(async () => {}); openControls(); reviewer(); fireEvent.click(screen.getByRole("button", {name: "Save review"})); await act(async () => {});
  await act(async () => {await vi.advanceTimersByTimeAsync(45000);});
  expect(screen.getByRole("button", {name: "Retry exact review request"})).toBeEnabled(); expect(scenario.events).toHaveLength(0);
  scenario.custom = null; fireEvent.click(screen.getByRole("button", {name: "Retry exact review request"})); await act(async () => {});
  expect(postCalls("/review")[0][1]!.body).toBe(postCalls("/review")[1][1]!.body); expect(scenario.events).toHaveLength(1);
});

it("displays paginated decision history including superseded events", async () => {
  const historical = record({action: "unresolved", reviewer_label: "Past local analyst", rationale: "Insufficient evidence.", expected_evidence_digest: evidence.evidence_digest, expected_revision: 0, request_id: "historical-request"});
  scenario.custom = url => url.pathname.endsWith("/review/history") ? json({events: [historical], total: 8, page: Number(url.searchParams.get("page")), page_size: 5}) : null;
  mount(); await ready(); closeDetails(); fireEvent.click(screen.getByRole("button", {name: "View review history (8)"})); expect(screen.getByText(/Past local analyst/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", {name: "Next history page"})); await screen.findByText("Page 2 · 5 events per page");
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining("history?page=2&page_size=5"), expect.anything());
});

it("explains unresolved and selected-value actions while keeping technical revision out of the primary review", async () => {
  mount(); await ready();
  expect(screen.getByText("Save this case as unresolved without approving a value.")).toBeVisible();
  expect(screen.getAllByText("unreviewed")).toHaveLength(1);
  expect(screen.queryByText("Server revision 0")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Review action"), {target: {value: "override"}});
  expect(screen.getByText(/Choose a reported value or enter a clock/)).toBeVisible();
  expect(screen.getByLabelText("Supported candidate")).toHaveValue("");
  expect(screen.getByLabelText("Reviewer name or label")).toBeRequired();
  expect(screen.getByLabelText(/Rationale/)).toBeRequired();
  expect(postCalls("/review")).toHaveLength(0);
});

it("opens review with case/value context and closes an untouched form without saving", async () => {
  const {router} = mount(); await ready(); const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveAccessibleName("Record your review"); expect(dialog).toHaveTextContent(evidence.flight);
  for (const c of evidence.candidates) expect(dialog).toHaveTextContent(c.canonical_clock);
  expect(dialog).toHaveTextContent("Current review: unreviewed"); expect(dialog).toHaveTextContent("Leave unresolved");
  fireEvent.click(screen.getByRole("button", {name: "Close details"})); expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(router.state.location.search).toBe(new URL('http://test'+path).search); expect(postCalls('/review')).toHaveLength(0);
});

it("offers continue, explicit discard and safe evidence inspection when closing a modified review", async () => {
  mount(); await ready(); reviewer(); rationale();
  fireEvent.click(screen.getByRole("button", {name: "Close details"}));
  expect(screen.getAllByRole("dialog")).toHaveLength(1); expect(screen.getByRole("dialog")).toHaveTextContent("Leave your unfinished review?");
  fireEvent.click(screen.getByRole("button", {name: "Continue editing"})); expect(screen.getByLabelText(/Rationale/)).toHaveValue("Reviewed the source evidence.");
  fireEvent.click(screen.getByRole("button", {name: "Close details"})); fireEvent.click(screen.getByRole("button", {name: "Keep draft and view case"}));
  expect(screen.getByRole("button", {name: "Resume review"})).toBeInTheDocument(); openSources(); closeDetails(); openControls();
  expect(screen.getByLabelText(/Reviewer name or label/)).toHaveValue("Local analyst");
  fireEvent.click(screen.getByRole("button", {name: "Close details"})); fireEvent.click(screen.getByRole("button", {name: "Discard draft"}));
  openControls(); expect(screen.getByLabelText(/Rationale/)).toHaveValue(""); expect(screen.getByLabelText(/Reviewer name or label/)).toHaveValue("");
  expect(postCalls('/review')).toHaveLength(0);
});

it("keeps uncertain review request identity protected when closing its dialog", async () => {
  scenario.custom = (url, options) => url.pathname.endsWith('/review') && options?.method === 'POST' ? Promise.reject(new TypeError('Disconnected')) : null;
  mount(); await ready(); reviewer(); fireEvent.click(screen.getByRole('button', {name:'Save review'})); await screen.findByRole('button', {name:'Retry exact review request'});
  fireEvent.click(screen.getByRole('button', {name:'Close details'}));
  expect(screen.getByRole('dialog')).toHaveTextContent('A request still needs confirmation');
  expect(screen.queryByRole('button', {name:'Discard draft'})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', {name:'Continue editing'})); scenario.custom = null;
  fireEvent.click(screen.getByRole('button', {name:'Retry exact review request'})); await screen.findByText(/Review saved/);
  expect(postCalls('/review')[0][1]!.body).toBe(postCalls('/review')[1][1]!.body);
  fireEvent.click(screen.getByRole('button', {name:'Close details'})); expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it.each([503, 403, 409, 422])("retains a committed review's request after a lost response and HTTP %s retry failure", async status => {
  let calls = 0; let receipt: Decision;
  scenario.custom = (url, options) => {
    if (!url.pathname.endsWith("/review") || options?.method !== "POST") return null;
    const body = JSON.parse(options.body as string) as ReviewRequest;
    if (++calls === 1) {
      receipt = record(body); scenario.events.push(receipt);
      scenario.current = {...scenario.current, revision: receipt.revision, state: "unresolved", decision: receipt, resolution: null};
      throw new TypeError("Response lost after commit");
    }
    if (calls === 2) return json({detail: "Synthetic retry could not confirm the committed review."}, status);
    return json(receipt);
  };
  mount();
  if (status === 403) {
    const early = await screen.findByRole("button", {name: "Review this case"});
    await waitFor(() => expect(early).toBeEnabled()); fireEvent.click(early);
    await waitFor(() => expect(screen.getByRole("button", {name: "Save review"})).toBeEnabled());
  } else await ready();
  reviewer();
  fireEvent.click(screen.getByRole("button", {name: "Save review"}));
  await screen.findByText(/outcome is uncertain/);
  fireEvent.click(screen.getByRole("button", {name: "Retry exact review request"}));
  await screen.findByText(/Synthetic retry could not confirm/);
  expect(screen.getByText(/Synthetic retry could not confirm/)).toHaveTextContent("The outcome is uncertain.");
  expect(calls).toBe(2);
  // A later rejected request cannot disprove the earlier commit.
  expect(screen.getByRole("button", {name: "Retry exact review request"})).toBeEnabled();
  expect(screen.getByLabelText("Reviewer name or label")).toBeDisabled();
  fireEvent.click(screen.getByRole("button", {name: "Retry exact review request"}));
  await screen.findByText(/Review saved/);
  expect(scenario.events).toHaveLength(1);
  expect(new Set(postCalls("/review").map(([, options]) => options!.body)).size).toBe(1);
});

it("opens the same review form from the early action without AI and preserves its draft", async () => {
 scenario.ai={status:"unavailable",investigation:proposal("unavailable")};mount();
 const early=await screen.findByRole("button",{name:"Review this case"});
 await waitFor(()=>expect(early).toBeEnabled());fireEvent.click(early);
 await waitFor(()=>expect(screen.getByRole("button",{name:"Save review"})).toBeEnabled());
 fireEvent.change(screen.getByLabelText("Reviewer name or label"),{target:{value:"Mobile reviewer"}});
 closeDetails();fireEvent.click(early);
 expect(screen.getAllByRole("dialog")).toHaveLength(1);
 expect(screen.getByLabelText("Reviewer name or label")).toHaveValue("Mobile reviewer");
 fireEvent.click(screen.getByRole("button",{name:"Save review"}));await screen.findByText(/Review saved/);
 expect(scenario.events).toHaveLength(1);expect(scenario.events[0].action).toBe("unresolved");
 expect(postCalls("/investigations")).toHaveLength(0);
});

it("refreshes persisted Cases progress after returning from a recorded decision", async () => {
 scenario.custom=(url,options)=>url.pathname.endsWith("/discrepancies")&&options?.method!=="POST"?json({job_id:7,total:1,page:1,page_size:15,discrepancies:[{...summary,review_status:scenario.current.state==="unresolved"?"unresolved":"unreviewed"}],ungroupable_observation_count:0}):null;
 mount();await ready();reviewer();fireEvent.click(screen.getByRole("button",{name:"Save review"}));await screen.findByText(/Review saved/);closeDetails();
 fireEvent.click(screen.getByRole("link",{name:"Back to cases"}));
 const table=await screen.findByRole("table",{name:"Cases"});await within(table).findByText("Left unresolved");
 expect(postCalls("/review")).toHaveLength(1);
});
