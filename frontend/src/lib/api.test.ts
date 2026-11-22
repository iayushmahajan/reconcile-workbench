import { afterEach, expect, it, vi } from "vitest";
import { api, apiResponse, apiMessage, ApiError, ApiResponseError, ApiTransportError, API_BASE_URL } from "./api";

afterEach(() => vi.unstubAllGlobals());

function errorResponse(detail: unknown, status = 422) {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(
    JSON.stringify({ detail }), { status },
  )));
}

it("formats field-specific FastAPI errors without echoing input or diagnostic metadata", async () => {
  errorResponse([
    { loc: ["body", "file"], msg: "Field required", type: "missing", input: "private@example.com" },
    { loc: ["query", "page"], msg: "Input should be greater than or equal to 1", input: -1 },
    {
      loc: ["body", "patches", 3, "email"], msg: "Input should be a valid string",
      input: { secret: "sensitive-value" }, ctx: { error: "internal traceback" }, url: "internal-diagnostics",
    },
  ]);
  await expect(api("/api/v1/uploads")).rejects.toMatchObject({
    message: "file: Field required; page: Input should be greater than or equal to 1; patches.3.email: Input should be a valid string",
  });
});

it("omits submitted dictionary keys from key-validation error locations", async () => {
  errorResponse([{
    loc: ["body", "patches", "private@example.com", "[key]"],
    msg: "Input should be a valid integer, unable to parse string as an integer",
    type: "int_parsing", input: "private@example.com",
  }]);
  await expect(api("/api/v1/jobs/1/corrections")).rejects.toThrow(
    /^patches: Input should be a valid integer, unable to parse string as an integer$/,
  );
});

it("shows model-level messages and skips malformed entries without hiding valid errors", async () => {
  errorResponse([
    null, { loc: ["body", "name"], msg: 42 }, { loc: [{ secret: "value" }], msg: "Bad location" },
    { msg: "Missing location" }, { loc: [], msg: " " },
    { loc: ["body"], msg: "Value error, Corrections must reference data records and known fields" },
  ]);
  await expect(api("/api/v1/jobs/1/corrections")).rejects.toThrow(
    /^Value error, Corrections must reference data records and known fields$/,
  );
});

it.each([400, 409, 422, 503])("preserves string error details for HTTP %i", async status => {
  errorResponse("Reload templates and preview again.", status);
  await expect(api("/api/v1/imports/preview")).rejects.toThrow(/^Reload templates and preview again\.$/);
});

it.each([
  null,
  "Unexpected upstream response",
  { detail: { message: "Unexpected object" } },
  { detail: [] },
  { detail: [null, { loc: ["body", "file"], msg: 7 }] },
])("falls back safely for an unusable JSON error body: %j", async body => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status: 422 })));
  await expect(api("/api/v1/uploads")).rejects.toThrow(/^Request failed \(422\)\.$/);
});

it("uses the status fallback for non-JSON errors and non-422 structured bodies", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<html>Bad gateway</html>", { status: 502 })));
  await expect(api("/api/v1/jobs")).rejects.toThrow(/^Request failed \(502\)\.$/);
  errorResponse([{ loc: ["body", "file"], msg: "Internal details" }], 500);
  await expect(api("/api/v1/uploads")).rejects.toThrow(/^Request failed \(500\)\.$/);
});

it("tags a fetch rejection as transport failure and preserves its cause for diagnostics", async () => {
  const failure = new TypeError("Failed to fetch");
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(failure));
  const result = api("/api/v1/jobs");
  await expect(result).rejects.toBeInstanceOf(ApiTransportError);
  await expect(result).rejects.toMatchObject({cause: failure});
  expect(apiMessage(await result.catch(error => error))).toBe("The backend could not be reached. No new result was confirmed.");
});

it("does not classify a TypeError outside fetch as a transport failure or expose its diagnostic text", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(undefined));
  const error = await api("/api/v1/jobs").catch(error => error);
  expect(error).toBeInstanceOf(TypeError); expect(error).not.toBeInstanceOf(ApiTransportError);
  expect(apiMessage(error)).toBe("An unexpected application error occurred. No new result was confirmed.");
  expect(apiMessage(new TypeError("internal map failure at private/path"))).not.toMatch(/backend could not be reached|private\/path|map failure/);
});

it.each(["<html>private upstream diagnostic</html>", "", "{broken"])("classifies unreadable success bodies without exposing their content", async body => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body)));
  const error = await api("/api/v1/jobs").catch(error => error);
  expect(error).toBeInstanceOf(ApiResponseError); expect(error).not.toBeInstanceOf(ApiTransportError); expect(error).not.toBeInstanceOf(ApiError);
  expect(apiMessage(error)).toBe("The backend returned an unreadable response. No new result was confirmed.");
});

it("keeps a response-body read failure distinct from an initial fetch failure", async () => {
  const response = new Response("{}");
  const cause = new TypeError("body stream terminated"); response.json = async () => {throw cause;};
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
  const error = await api("/api/v1/jobs").catch(error => error);
  expect(error).toBeInstanceOf(ApiResponseError);
  if (!(error instanceof ApiResponseError)) throw error;
  expect(error.cause).toBe(cause); expect(apiMessage(error)).not.toContain("backend could not be reached");
});

it.each([200, 422])("preserves cancellation during HTTP %i response-body reading", async status => {
  const response = new Response("{}", {status}); const canceled = new DOMException("canceled", "AbortError");
  response.json = async () => {throw canceled;}; vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
  await expect(api("/api/v1/jobs")).rejects.toBe(canceled);
  expect(apiMessage(canceled)).toBe("The request was canceled. No new result was confirmed.");
});

it("preserves fetch cancellation including a nonstandard caller-provided abort reason", async () => {
  const controller = new AbortController(); const reason = new TypeError("caller stopped"); controller.abort(reason);
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(reason));
  await expect(apiResponse("/api/v1/jobs", {signal: controller.signal})).rejects.toBe(reason);
});

it("retains HTTP status and field messages instead of reclassifying a response as transport", async () => {
  errorResponse([{loc: ["body", "manual_value"], msg: "An explicit clock is required"}], 422);
  const error = await api("/api/v1/jobs").catch(error => error);
  expect(error).toBeInstanceOf(ApiError);
  if (!(error instanceof ApiError)) throw error;
  expect(error.status).toBe(422);
  expect(apiMessage(error)).toBe("manual_value: An explicit clock is required");
});

it("preserves successful JSON responses and forwards request options", async () => {
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ job_id: 4 })));
  vi.stubGlobal("fetch", fetch);
  const options = { method: "POST", body: new FormData(), signal: new AbortController().signal };
  await expect(api("/api/v1/uploads", options)).resolves.toEqual({ job_id: 4 });
  expect(fetch).toHaveBeenCalledWith(`${API_BASE_URL}/api/v1/uploads`, options);
});

it("preserves the Flights structured intake issue without echoing diagnostic metadata", async () => {
  errorResponse({ code: "evaluation_reference", field: null, row_number: null,
    message: "This evaluation reference snapshot cannot be imported.", input: "private-value", ctx: { secret: "never echo" } });
  await expect(api("/api/v1/flights/uploads")).rejects.toThrow(/^This evaluation reference snapshot cannot be imported\.$/);
});
