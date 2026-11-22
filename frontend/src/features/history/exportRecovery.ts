import { API_BASE_URL } from "../../lib/api";
import { hash, type ExportRequest } from "./contracts";

// Tab-session ownership outlives ExportPanel. Store only the immutable POST body,
// scoped to this backend/import; never replace it with a refreshed snapshot.
const prefix = `reconcile:pending-export:v1:${encodeURIComponent(API_BASE_URL)}:`;
const key = (job: number) => `${prefix}${job}`;
const same = (a: ExportRequest, b: ExportRequest) => a.request_id === b.request_id && a.expected_snapshot_digest === b.expected_snapshot_digest;

// Mounted at the application boundary so leaving History does not remove this
// best-effort warning. Browsers may suppress it; persistence happens before POST.
export function protectExportRecovery(event: BeforeUnloadEvent) {
  try {
    for (let index = 0; index < sessionStorage.length; index++) {
      if (sessionStorage.key(index)?.startsWith(prefix)) {
        event.preventDefault(); event.returnValue = ""; return;
      }
    }
  } catch { /* Browser storage/lifecycle access is not guaranteed. */ }
}

export function readExportRequest(job: number): ExportRequest | null {
  let raw: string | null;
  try {raw = sessionStorage.getItem(key(job));}
  catch {throw new Error("Tab recovery storage is unavailable. Enable session storage and refresh before creating or retrying an export. Existing exports can still be downloaded.");}
  if (raw === null) return null;
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value.expected_snapshot_digest !== "string" || !hash(value.expected_snapshot_digest) ||
        typeof value.request_id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.request_id)) throw new Error();
    return {expected_snapshot_digest: value.expected_snapshot_digest, request_id: value.request_id};
  } catch {throw new Error("Stored export recovery details are invalid. No new export was sent. Verify this import's export history before clearing or replacing browser recovery data.");}
}

export function retainExportRequest(job: number, body: ExportRequest) {
  const previous = readExportRequest(job);
  if (previous && !same(previous, body)) throw new Error("Another unfinished export request is retained for this import. Refresh export state to recover it; no new export was sent.");
  try {
    sessionStorage.setItem(key(job), JSON.stringify(body));
    const saved = readExportRequest(job);
    if (!saved || !same(saved, body)) throw new Error();
  } catch {throw new Error("Export recovery details could not be saved in this tab. No export was sent. Enable session storage and refresh before trying again.");}
}

export function clearExportRequest(job: number, body: ExportRequest) {
  const saved = readExportRequest(job);
  if (saved && !same(saved, body)) throw new Error("A different export recovery record exists. Refresh export state before creating another export.");
  try {
    sessionStorage.removeItem(key(job));
    if (sessionStorage.getItem(key(job)) !== null) throw new Error();
  } catch {throw new Error("The server response was confirmed, but this tab's recovery record could not be cleared. Refresh export state to retry cleanup before creating another export.");}
}
