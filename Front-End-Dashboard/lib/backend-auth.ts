/**
 * Who is using the dashboard, told to the backend.
 *
 * installBackendAuth() makes every request to the backend carry the signed-in
 * user's Supabase token, so the audit log can name who did what and with what
 * role (the backend checks the token with Supabase; it does not take a name the
 * page claims). It is installed once, by the dashboard layout, and only touches
 * requests addressed to the backend.
 *
 * logActivity() reports what only the page knows: a page was opened, the user
 * signed in or out, the log was exported.
 */
import { supabase } from "./supabase";
import { deviceTrustFor } from "./account-device";
import { isRead, watchSlow, withReadDeadline } from "./server-status";
import { SESSION_LOST_EVENT } from "./api";

const BACKEND = process.env.NEXT_PUBLIC_BACKEND_URL ?? "http://localhost:4000";

let token: string | null = null;
let userId: string | null = null;
let ready: Promise<void> | null = null;

/* The device pass for this account, sent beside the token so a remembered device's session (password only,
   no code) is accepted by the API (19 Oct 2026; Back-End/src/lib/device-trust.ts). Only ever this account's. */
export function deviceTrustHeader(forUserId: string | null = userId): Record<string, string> {
  const t = deviceTrustFor(forUserId);
  return t ? { "x-device-trust": t.token } : {};
}

function track(): Promise<void> {
  ready ??= supabase.auth
    .getSession()
    .then(({ data }) => {
      token = data.session?.access_token ?? null;
      userId = data.session?.user.id ?? null;
      supabase.auth.onAuthStateChange((_event, session) => {
        token = session?.access_token ?? null;
        userId = session?.user.id ?? null;
      });
    })
    .catch(() => {});
  return ready;
}

let installed = false;

export function installBackendAuth(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  void track();
  const original = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith(BACKEND)) return original(input, init);
    /* Every read to the backend gets a deadline and is watched for slowness (21 Nov 2026, audit A9): most pages call
       fetch or cachedJson directly, so this is the one place all of them pass. Writes and callers with their own
       signal are left as they were (lib/server-status.ts). */
    const timed = withReadDeadline(input, init);
    const read = isRead(input, init);
    const send = (i?: RequestInit) => (read ? watchSlow(original(input, i)) : original(input, i));
    if (!token) return send(timed);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    const ours = !headers.has("authorization");
    if (ours) headers.set("authorization", `Bearer ${token}`);
    for (const [k, v] of Object.entries(deviceTrustHeader())) if (!headers.has(k)) headers.set(k, v);
    const first = send({ ...timed, headers });
    // A caller that set its own token (apiFetch) handles its own refusals.
    if (!ours || !read) return first;
    return first.then((res) => renewOnce(res, (fresh) => {
      headers.set("authorization", `Bearer ${fresh}`);
      return send({ ...withReadDeadline(input, init), headers });
    }));
  };
}

/* A refused token on a plain read (30 Nov 2026). Most pages read through fetch or cachedJson, not apiFetch, so a
   token the server stopped accepting used to leave every protected panel on "Couldn't reach the SmartFlow server"
   with no way back but a reload. It showed first on Emissions, the first tab whose data needs a sign-in. Now the
   session is renewed once (one renewal shared by every request refused at the same moment) and the read sent
   again; when renewal fails the session is really over, and the shell is told so it can ask for a sign-in. */
let renewing: Promise<string | null> | null = null;

function renewSession(): Promise<string | null> {
  renewing ??= supabase.auth
    .refreshSession()
    .then(({ data, error }) => (error || !data.session ? null : data.session.access_token))
    .catch(() => null)
    .finally(() => {
      setTimeout(() => { renewing = null; }, 5_000);
    });
  return renewing;
}

async function renewOnce(res: Response, retry: (token: string) => Promise<Response>): Promise<Response> {
  if (res.status !== 401) return res;
  const code = await res.clone().json().then((b) => b?.code as string | undefined).catch(() => undefined);
  if (code !== "token_invalid" && code !== "token_expired") return res;
  const fresh = await renewSession();
  if (!fresh) {
    window.dispatchEvent(new CustomEvent(SESSION_LOST_EVENT));
    return res;
  }
  token = fresh;
  return retry(fresh);
}

export type Activity =
  | { type: "page.viewed"; path: string }
  | { type: "session.login" }
  | { type: "session.authenticator_added" }
  | { type: "session.logout" }
  | { type: "session.password_reset" }
  | { type: "session.password_changed" }
  | { type: "session.idle_timeout"; minutes: number }
  | { type: "settings.updated"; fields: ("display_name" | "idle_minutes")[] }
  | { type: "session.signed_out_everywhere" }
  | { type: "audit.exported"; rows: number; format: "json" | "csv" }
  /* Applying a Sandbox Command (panel revision Z4, Dec 2026): what was typed, the parser's reply and each applied
     action as the Proposed changes list worded it. The backend caps every field and requires a signed-in role. */
  | {
      type: "sandbox.command_applied";
      command?: string;
      reply?: string;
      actions: string[];
      actionTypes?: string[];
      direction?: "NB" | "SB";
      view?: "NB" | "SB" | "Both";
      window?: string;
    };

/**
 * Report an activity to the audit log. Never throws and never holds the page up for
 * long. `accessToken` is for the sign-in page, which has a token before this module does.
 */
/** Ask the backend to email the account that its password just changed. Never throws; says whether it sent. */
export async function notifyPasswordChanged(how: "settings" | "reset", accessToken?: string): Promise<boolean> {
  try {
    await track();
    const bearer = accessToken ?? token;
    const r = await fetch(`${BACKEND}/api/auth/password-changed`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...deviceTrustHeader() },
      body: JSON.stringify({ how }),
    });
    const j = await r.json().catch(() => null);
    return !!j?.data?.sent;
  } catch {
    return false;
  }
}

export async function logActivity(activity: Activity, accessToken?: string): Promise<void> {
  try {
    await track();
    const bearer = accessToken ?? token;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
    await fetch(`${BACKEND}/api/audit-log/activity`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...deviceTrustHeader() },
      body: JSON.stringify(activity),
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
  } catch {
    // The audit log records the work; it must never stand in its way.
  }
}

/** A page view, at most once per page per ten minutes per tab: a refresh or a quick back-and-forth is not a new visit. */
export function logPageView(path: string): void {
  const key = `audit:viewed:${path}`;
  try {
    const last = Number(sessionStorage.getItem(key) ?? 0);
    if (Date.now() - last < 10 * 60_000) return;
    sessionStorage.setItem(key, String(Date.now()));
  } catch {
    // No sessionStorage (private mode, blocked storage): log every view instead.
  }
  void logActivity({ type: "page.viewed", path });
}
