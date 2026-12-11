/* Operator decisions on prescriptive outputs (panel revision Z4, Dec 2026).
 *
 * The human step of the decision-intelligence loop: an operator records Accept, Modify or Reject on a card, and the
 * backend writes it to the audit log (POST /api/audit-log/activity, type "recommendation.decided", module
 * "decision"). The Audit Log page's Decisions section reads them back as KPI K12, acceptance rate =
 * accepted ÷ (accepted + modified + rejected).
 *
 * The ids mirror Back-End/src/lib/decision-cards.ts, which names each card's title and page and decides who may
 * record a decision on it (the page's own role rule). Keep the two lists in step.
 */
import { apiFetch, BACKEND } from "./api";

export type DecisionCardId =
  | "traffic.staffing_priority"
  | "traffic.congestion_response"
  | "traffic.event_intervention"
  | "incident.resource_staging"
  | "incident.patrol_alert"
  | "incident.clearance_protocol"
  | "emissions.reduction_strategy"
  | "emissions.class3_advisory"
  | "emissions.tolling"
  | "sandbox.recommendations";

export type DecisionChoice = "accepted" | "modified" | "rejected";

/** The figures the card showed at the moment of the decision: short snake_case keys, plain values (max 16). */
export type DecisionValues = Record<string, string | number | boolean | null>;

/** Where and when the recommendation applies, as far as the card knows it. */
export type DecisionContext = {
  exit?: string;
  segment?: string;
  direction?: "NB" | "SB" | "Both";
  window?: string;
  range?: string;
  model?: string;
  runAt?: string;
};

export type DecisionInput = {
  card: DecisionCardId;
  decision: DecisionChoice;
  note?: string;
  recommendation: string;
  values?: DecisionValues;
  context?: DecisionContext;
};

/** The longest note the API keeps (Back-End/src/validators/audit-log.validator.ts DECISION_NOTE_MAX). */
export const DECISION_NOTE_MAX = 500;

export type DecisionResult = { ok: true; at: string; role: string | null } | { ok: false; message: string };

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Drop empty context fields and clip every text to the API's limits, so a long label never fails the whole record. */
function tidy(input: DecisionInput) {
  const context = Object.fromEntries(
    Object.entries(input.context ?? {})
      .filter(([, v]) => typeof v === "string" && v.trim() !== "")
      .map(([k, v]) => [k, k === "direction" ? v : clip(String(v).trim(), k === "window" ? 120 : k === "runAt" ? 40 : 80)]),
  );
  const values = Object.fromEntries(
    Object.entries(input.values ?? {})
      .filter(([k, v]) => /^[a-z][a-z0-9_]{0,39}$/.test(k) && v !== undefined && (typeof v !== "number" || Number.isFinite(v)))
      .slice(0, 16)
      .map(([k, v]) => [k, typeof v === "string" ? clip(v, 160) : v]),
  );
  return {
    type: "recommendation.decided" as const,
    card: input.card,
    decision: input.decision,
    ...(input.note?.trim() ? { note: input.note.trim().slice(0, DECISION_NOTE_MAX) } : {}),
    recommendation: clip(input.recommendation.replace(/\s+/g, " ").trim(), 600),
    ...(Object.keys(values).length ? { values } : {}),
    ...(Object.keys(context).length ? { context } : {}),
  };
}

/** Record a decision and say whether it was stored. Never throws. */
export async function recordDecision(input: DecisionInput): Promise<DecisionResult> {
  try {
    const res = await apiFetch(`${BACKEND}/api/audit-log/activity`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(tidy(input)),
    });
    const body = await res.json().catch(() => null);
    if (res.ok && body?.success) return { ok: true, at: body.data?.at ?? new Date().toISOString(), role: body.data?.role ?? null };
    if (res.status === 401) return { ok: false, message: "Your sign-in could not be confirmed. Sign in again, then record the decision." };
    if (res.status === 403) return { ok: false, message: "Your role cannot record decisions on this page." };
    if (res.status === 429) return { ok: false, message: "Too many reports from this network just now. Wait a minute and try again." };
    return { ok: false, message: body?.error ?? body?.message ?? `The decision was not recorded (HTTP ${res.status}).` };
  } catch {
    return { ok: false, message: "Couldn't reach the SmartFlow server. The decision was not recorded." };
  }
}

/** A short stable key for one wording of a recommendation, so a decision is remembered until the advice changes. */
export function recommendationKey(card: DecisionCardId, text: string): string {
  let h = 2166136261;
  const s = `${card}\n${text}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${card}:${(h >>> 0).toString(36)}`;
}
