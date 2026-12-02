import type { Request, Response, NextFunction } from "express";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "../config/env.js";
import { deviceTrustValid, trustRevokedAt } from "../lib/device-trust.js";
import { resolveRole, PENDING_ROLE } from "../lib/user-roles.js";

/*
 * Session verification and role authorization.
 *
 * Four things changed here, each for a reason worth keeping written down.
 *
 * 1. The project URL and anon key were hardcoded as fallbacks. A deployment
 *    that set neither variable therefore started cleanly and verified operator
 *    tokens against the development project -- the failure a reader would least
 *    expect, because nothing looks broken. The client is now built from env
 *    only, and a protected route with no configuration refuses to serve rather
 *    than guessing (see requireConfigured below).
 *
 * 2. An expired token returned 403. HTTP reserves 401 for "your credential did
 *    not authenticate you, try again" and 403 for "it authenticated you and the
 *    answer is still no". Returning 403 for both made the two indistinguishable
 *    to a client, which is why the dashboard could not implement a silent
 *    refresh: it had no way to tell a stale token from a forbidden role, and
 *    retrying the second is pointless. 401 now means refresh and retry; 403
 *    means stop.
 *
 * 3. The role fell back to "data-analyst", the most privileged role, whenever
 *    user_metadata carried none. Least privilege now applies instead.
 *
 * 4. A password alone no longer opens a protected route (7 Oct 2026). Sign-in
 *    has a second step, a code from an authenticator app, and Supabase records
 *    which steps a session has passed in the token's `aal` claim: "aal1" after
 *    the password, "aal2" after the code. The sign-in page asks for the code,
 *    but that page runs in the operator's browser and can be skipped by anyone
 *    who calls Supabase directly with a stolen password. So the claim is
 *    checked here, where it cannot be skipped: a token that is genuine but
 *    still at "aal1" is answered 401 `mfa_required`.
 */

/** Mirrors Front-End-Dashboard/lib/auth-access.ts. Keep the two in step. */
const FALLBACK_ROLE = "incident-operator";

let client: SupabaseClient | null = null;

/** Built once, and only when both variables are present. */
function getSupabase(): SupabaseClient | null {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return null;
  if (!client) client = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY);
  return client;
}

export interface AuthenticatedRequest extends Request {
  user?: any;
  userRole?: string;
}

/* Tokens Supabase has already accepted, remembered for up to a minute.
 *
 * Every protected request used to wait on a round trip to Supabase (measured
 * 0.2-0.6 s) before its handler ran, even for the same token a moment apart.
 * A minute is short against a token's hour of life: a sign-out elsewhere, or a
 * role change, takes effect within it. An entry never outlives the token's own
 * expiry, and only acceptances are kept, so a rejected token is always asked
 * about again. (7 Oct 2026, latency pass.) */
const ACCEPTED_TTL_MS = 60_000;
const accepted = new Map<string, { until: number; user: any; role: string }>();

/**
 * The token's payload, or {} when it cannot be read. Decoded, not verified: a
 * claim read here means something only for a token Supabase has accepted.
 */
function claimsOf(token: string): Record<string, unknown> {
  try {
    const claims = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"));
    return claims && typeof claims === "object" ? claims : {};
  } catch {
    return {};
  }
}

/** The token's own expiry in ms (the JWT's exp claim), or 0 when it cannot be read. */
function expiryOf(token: string): number {
  const exp = claimsOf(token).exp;
  return typeof exp === "number" ? exp * 1000 : 0;
}

/**
 * Whether the session behind this token passed the authenticator code as well
 * as the password. Anything other than an explicit "aal2" is a no, including a
 * token with no `aal` claim at all.
 */
function passedSecondStep(token: string): boolean {
  return claimsOf(token).aal === "aal2";
}

/** The device pass a browser sends in place of the code (lib/device-trust.ts), if any. */
export const DEVICE_TRUST_HEADER = "x-device-trust";

/* Passed the code, or carries a valid device pass for this very account (19 Oct 2026: "remember this device
   for 7 days"). The pass never replaces the password: the token itself still has to be a live Supabase
   session, which only a correct password opens. */
function signedInEnough(token: string, user: { id?: string; user_metadata?: Record<string, unknown> } | null | undefined, deviceTrust: string | undefined): boolean {
  return passedSecondStep(token) || deviceTrustValid(deviceTrust, user?.id, trustRevokedAt(user?.user_metadata));
}

/** True when the request's own token passed the authenticator code (a device pass does not count). */
export function requestPassedCode(req: Request): boolean {
  const token = req.headers.authorization?.split(" ")[1];
  return !!token && passedSecondStep(token);
}

/**
 * Verify the bearer token and attach the caller's identity and role.
 *
 * `code` is machine-readable so the dashboard can act on the reason rather than
 * parsing prose: "token_expired" and "token_invalid" are worth a refresh
 * attempt, the others are not.
 */
