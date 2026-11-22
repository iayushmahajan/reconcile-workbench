import {afterEach, expect, it, vi} from "vitest";
import {ApiTimeoutError, ApiTransportError} from "../../lib/api";
import {message, request} from "./contracts";

afterEach(() => {vi.unstubAllGlobals(); vi.useRealTimers();});

it.each([false, true])("distinguishes a %s write deadline from caller cancellation without retrying", async write => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn((_url, options?: RequestInit) => new Promise((_resolve, reject) => {
    options?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
  })));
  const controller = new AbortController();
  const result = request("/api/v1/flights/jobs/7", controller.signal, write ? {request_id: "same-write"} : undefined).catch(error => error);
  await vi.advanceTimersByTimeAsync(write ? 45000 : 15000);
  const error = await result;
  expect(error).toBeInstanceOf(ApiTimeoutError); expect(error).not.toBeInstanceOf(ApiTransportError);
  expect(message(error)).toContain("response timed out"); expect(controller.signal.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(60000); expect(fetch).toHaveBeenCalledTimes(1); expect(vi.getTimerCount()).toBe(0);
});

it("propagates intentional cancellation unchanged and removes the deadline", async () => {
  vi.useFakeTimers(); const stopped = new DOMException("navigation", "AbortError");
  vi.stubGlobal("fetch", vi.fn((_url, options?: RequestInit) => new Promise((_resolve, reject) => options?.signal?.addEventListener("abort", () => reject(stopped)))));
  const controller = new AbortController(); const result = request("/api/v1/flights/jobs/7", controller.signal).catch(error => error);
  controller.abort(); expect(await result).toBe(stopped); expect(message(stopped)).toContain("request was canceled");
  expect(vi.getTimerCount()).toBe(0); expect(fetch).toHaveBeenCalledTimes(1);
});

it("does not turn a request serialization TypeError into a backend connection failure", async () => {
  vi.stubGlobal("fetch", vi.fn()); const cyclic: {self?: unknown} = {}; cyclic.self = cyclic;
  const error = await request("/api/v1/flights/jobs/7/exports", new AbortController().signal, cyclic).catch(error => error);
  expect(error).toBeInstanceOf(TypeError); expect(error).not.toBeInstanceOf(ApiTransportError);
  expect(message(error)).toContain("unexpected application error"); expect(message(error)).not.toContain("backend could not be reached"); expect(fetch).not.toHaveBeenCalled();
});
