import axios from "axios";
import { getToken as getClerkToken } from "@clerk/nextjs";

export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1";

/**
 * Explicit demo mode (build-time inlined). Must be set before `pnpm build`
 * and aligned with the backend `DEMO_MODE`. Default off: real Clerk auth.
 */
export const DEMO_MODE_ENABLED =
  process.env.NEXT_PUBLIC_DEMO_MODE === "true";

export const DEMO_TOKEN_KEY = "edtech:demo_token";

export function getDemoToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(DEMO_TOKEN_KEY);
}

export function setDemoToken(token: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(DEMO_TOKEN_KEY, token);
}

/**
 * Resolve the bearer token to send: demo token in demo mode, otherwise the
 * signed-in Clerk session token. Returns {} when neither is available
 * (the backend will 401, which is the correct signal).
 */
export async function getAuthHeaders(): Promise<Record<string, string>> {
  if (DEMO_MODE_ENABLED) {
    const demoToken = getDemoToken();
    if (demoToken) return { Authorization: `Bearer ${demoToken}` };
    return {};
  }
  try {
    let token: string | null | undefined;
    if (typeof window !== "undefined") {
      const clerk = (window as unknown as {
        Clerk?: { session?: { getToken: () => Promise<string | null> } };
      }).Clerk;
      if (clerk?.session) {
        token = await clerk.session.getToken();
      } else {
        token = await getClerkToken();
      }
    } else {
      token = await getClerkToken();
    }
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

function textFromUnknown(value: unknown): string | null {
  if (typeof value === "string") {
    return value.trim() ? value : null;
  }
  if (Array.isArray(value)) {
    const parts = value.map(textFromUnknown).filter((part): part is string => part !== null);
    return parts.length > 0 ? parts.join("; ") : null;
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of ["message", "msg", "error", "detail"]) {
      const text = textFromUnknown(record[key]);
      if (text) return text;
    }
  }
  return null;
}

/**
 * Extract the most useful message from this backend's APIError shape
 * ({ error: { message } }) or FastAPI's HTTPException shape ({ detail }).
 */
export function apiErrorMessage(error: unknown, fallback: string): string {
  const data = axios.isAxiosError(error)
    ? error.response?.data
    : (error as { response?: { data?: unknown } } | null)?.response?.data;
  const root =
    data && typeof data === "object" ? (data as Record<string, unknown>) : null;
  const nestedError =
    root?.error && typeof root.error === "object"
      ? (root.error as Record<string, unknown>)
      : null;

  return (
    textFromUnknown(nestedError?.message) ??
    textFromUnknown(root?.detail) ??
    textFromUnknown(root?.message) ??
    fallback
  );
}

const api = axios.create({
  baseURL: API_BASE,
});

api.interceptors.request.use(async (config) => {
  const headers = await getAuthHeaders();
  for (const [key, value] of Object.entries(headers)) {
    config.headers.set(key, value);
  }
  return config;
});

export default api;
