export class UpstreamError extends Error {
  constructor(
    readonly service: string,
    readonly status: number,
    detail: string,
  ) {
    super(`${service} answered ${status}: ${detail}`);
    this.name = "UpstreamError";
  }
}

interface FetchOpts {
  service: string;
  headers?: Record<string, string>;
  method?: "GET" | "POST";
  body?: unknown;
  timeoutMs?: number;
  /** Retries after a 429 or 5xx, waiting 1.5 s then 3 s. */
  retries?: number;
}

/** Fetches JSON from an upstream API and names the service in any error. */
export async function fetchJson<T>(url: string, opts: FetchOpts): Promise<T> {
  const { service, headers = {}, method = "GET", body, timeoutMs = 15_000, retries = 2 } = opts;
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 1500 * attempt));
    try {
      const res = await fetch(url, {
        method,
        headers: {
          accept: "application/json",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      });
      if (res.ok) return (await res.json()) as T;

      const detail = (await res.text()).slice(0, 300);
      lastError = new UpstreamError(service, res.status, detail);
      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable) throw lastError;
    } catch (err) {
      if (err instanceof UpstreamError && err.status !== 429 && err.status < 500) throw err;
      lastError = err instanceof UpstreamError ? err : new UpstreamError(service, 0, String(err));
    }
  }
  throw lastError;
}
