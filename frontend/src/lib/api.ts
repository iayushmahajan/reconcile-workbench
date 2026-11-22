export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000";

export class ApiError extends Error {
  constructor(message: string, public readonly status: number) { super(message); this.name = "ApiError"; }
}

export class ApiTransportError extends Error {
  constructor(public readonly cause: unknown) {
    super("The backend could not be reached. No new result was confirmed."); this.name = "ApiTransportError";
  }
}

export class ApiResponseError extends Error {
  constructor(public readonly cause: unknown) {
    super("The backend returned an unreadable response. No new result was confirmed."); this.name = "ApiResponseError";
  }
}

export class ApiTimeoutError extends Error {
  constructor() {
    super("The response timed out. Refresh reads; retry uncertain writes with the same request ID."); this.name = "ApiTimeoutError";
  }
}

function canceled(error: unknown, signal?: AbortSignal | null) {
  return signal?.aborted || (!!error && typeof error === "object" && "name" in error && error.name === "AbortError");
}

export function apiMessage(error: unknown): string {
  if (canceled(error)) return "The request was canceled. No new result was confirmed.";
  if (error instanceof TypeError || error instanceof SyntaxError || error instanceof ReferenceError || error instanceof RangeError)
    return "An unexpected application error occurred. No new result was confirmed.";
  return error instanceof Error ? error.message : "The request could not be completed.";
}

function validationMessage(issue: unknown): string {
  if (
    !issue || typeof issue !== "object" ||
    !("msg" in issue) || typeof issue.msg !== "string" || !issue.msg.trim() ||
    !("loc" in issue) || !Array.isArray(issue.loc) ||
    !issue.loc.every(part => typeof part === "string" || Number.isInteger(part))
  ) return "";

  const location = [...issue.loc];
  if (["body", "query", "path", "header", "cookie"].includes(location[0]))
    location.shift();
  // Pydantic includes the submitted dictionary key before this marker.
  if (location.at(-1) === "[key]") location.splice(-2);
  const field = location.join(".");
  return field ? `${field}: ${issue.msg}` : issue.msg;
}

export async function apiResponse(
  path: string,
  options?: RequestInit,
): Promise<Response> {
  const url = `${API_BASE_URL}${path}`;
  new URL(url); // Invalid configuration must not be tagged as a connection failure.
  let response: Response;
  try {response = await fetch(url, options);}
  catch (error) {
    if (canceled(error, options?.signal)) throw error;
    // Only fetch rejections are eligible for transport classification, not
    // TypeErrors raised later by application code inspecting the result.
    if (error instanceof TypeError || (error instanceof Error && error.name === "NetworkError")) throw new ApiTransportError(error);
    throw error;
  }

  if (!response.ok) {
    let body: unknown = null;
    try {body = await response.json();}
    catch (error) {if (canceled(error, options?.signal)) throw error;}
    const detail = body && typeof body === "object" && "detail" in body
      ? body.detail
      : undefined;
    const validation = response.status === 422 && Array.isArray(detail)
      ? detail.map(validationMessage).filter(Boolean).join("; ")
      : "";

    const intake = detail && typeof detail === "object" && "code" in detail && typeof detail.code === "string" &&
      "message" in detail && typeof detail.message === "string" && detail.message.trim()
      ? detail.message : "";

    throw new ApiError(
      typeof detail === "string"
        ? detail
        : validation || intake || `Request failed (${response.status}).`,
      response.status,
    );
  }

  return response;
}
export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await apiResponse(path, options);
  try {return await response.json() as T;}
  catch (error) {
    if (canceled(error, options?.signal)) throw error;
    throw new ApiResponseError(error);
  }
}
export function downloadUrl(id: number, kind: "input" | "clean" | "errors") {
  return `${API_BASE_URL}/api/v1/jobs/${id}/download/${kind}`;
}
