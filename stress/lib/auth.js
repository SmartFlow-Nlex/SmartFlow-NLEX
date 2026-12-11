// Sign-in for the token-only endpoints (Emissions analytics, prescriptive, fleet mix, forecast).
//
// The API does not sign anyone in itself: the dashboard signs in with Supabase directly (password, then a code from
// an authenticator app) and sends the resulting access token as "Authorization: Bearer ...". The API checks it with
// Supabase, insists on the second step (the token's aal claim must be "aal2"), and reads the role from its own
// app_user_roles table (Back-End/src/middleware/auth.middleware.ts, lib/user-roles.ts).
//
// Two ways to supply a token, checked in this order:
//   1. SF_TOKEN            an access token copied from a signed-in dashboard session (lasts about an hour).
//   2. SF_SUPABASE_URL, SF_SUPABASE_ANON_KEY, SF_EMAIL, SF_PASSWORD, SF_TOTP_SECRET
//                          k6 signs in once in setup(): password grant, then a TOTP challenge and verify.
//
// Either way ONE token is shared by every VU. The API remembers an accepted token for a minute, so 500 VUs cost
// Supabase about one check a minute, and nothing here ever signs in more than once per run.

import http from 'k6/http';
import crypto from 'k6/crypto';
import encoding from 'k6/encoding';

function base32ToBuffer(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const s = secret.replace(/=+$/, '').replace(/\s+/g, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const out = [];
  for (const c of s) {
    const i = alphabet.indexOf(c);
    if (i < 0) throw new Error('SF_TOTP_SECRET is not base32');
    value = ((value << 5) | i) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out).buffer;
}

/** RFC 6238 TOTP, 30 s step, 6 digits, HMAC-SHA1 (checked against the RFC's test vectors). */
export function totpCode(secret, nowMs = Date.now()) {
  let counter = Math.floor(nowMs / 1000 / 30);
  const msg = new Uint8Array(8);
  for (let i = 7; i >= 0; i--) {
    msg[i] = counter & 0xff;
    counter = Math.floor(counter / 256);
  }
  const hex = crypto.hmac('sha1', base32ToBuffer(secret), msg.buffer, 'hex');
  const b = hex.match(/../g).map((h) => parseInt(h, 16));
  const off = b[19] & 0x0f;
  const bin = ((b[off] & 0x7f) << 24) | (b[off + 1] << 16) | (b[off + 2] << 8) | b[off + 3];
  return String(bin % 1e6).padStart(6, '0');
}

function claimsOf(token) {
  try {
    return JSON.parse(encoding.b64decode(token.split('.')[1], 'rawurl', 's'));
  } catch (_) {
    return {};
  }
}

function signInWithSupabase() {
  const url = (__ENV.SF_SUPABASE_URL || '').replace(/\/+$/, '');
  const key = __ENV.SF_SUPABASE_ANON_KEY;
  const email = __ENV.SF_EMAIL;
  const password = __ENV.SF_PASSWORD;
  const totpSecret = __ENV.SF_TOTP_SECRET;
  if (!url || !key || !email || !password) return null;

  const base = { headers: { apikey: key, 'Content-Type': 'application/json' }, tags: { kind: 'setup', name: 'supabase-auth' }, responseType: 'text' };
  const pw = http.post(`${url}/auth/v1/token?grant_type=password`, JSON.stringify({ email, password }), base);
  if (pw.status !== 200) throw new Error(`Supabase password sign-in failed: HTTP ${pw.status}`);
  const session = pw.json();
  if (claimsOf(session.access_token).aal === 'aal2') return session.access_token;

  const factor = ((session.user && session.user.factors) || []).find((f) => f.factor_type === 'totp' && f.status === 'verified');
  if (!factor) throw new Error('The test account has no verified authenticator factor; the API refuses tokens without one.');
  if (!totpSecret) throw new Error('SF_TOTP_SECRET is required: the API only accepts tokens that passed the authenticator code.');

  const authed = { ...base, headers: { ...base.headers, Authorization: `Bearer ${session.access_token}` } };
  const ch = http.post(`${url}/auth/v1/factors/${factor.id}/challenge`, '{}', authed);
  if (ch.status !== 200) throw new Error(`Supabase MFA challenge failed: HTTP ${ch.status}`);
  const verify = http.post(
    `${url}/auth/v1/factors/${factor.id}/verify`,
    JSON.stringify({ challenge_id: ch.json('id'), code: totpCode(totpSecret) }),
    authed,
  );
  if (verify.status !== 200) throw new Error(`Supabase MFA verify failed: HTTP ${verify.status}`);
  return verify.json('access_token');
}

/**
 * The shared access token, or null when none is configured. Fails the run up front if the token would expire before
 * the test ends, rather than letting the last stretch fill with 401s.
 */
export function obtainToken(testDurationMs) {
  let token = __ENV.SF_TOKEN || null;
  let source = token ? 'SF_TOKEN' : null;
  if (!token) {
    token = signInWithSupabase();
    source = token ? 'supabase-password+totp' : null;
  }
  if (!token) return { token: null, source: 'none' };

  const claims = claimsOf(token);
  if (claims.aal !== 'aal2') throw new Error(`Token aal is "${claims.aal}", not "aal2": the API will answer 401 mfa_required.`);
  const expMs = typeof claims.exp === 'number' ? claims.exp * 1000 : 0;
  const neededUntil = Date.now() + testDurationMs + 120_000;
  if (expMs && expMs < neededUntil) {
    const left = Math.round((expMs - Date.now()) / 60000);
    throw new Error(
      `The token expires in ${left} min but this run needs ${Math.round((neededUntil - Date.now()) / 60000)} min. ` +
        'Use a fresh token, shorten HOLD, or run with SKIP_AUTH=1.',
    );
  }
  return { token, source, expiresAt: expMs ? new Date(expMs).toISOString() : null, role: claims.user_role || null };
}