export async function authenticateToken(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  // What a protected route answers depends on who asked, so the route cache
  // must never store it (routeCache reads this flag).
  res.locals.authRequired = true;
  const supabase = getSupabase();
  if (!supabase) {
    // Fail closed. An endpoint that cannot verify a token must not serve the
    // data it was protecting.
    return res.status(503).json({
      success: false,
      code: "auth_unconfigured",
      message: "Authentication is not configured on this server",
    });
  }

  const authHeader = req.headers["authorization"];
  const token = authHeader && authHeader.split(" ")[1];

  if (!token) {
    return res.status(401).json({
      success: false,
      code: "token_missing",
      message: "Access token is required",
    });
  }

  const deviceTrust = req.header(DEVICE_TRUST_HEADER) ?? undefined;
  // Keyed with the pass, so a token let in on a pass is not let in again without it.
  const cacheKey = `${token}|${deviceTrust ?? ""}`;
  const known = accepted.get(cacheKey);
  if (known && Date.now() < known.until) {
    req.user = known.user;
    req.userRole = known.role;
    return next();
  }

  try {
    const { data: { user }, error } = await supabase.auth.getUser(token);

    /* Supabase not answering is not a bad token (30 Nov 2026). Network failures come back as an error with no
       HTTP status (AuthRetryableFetchError) or a 5xx; answering those "token_invalid" told the dashboard the user
       was signed out when only the check had failed. 503 says "try again", and nothing is let through. */
    const status = (error as { status?: number } | null)?.status;
    if (error && (error.name === "AuthRetryableFetchError" || !status || status >= 500)) {
      return res.status(503).json({
        success: false,
        code: "auth_unavailable",
        message: "Sign-in could not be checked just now; try again in a moment",
      });
    }

    if (error || !user) {
      const expired = /expire/i.test(error?.message ?? "");
      // Supabase's own reason, never the token: "session ... does not exist" means the session was revoked (a
      // sign-out elsewhere, or a reused refresh token), which no refresh can bring back (30 Nov 2026).
      if (!expired) console.warn(`[auth] Supabase refused a token: ${status ?? "-"} ${error?.message ?? "no user"}`);
      return res.status(401).json({
        success: false,
        code: expired ? "token_expired" : "token_invalid",
        message: expired ? "Access token has expired" : "Access token is invalid",
      });
    }

    // Supabase accepted the token, so its claims can be believed. A session
    // that stopped after the password is authentic and still not enough.
    // 401 rather than 403: the caller can fix it, by finishing sign-in. Not
    // by refreshing, though; a refreshed token keeps the level it had.
    if (!signedInEnough(token, user, deviceTrust)) {
      return res.status(401).json({
        success: false,
        code: "mfa_required",
        message: "Sign-in is not complete: an authenticator code is required",
      });
    }

    // The role is the server's decision (lib/user-roles.ts), never the user-editable user_metadata (9 Nov 2026).
    const role = await resolveRole(user);
    if (role === PENDING_ROLE) {
      return res.status(403).json({
        success: false,
        code: "role_pending",
        message: "Your account is waiting for an administrator to assign a role",
      });
    }
    req.user = user;
    req.userRole = role;
    const until = Math.min(Date.now() + ACCEPTED_TTL_MS, expiryOf(token));
    if (until > Date.now()) {
      if (accepted.size > 500) accepted.clear(); // bounded: a burst of new tokens simply starts over
      accepted.set(cacheKey, { until, user, role: req.userRole ?? FALLBACK_ROLE });
    }
    next();
  } catch (err) {
    return res.status(500).json({
      success: false,
      code: "auth_error",
      message: "Internal server authentication error",
    });
  }
}

/**
 * The user a bearer token belongs to, checked with Supabase, or null when the
 * token is missing, invalid, Supabase is not configured, or it does not answer
 * in time. For the audit log, which must name who did something without ever
 * slowing the action down: answers are cached for five minutes per token, and a
 * lookup gives up after four seconds. Same client and same least-privilege
 * fallback role as authenticateToken, and the same second-step rule: a session
 * that stopped after the password names nobody, so knowing a password is not
 * enough to write log entries under that operator's name.
 */
const verified = new Map<string, { at: number; user: { email: string; role: string } | null }>();
export async function verifiedUser(token: string | undefined, deviceTrust?: string): Promise<{ email: string; role: string } | null> {
  const supabase = getSupabase();
  if (!token || !supabase) return null;
  const key = `${token}|${deviceTrust ?? ""}`;
  const hit = verified.get(key);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.user;
  const lookup = supabase.auth.getUser(token).then(async ({ data, error }) =>
    error || !data.user || !signedInEnough(token, data.user, deviceTrust)
      ? null
      : { email: data.user.email ?? data.user.id, role: await resolveRole(data.user) });
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 4_000));
  const user = await Promise.race([lookup.catch(() => null), timeout]);
  if (verified.size > 500) verified.clear();
  verified.set(key, { at: Date.now(), user });
  return user;
}

/**
 * Restrict a route to the listed roles.
 *
 * Always 403: the caller authenticated successfully and the token is current,
 * so there is nothing for them to retry.
 */
export function authorizeRoles(allowedRoles: string[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.userRole) {
      return res.status(403).json({
        success: false,
        code: "role_missing",
        message: "Access denied: user role not defined",
      });
    }

    if (!allowedRoles.includes(req.userRole)) {
      return res.status(403).json({
        success: false,
        code: "role_denied",
        message: "Access denied: unauthorized role",
      });
    }

    next();
  };
}
