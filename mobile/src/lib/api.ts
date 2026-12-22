import Constants from "expo-constants";

export const API_BASE = (
  process.env.EXPO_PUBLIC_API_BASE_URL ||
  Constants.expoConfig?.extra?.apiBaseUrl ||
  "https://geiger.studio/events"
).replace(/\/+$/, "");

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; status: number };

type ApiInit = {
  method?: string;
  body?: unknown;
  token?: string;
  // Control calls carry the team token; their 401 must not sign the attendee out.
  onUnauthorized?: "signOut" | "ignore";
};

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(fn: (() => void) | null) {
  unauthorizedHandler = fn;
}

function parseJson<T>(text: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    return {} as T;
  }
}

const TIMEOUT_MS = 20_000;

// Expo's fetch never times out on its own, so a dropped connection would leave a screen loading forever.
export function withTimeout<T>(run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error("Timed out"));
      controller.abort();
    }, TIMEOUT_MS);
  });
  return Promise.race([run(controller.signal), limit]).finally(() => clearTimeout(timer));
}

export async function api<T>(
  path: string,
  init: ApiInit = {},
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    "x-geiger-client": "mobile",
  };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (init.token) headers.Authorization = `Bearer ${init.token}`;

  const method = init.method || "GET";
  const send = async (signal?: AbortSignal) => {
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal,
    });
    return { res, text: await res.text().catch(() => "{}") };
  };

  let reply: Awaited<ReturnType<typeof send>>;
  try {
    // Only reads are cut off: a write that timed out may still have gone through.
    reply = method === "GET" ? await withTimeout(send) : await send();
  } catch {
    return { ok: false, error: "Couldn't connect. Check your connection and try again.", status: 0 };
  }

  const { res, text } = reply;
  const data = parseJson<T>(text);
  if (res.status === 401) {
    if (init.onUnauthorized !== "ignore") unauthorizedHandler?.();
    return { ok: false, error: errorText(data), status: 401 };
  }
  if (!res.ok) {
    return { ok: false, error: errorText(data), status: res.status };
  }
  return { ok: true, data };
}

function errorText(data: unknown): string {
  if (data && typeof data === "object" && "error" in data) {
    const err = (data as { error?: unknown }).error;
    if (typeof err === "string" && err) return err;
  }
  return "Something went wrong.";
}
