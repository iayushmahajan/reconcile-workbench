import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { type ReviewedExport } from "./contracts";
import { readExportRequest, retainExportRequest } from "./exportRecovery";
import {scenario, id, digest, exported, json, mount, posts, ready, acknowledge} from "./test-support";

it("requires explicit acknowledgement and submits a snapshot digest/request ID", async () => {
  mount(); await ready(); const button = screen.getByRole("button", {name: "Create frozen export"}); expect(button).toBeDisabled(); expect(posts()).toHaveLength(0);
  acknowledge(); fireEvent.click(button); fireEvent.click(button); await screen.findByText(/server recorded a frozen export/); expect(posts()).toHaveLength(1);
  expect(JSON.parse(posts()[0][1]!.body as string)).toEqual({expected_snapshot_digest: digest, request_id: expect.any(String)});
  expect(await screen.findByText("1 frozen exports · Page 1")).toBeInTheDocument();
});

it("retries an uncertain export with the exact same payload and disables acknowledgement changes", async () => {
  let count = 0; scenario.custom = (url, options) => {if (url.pathname.endsWith("/exports") && options?.method === "POST" && ++count === 1) throw new TypeError("offline"); return null;};
  mount(); await ready(); acknowledge(); fireEvent.click(screen.getByRole("button", {name: "Create frozen export"})); await screen.findByText(/outcome is uncertain/); expect(screen.getByRole("checkbox")).toBeDisabled();
  fireEvent.click(screen.getByRole("button", {name: "Retry exact export request"})); await screen.findByText(/server recorded a frozen export/); expect(posts()[0][1]!.body).toBe(posts()[1][1]!.body);
});

it("refreshes a stale snapshot without resubmitting and requires fresh acknowledgement", async () => {
  scenario.custom = (url, options) => url.pathname.endsWith("/exports") && options?.method === "POST" ? json({detail: "Reviews changed during export generation."}, 409) : null;
  mount(); await ready(); acknowledge(); fireEvent.click(screen.getByRole("button", {name: "Create frozen export"})); await screen.findByText(/acknowledge again/); await ready();
  expect(screen.getByRole("checkbox")).not.toBeChecked(); expect(screen.getByRole("button", {name: "Create frozen export"})).toBeDisabled(); expect(posts()).toHaveLength(1);
  expect(readExportRequest(7)).toBeNull();
});

it("retains a pending POST across navigation/Back and replays it before allowing a genuinely new export", async () => {
  const changed = `sha256:${"9".repeat(64)}`;
  const committed = new Map<string, ReviewedExport>(); let calls = 0; let signal: AbortSignal | null | undefined;
  scenario.custom = (url, options) => {
    if (url.pathname.endsWith("/snapshot")) return json({job_id: 7, snapshot_digest: calls ? changed : digest, field_count: 4, ungroupable_observation_count: 1});
    if (url.pathname.endsWith("/exports") && options?.method === "POST") {
      const body = JSON.parse(options.body as string); calls++;
      if (!committed.has(body.request_id)) committed.set(body.request_id, {...exported(body.request_id), id: String(committed.size + 1).padStart(32, "0"), snapshot_digest: body.expected_snapshot_digest});
      if (calls === 1) return new Promise((_resolve, reject) => {signal = options.signal; signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));});
      return json(committed.get(body.request_id));
    }
    return null;
  };
  const {router} = mount(); await ready(); acknowledge(); fireEvent.click(screen.getByRole("button", {name: "Create frozen export"}));
  await screen.findByText(/An unconfirmed export request is retained/);
  const original = JSON.parse(posts()[0][1]!.body as string);
  expect(readExportRequest(7)).toEqual(original); expect(readExportRequest(8)).toBeNull();
  const unload = new Event("beforeunload", {cancelable: true}); window.dispatchEvent(unload); expect(unload.defaultPrevented).toBe(true);
  await act(async () => {await router.navigate("/");}); expect(signal?.aborted).toBe(true); expect(readExportRequest(7)).toEqual(original);
  const awayUnload = new Event("beforeunload", {cancelable: true}); window.dispatchEvent(awayUnload); expect(awayUnload.defaultPrevented).toBe(true);
  await act(async () => {await router.navigate(-1);}); await ready();
  expect(posts()).toHaveLength(1); expect(screen.getByRole("checkbox")).toBeDisabled();
  fireEvent.click(screen.getByRole("button", {name: "Refresh export state"})); await ready();
  expect(readExportRequest(7)).toEqual(original); expect(posts()).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", {name: "Retry exact export request"})); await screen.findByText(/server recorded a frozen export/);
  expect(posts()[1][1]!.body).toBe(posts()[0][1]!.body); expect(committed.size).toBe(1); expect(readExportRequest(7)).toBeNull();
  const resolvedUnload = new Event("beforeunload", {cancelable: true}); window.dispatchEvent(resolvedUnload); expect(resolvedUnload.defaultPrevented).toBe(false);
  await ready(); expect(screen.getByRole("checkbox")).not.toBeChecked(); acknowledge(); fireEvent.click(screen.getByRole("button", {name: "Create frozen export"}));
  await waitFor(() => expect(committed.size).toBe(2));
  const next = JSON.parse(posts()[2][1]!.body as string); expect(next.request_id).not.toBe(original.request_id); expect(next.expected_snapshot_digest).toBe(changed);
  await waitFor(() => expect(readExportRequest(7)).toBeNull());
});

