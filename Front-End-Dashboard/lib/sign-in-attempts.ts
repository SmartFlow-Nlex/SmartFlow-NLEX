/*
 * Wrong-attempt limit for the password and the authenticator code (2 Dec 2026, user request: "a maximum limit
 * of 3 attempts, then a cooldown ... like an iPhone").
 *
 * Three wrong tries, then the step pauses with a countdown. Each further round of three waits longer
 * (1, 5, 15, then 60 minutes), the way a phone's passcode screen does. A right answer clears the account's
 * count, and so do 24 hours without a wrong try.
 *
 * Counted per account (the email typed or signed in with) and per step, so one person's mistakes do not lock
 * the next person on a shared PC out of their own account. Kept in this browser's localStorage so a reload or
 * a new tab does not reset the wait.
 *
 * What this is not: a server-side lock. The page sends the password and the code to Supabase directly, so
 * someone calling Supabase without this page is limited only by Supabase's own per-IP rate limits. Moving the
 * limit to the server would need Supabase's auth hooks, which are not on the free plan.
 */

const STORE = "smartflow-signin-attempts";
export const MAX_TRIES = 3;
/** Wait after each round of wrong tries, in seconds. The last one repeats. */
const WAITS_S = [60, 300, 900, 3600];
const FORGET_AFTER_MS = 24 * 3600_000;

type Entry = { fails: number; level: number; until: number; last: number };
export type AttemptStep = "password" | "code";

function load(): Record<string, Entry> {
  try {
    const all = JSON.parse(localStorage.getItem(STORE) ?? "{}");
    return all && typeof all === "object" ? all : {};
  } catch {
    return {};
  }
}

function save(all: Record<string, Entry>) {
  try {
    localStorage.setItem(STORE, JSON.stringify(all));
  } catch {
    /* storage blocked: the limit then lasts only as long as this page */
  }
}

function current(all: Record<string, Entry>, key: string, now: number): Entry {
  const e = all[key];
  if (!e || (e.until <= now && now - e.last > FORGET_AFTER_MS)) return { fails: 0, level: 0, until: 0, last: now };
  return e;
}

/** The key for one account's attempts at one step. */
export function attemptKey(step: AttemptStep, email: string): string {
  return `${step}:${email.trim().toLowerCase()}`;
}

/** Milliseconds left before this account may try this step again; 0 when it may try now. */
export function waitLeft(key: string, now = Date.now()): number {
  const e = load()[key];
  return e && e.until > now ? e.until - now : 0;
}

/**
 * Count one wrong try. Returns how long the step is now paused (0 if not yet), how many tries are left in
 * this round, and the length of the pause those tries lead to.
 */
export function recordWrong(key: string, now = Date.now()): { waitMs: number; triesLeft: number; nextWaitS: number } {
  const all = load();
  const e = current(all, key, now);
  e.fails += 1;
  e.last = now;
  if (e.fails >= MAX_TRIES) {
    e.until = now + WAITS_S[Math.min(e.level, WAITS_S.length - 1)] * 1000;
    e.level += 1;
    e.fails = 0;
  }
  all[key] = e;
  save(all);
  return {
    waitMs: Math.max(0, e.until - now),
    triesLeft: MAX_TRIES - e.fails,
    nextWaitS: WAITS_S[Math.min(e.level, WAITS_S.length - 1)],
  };
}

/** A right answer: this account starts again from three tries and the shortest wait. */
export function clearWrong(key: string) {
  const all = load();
  if (!(key in all)) return;
  delete all[key];
  save(all);
}

/** A countdown as m:ss (or h:mm:ss), rounded up so it never shows 0:00 while still waiting. */
export function formatWait(ms: number): string {
  const s = Math.ceil(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** "1 minute", "15 minutes", "1 hour". */
export function waitWords(seconds: number): string {
  if (seconds >= 3600) return seconds === 3600 ? "1 hour" : `${seconds / 3600} hours`;
  const m = Math.round(seconds / 60);
  return m === 1 ? "1 minute" : `${m} minutes`;
}

/** The message after a wrong try that has not yet paused the step. */
export function triesLeftText(triesLeft: number, nextWaitS: number): string {
  return `${triesLeft} ${triesLeft === 1 ? "try" : "tries"} left before you have to wait ${waitWords(nextWaitS)}.`;
}
