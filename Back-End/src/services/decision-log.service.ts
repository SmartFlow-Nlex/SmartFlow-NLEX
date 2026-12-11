/**
 * Operator decisions, read back from audit_logs (panel revision Z4, Dec 2026): the record behind KPI K12.
 *
 *   recommendation.decided   Accept / Modify / Reject on a prescriptive card (module "decision"), written by
 *                            POST /api/audit-log/activity once middleware/decision-gate.ts has checked the user.
 *   sandbox.command_applied  An applied Sandbox Command: an operator decision, but not a verdict on a
 *                            recommendation, so it is listed and counted on its own and never enters K12.
 *
 * K12, acceptance rate = accepted / (accepted + modified + rejected), counts each operator's LATEST decision on each
 * recommendation in the window. A recommendation is one card's wording at one moment (rec_key, a hash of the card id
 * and the text the card showed, set by the server). Changing one's mind on the same recommendation therefore replaces
 * the earlier verdict instead of counting twice; the earlier entry stays in the log, marked superseded.
 *
 * No new table: audit_logs already has module, entity_id (the card), to_status/outcome (the decision), actor_role and
 * details (the snapshot, note and context).
 */
import { db } from "../config/db.js";

const IN_WINDOW = `"timestamp" >= now() - make_interval(days => $1)`;
// One recommendation per operator and card: the server-set hash, or the entry itself when an entry has none.
const REC = `COALESCE(details->>'rec_key', id::text)`;

export const DECISION_DEFINITIONS = {
  acceptanceRate:
    "K12 acceptance rate = accepted ÷ (accepted + modified + rejected), over the decisions recorded in the window. " +
    "Each operator's latest decision on each recommendation counts once (a recommendation is one card's wording at one moment).",
  accepted: "The operator recorded Accept: the recommendation is carried out as shown. A note is optional.",
  modified: "The operator recorded Modify: the recommendation is carried out with changes, which the required note describes.",
  rejected: "The operator recorded Reject: the recommendation is not carried out, for the reason in the required note.",
  recorded: "Every decision entry in the window, including ones later replaced by the same operator's newer decision on the same recommendation.",
  sandboxApplied: "Sandbox Commands applied in the window. An operator decision, but not a verdict on a recommendation, so it is not part of K12.",
} as const;

type Counts = { accepted: number; modified: number; rejected: number };

export async function getDecisionLog(days: number, limit: number) {
  if (!db) return null;
  const q = (sql: string, params: unknown[] = [days]) => db!.query(sql, params).then((r) => r.rows);
  const [latest, recorded, byCard, applied, items] = await Promise.all([
    q(`WITH latest AS (
         SELECT DISTINCT ON (user_id, entity_id, ${REC}) to_status AS decision
           FROM audit_logs
          WHERE module = 'decision' AND action = 'recommendation.decided' AND ${IN_WINDOW}
          ORDER BY user_id, entity_id, ${REC}, "timestamp" DESC)
       SELECT count(*) FILTER (WHERE decision = 'accepted')::int AS accepted,
              count(*) FILTER (WHERE decision = 'modified')::int AS modified,
              count(*) FILTER (WHERE decision = 'rejected')::int AS rejected
         FROM latest`),
    q(`SELECT count(*)::int AS n, count(DISTINCT user_id)::int AS operators
         FROM audit_logs WHERE module = 'decision' AND action = 'recommendation.decided' AND ${IN_WINDOW}`),
    q(`WITH latest AS (
         SELECT DISTINCT ON (user_id, entity_id, ${REC}) entity_id AS card, details->>'card_title' AS title, to_status AS decision
           FROM audit_logs
          WHERE module = 'decision' AND action = 'recommendation.decided' AND ${IN_WINDOW}
          ORDER BY user_id, entity_id, ${REC}, "timestamp" DESC)
       SELECT card, max(title) AS title,
              count(*) FILTER (WHERE decision = 'accepted')::int AS accepted,
              count(*) FILTER (WHERE decision = 'modified')::int AS modified,
              count(*) FILTER (WHERE decision = 'rejected')::int AS rejected
         FROM latest GROUP BY card ORDER BY count(*) DESC, card`),
    q(`SELECT count(*)::int AS n FROM audit_logs WHERE module = 'decision' AND action = 'sandbox.command_applied' AND ${IN_WINDOW}`),
    q(`SELECT * FROM (
         SELECT id, "timestamp" AS at, user_id AS "user", actor_role AS role, action, entity_id AS card,
                to_status AS decision, details->>'card_title' AS card_title, details->>'page' AS page,
                details->>'note' AS note, details->>'recommendation' AS recommendation,
                details->'values' AS "values", details->'context' AS context,
                details->'actions' AS actions, details->>'command' AS command,
                action = 'recommendation.decided'
                  AND row_number() OVER (PARTITION BY action, user_id, entity_id, ${REC} ORDER BY "timestamp" DESC) > 1 AS superseded
           FROM audit_logs
          WHERE module = 'decision' AND ${IN_WINDOW}) x
        ORDER BY at DESC LIMIT $2`, [days, limit]),
  ]);

  const c = (latest[0] ?? { accepted: 0, modified: 0, rejected: 0 }) as Counts;
  const decided = c.accepted + c.modified + c.rejected;
  return {
    days,
    summary: {
      ...c,
      decided,
      /** accepted / (accepted + modified + rejected); null with no decisions in the window. */
      acceptanceRate: decided > 0 ? c.accepted / decided : null,
      recorded: recorded[0]?.n ?? 0,
      operators: recorded[0]?.operators ?? 0,
      sandboxApplied: applied[0]?.n ?? 0,
    },
    byCard: (byCard as (Counts & { card: string; title: string | null })[]).map((r) => ({
      ...r,
      acceptanceRate: r.accepted + r.modified + r.rejected > 0 ? r.accepted / (r.accepted + r.modified + r.rejected) : null,
    })),
    items,
    definitions: DECISION_DEFINITIONS,
  };
}