it("recovers after a component remount without a current snapshot or an automatic POST", async () => {
  let calls = 0;
  scenario.custom = (url, options) => {
    if (url.pathname.endsWith("/exports") && options?.method === "POST" && ++calls === 1) throw new TypeError("lost response");
    return null;
  };
  const first = mount(); await ready(); acknowledge(); fireEvent.click(screen.getByRole("button", {name: "Create frozen export"})); await screen.findByText(/outcome is uncertain/);
  const original = posts()[0][1]!.body; first.unmount();
  scenario.custom = url => url.pathname.endsWith("/snapshot") ? json({detail: "Snapshot unavailable"}, 503) : null;
  mount(); await screen.findByText(/Snapshot unavailable/); expect(posts()).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", {name: "Retry exact export request"})); await screen.findByText(/server recorded a frozen export/);
  expect(posts()[1][1]!.body).toBe(original); expect(readExportRequest(7)).toBeNull();
});

it("resolves recovery from matching listed metadata, without treating a wrong snapshot as confirmation", async () => {
  scenario.custom = (url, options) => url.pathname.endsWith("/exports") && options?.method === "POST" ? json(exported("wrong-request-id")) : null;
  mount(); await ready(); acknowledge(); fireEvent.click(screen.getByRole("button", {name: "Create frozen export"})); await screen.findByText(/outcome is uncertain/);
  const original = readExportRequest(7)!;
  scenario.entries = [{...exported(original.request_id), snapshot_digest: `sha256:${"8".repeat(64)}`}];
  fireEvent.click(screen.getByRole("button", {name: "Refresh export state"})); await screen.findByText("1 frozen exports · Page 1");
  expect(readExportRequest(7)).toEqual(original); expect(screen.getByRole("button", {name: "Retry exact export request"})).toBeEnabled();
  scenario.entries = [exported(original.request_id)]; fireEvent.click(screen.getByRole("button", {name: "Refresh export state"})); await screen.findByText(/server recorded a frozen export/);
  expect(posts()).toHaveLength(1); expect(readExportRequest(7)).toBeNull(); expect(screen.getByRole("button", {name: "Create frozen export"})).toBeDisabled();
});

it.each([401, 409])("does not discard an earlier uncertain operation when a retry returns HTTP %s", async status => {
  let calls = 0;
  scenario.custom = (url, options) => {
    if (url.pathname.endsWith("/exports") && options?.method === "POST") {
      if (++calls === 1) throw new TypeError("lost response");
      return json({detail: "Retry could not confirm the earlier outcome"}, status);
    }
    return null;
  };
  mount(); await ready(); acknowledge(); fireEvent.click(screen.getByRole("button", {name: "Create frozen export"})); await screen.findByText(/outcome is uncertain/);
  const original = readExportRequest(7); fireEvent.click(screen.getByRole("button", {name: "Retry exact export request"}));
  await screen.findByText(/Retry could not confirm/); expect(readExportRequest(7)).toEqual(original);
  expect(posts()[1][1]!.body).toBe(posts()[0][1]!.body); expect(screen.getByRole("checkbox")).toBeDisabled();
});

it("fails closed before POST if recovery cannot be stored, and can recover when storage is restored", async () => {
  const storage = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {throw new DOMException("quota", "QuotaExceededError");});
  mount(); await ready(); acknowledge(); fireEvent.click(screen.getByRole("button", {name: "Create frozen export"}));
  await screen.findByText(/recovery details could not be saved/); expect(posts()).toHaveLength(0); expect(screen.getByRole("button", {name: "Create frozen export"})).toBeDisabled();
  storage.mockRestore(); fireEvent.click(screen.getByRole("button", {name: "Refresh export state"})); await ready(); acknowledge(); fireEvent.click(screen.getByRole("button", {name: "Create frozen export"}));
  await screen.findByText(/server recorded a frozen export/); expect(posts()).toHaveLength(1);
});

