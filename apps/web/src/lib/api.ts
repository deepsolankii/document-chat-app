import type { ApiError } from "@app/shared";

export class RequestError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Calls the API through the same-origin /api proxy. Throws RequestError with a readable message. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const isForm = init.body instanceof FormData;
  const res = await fetch(`/api${path}`, {
    ...init,
    credentials: "same-origin",
    headers: isForm || !init.body ? init.headers : { "Content-Type": "application/json", ...init.headers },
  });
  if (res.status === 204) return undefined as T;
  const body = (await res.json().catch(() => null)) as (T & Partial<ApiError>) | null;
  if (!res.ok) {
    throw new RequestError(
      res.status,
      body?.error?.code ?? "error",
      body?.error?.message ?? (res.status === 413 ? "That file is too large." : "Something went wrong. Please try again."),
    );
  }
  return body as T;
}
