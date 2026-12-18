/**
 * Typed API client for the Kiataker landlord app.
 *
 * - Talks to the same NestJS API as web/WhatsApp (base URL from EXPO_PUBLIC_API_BASE_URL).
 * - Attaches the bearer access token; on a 401 it refreshes once (concurrency-safe:
 *   parallel requests share one refresh), then retries. If refresh fails, it signs out.
 * - Surfaces a typed ApiError carrying the server's `code`/`message` so screens can
 *   show human copy instead of a raw string.
 * - Every response is parsed through a zod schema at the call site (see endpoints.ts),
 *   so malformed data fails loud rather than silently flowing into the UI.
 */
import { loadTokens, saveTokens, clearTokens, type StoredTokens } from "../auth/token-storage";

const DEFAULT_BASE = "http://localhost:4000";

export function apiBaseUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_BASE_URL;
  return (fromEnv && fromEnv.trim()) || DEFAULT_BASE;
}

const V1 = () => `${apiBaseUrl()}/v1`;

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;
  constructor(status: number, code: string, message: string, requestId?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
  get isAuth(): boolean {
    return this.status === 401 || this.status === 403;
  }
  get isOffline(): boolean {
    return this.status === 0;
  }
}

type SignOutHandler = () => void;
let onForcedSignOut: SignOutHandler | null = null;
/** The auth store registers this so a failed refresh can clear app state. */
export function setForcedSignOutHandler(handler: SignOutHandler | null): void {
  onForcedSignOut = handler;
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
  /** Attach the bearer token (default true). */
  auth?: boolean;
  /** Idempotency-Key header — a retried write with the same key never duplicates. */
  idempotencyKey?: string;
  signal?: AbortSignal;
}

/** The refreshed tokens; null when the server refused the refresh; "offline" when it couldn't be reached. */
type RefreshResult = StoredTokens | null | "offline";
let refreshInFlight: Promise<RefreshResult> | null = null;

async function refreshTokens(): Promise<RefreshResult> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    const current = await loadTokens();
    if (!current) return null;
    try {
      const res = await fetch(`${V1()}/auth/refresh`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ refreshToken: current.refreshToken }),
      });
      if (!res.ok) return null;
      // The API rotates the refresh token on every refresh (SI-APP-06): persist the
      // new one it returns, falling back to the current token only for safety.
      const json = (await res.json()) as { accessToken?: string; refreshToken?: string; expiresIn?: number };
      if (!json.accessToken) return null;
      const next: StoredTokens = {
        accessToken: json.accessToken,
        refreshToken: json.refreshToken ?? current.refreshToken,
      };
      await saveTokens(next);
      return next;
    } catch {
      // A dropped connection is not a refused session: keep the tokens and try again later.
      return "offline";
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

async function parseError(res: Response): Promise<ApiError> {
  let code = "REQUEST_FAILED";
  let message = "Something went wrong. Try again.";
  let requestId: string | undefined;
  try {
    const json = (await res.json()) as { code?: string; message?: string; requestId?: string };
    if (json.code) code = json.code;
    if (json.message) message = json.message;
    requestId = json.requestId;
  } catch {
    /* non-JSON error body */
  }
  return new ApiError(res.status, code, message, requestId);
}

async function doFetch(path: string, opts: RequestOptions, token: string | null): Promise<Response> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (opts.auth !== false && token) headers["authorization"] = `Bearer ${token}`;
  if (opts.idempotencyKey) headers["idempotency-key"] = opts.idempotencyKey;
  return fetch(`${V1()}${path}`, {
    method: opts.method ?? "GET",
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    signal: opts.signal,
  });
}

export async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const tokens = opts.auth === false ? null : await loadTokens();
  let res: Response;
  try {
    res = await doFetch(path, opts, tokens?.accessToken ?? null);
  } catch {
    throw new ApiError(0, "OFFLINE", "You appear to be offline. Check your connection and try again.");
  }

  if (res.status === 401 && opts.auth !== false) {
    const refreshed = await refreshTokens();
    if (refreshed === "offline") {
      throw new ApiError(0, "OFFLINE", "You appear to be offline. Check your connection and try again.");
    }
    if (!refreshed) {
      await clearTokens();
      onForcedSignOut?.();
      throw new ApiError(401, "UNAUTHENTICATED", "Your session expired. Sign in again.");
    }
    try {
      res = await doFetch(path, opts, refreshed.accessToken);
    } catch {
      throw new ApiError(0, "OFFLINE", "You appear to be offline. Check your connection and try again.");
    }
  }

  if (!res.ok) throw await parseError(res);

  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export const api = {
  get: <T>(path: string, opts?: Omit<RequestOptions, "method" | "body">) =>
    request<T>(path, { ...opts, method: "GET" }),
  post: <T>(path: string, body?: unknown, opts?: Omit<RequestOptions, "method" | "body">) =>
    request<T>(path, { ...opts, method: "POST", body }),
  put: <T>(path: string, body?: unknown, opts?: Omit<RequestOptions, "method" | "body">) =>
    request<T>(path, { ...opts, method: "PUT", body }),
  del: <T>(path: string, opts?: Omit<RequestOptions, "method" | "body">) =>
    request<T>(path, { ...opts, method: "DELETE" }),
};
