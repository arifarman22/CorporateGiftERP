import type { ApiErrorBody, ApiErrorCode } from "./errors";

/** Error thrown by `apiRequest` for non-2xx responses. Safe to show to users. */
export class ApiClientError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode | "NETWORK_ERROR",
    message: string,
    readonly fieldErrors: Record<string, string[]> = {},
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "ApiClientError";
  }
}

/** Browser-side helper for the JSON `{ data } | { error }` API envelope. */
export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(path, { ...init, headers, cache: "no-store" });
  } catch {
    throw new ApiClientError(0, "NETWORK_ERROR", "Unable to reach the server. Check your connection.");
  }

  if (response.status === 204) return undefined as T;

  const payload = (await response.json().catch(() => null)) as
    | { data: T }
    | ApiErrorBody
    | null;

  if (!response.ok || !payload || "error" in payload) {
    const error = payload && "error" in payload ? payload.error : undefined;
    // The web server (nginx) refused the upload before it reached the app: its own page, not JSON.
    if (response.status === 413 && !error) {
      throw new ApiClientError(413, "PAYLOAD_TOO_LARGE", "The file is too large for the server's upload limit. Ask the administrator to raise it (nginx client_max_body_size).");
    }
    throw new ApiClientError(
      response.status,
      error?.code ?? "INTERNAL_ERROR",
      error?.message ?? `Request failed (${response.status}).`,
      error?.fieldErrors,
      error?.details,
    );
  }
  return payload.data;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong.";
}