it("preserves unreadable recovery data rather than silently replacing the original identity", async () => {
  retainExportRequest(7, {request_id: crypto.randomUUID(), expected_snapshot_digest: digest});
  const key = sessionStorage.key(0)!; sessionStorage.setItem(key, "invalid JSON");
  mount(); await ready(); await screen.findByText(/Stored export recovery details are invalid/);
  expect(posts()).toHaveLength(0); expect(sessionStorage.getItem(key)).toBe("invalid JSON"); expect(screen.getByRole("button", {name: "Create frozen export"})).toBeDisabled();
});

it("retries browser cleanup after a confirmed receipt without sending another POST", async () => {
  const remove = vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {throw new DOMException("blocked", "SecurityError");});
  mount(); await ready(); acknowledge(); fireEvent.click(screen.getByRole("button", {name: "Create frozen export"}));
  await screen.findByText(/server recorded a frozen export/); await screen.findByText(/recovery record could not be cleared/);
  expect(posts()).toHaveLength(1); expect(readExportRequest(7)).not.toBeNull(); expect(screen.getByRole("button", {name: "Create frozen export"})).toBeDisabled();
  remove.mockRestore(); fireEvent.click(screen.getByRole("button", {name: "Refresh export state"}));
  await waitFor(() => expect(readExportRequest(7)).toBeNull()); expect(posts()).toHaveLength(1);
  const unload = new Event("beforeunload", {cancelable: true}); window.dispatchEvent(unload); expect(unload.defaultPrevented).toBe(false);
});

it("keeps failed creation separate from success and permits existing export access when snapshot is unavailable", async () => {
  scenario.entries = [exported()]; scenario.custom = url => url.pathname.endsWith("/snapshot") ? json({detail: "Snapshot exceeds projection ceiling."}, 409) : null;
  mount(); await screen.findByRole("button", {name: "Reviewed CSV"}); await screen.findByText(/Snapshot exceeds projection ceiling/); expect(screen.getByRole("button", {name: "Create frozen export"})).toBeDisabled();
});

it("paginates immutable exports and exposes full provenance through disclosure", async () => {
  scenario.entries = [exported()]; scenario.custom = url => url.pathname.endsWith("/exports") ? json({exports: scenario.entries, total: 6, page: Number(url.searchParams.get("page")), page_size: 5}) : null;
  mount(); await ready(); fireEvent.click(screen.getByRole("button", {name: "Next exports"})); await screen.findByText("6 frozen exports · Page 2"); expect(fetch).toHaveBeenCalledWith(expect.stringContaining("exports?page=2&page_size=5"), expect.anything());
  fireEvent.click(screen.getByText("Inspect export 1 metadata")); expect(screen.getByText("c".repeat(32))).toBeInTheDocument();
});

it.each(["Reviewed CSV", "Exceptions CSV", "Provenance JSON"])("downloads %s using backend URLs without POST or regeneration", async label => {
  scenario.entries = [exported()]; mount(); await ready(); fireEvent.click(screen.getByRole("button", {name: label})); await screen.findByText(/download prepared/);
  expect(URL.createObjectURL).toHaveBeenCalled(); expect(HTMLAnchorElement.prototype.click).toHaveBeenCalled(); expect(posts()).toHaveLength(0);
});

it.each([404, 409, 503])("handles artifact HTTP %s without claiming a download", async status => {
  scenario.entries = [exported()]; scenario.custom = url => url.pathname.includes("/download/") ? json({detail: "Artifact unavailable or corrupt."}, status) : null;
  mount(); await ready(); fireEvent.click(screen.getByRole("button", {name: "Reviewed CSV"})); await screen.findByText("Artifact unavailable or corrupt."); expect(URL.createObjectURL).not.toHaveBeenCalled();
});

it("rejects inconsistent artifact bytes and traversal metadata", async () => {
  scenario.entries = [exported()]; scenario.custom = url => url.pathname.includes("/download/") ? new Response("wrong bytes") : null;
  mount(); await ready(); fireEvent.click(screen.getByRole("button", {name: "Reviewed CSV"})); await screen.findByText(/Artifact size differs/); expect(URL.createObjectURL).not.toHaveBeenCalled();
  scenario.entries = [{...exported(), id: "../private"}]; fireEvent.click(screen.getByRole("button", {name: "Refresh export state"})); await screen.findByText(/Inconsistent export metadata/);
});
