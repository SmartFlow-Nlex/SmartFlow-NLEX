/* Panel revision Z4 (Dec 2026)  Operator decision capture
 * src/validators/audit-log.validator.ts: ActivitySchema's "recommendation.decided" and "sandbox.command_applied"
 *   members (the only decision types POST /api/audit-log/activity accepts), DecisionsQuerySchema.
 * src/lib/decision-cards.ts: the card registry that names each card's title, page and allowed roles. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { ActivitySchema, DecisionsQuerySchema, DECISION_NOTE_MAX } from "../../src/validators/audit-log.validator.js";
import { DECISION_CARDS, decisionRolesFor, recommendationSubject } from "../../src/lib/decision-cards.js";

const base = { type: "recommendation.decided", card: "traffic.congestion_response", recommendation: "Deploy counter-flow at Balintawak." };

test("Z4-a: Accept needs no note; Modify and Reject do", () => {
  assert.equal(ActivitySchema.safeParse({ ...base, decision: "accepted" }).success, true);
  assert.equal(ActivitySchema.safeParse({ ...base, decision: "modified" }).success, false);
  assert.equal(ActivitySchema.safeParse({ ...base, decision: "rejected", note: "   " }).success, false, "a blank note is no note");
  assert.equal(ActivitySchema.safeParse({ ...base, decision: "rejected", note: "No counter-flow crew on shift." }).success, true);
});

test("Z4-b: unknown cards, decisions and extra keys are refused", () => {
  assert.equal(ActivitySchema.safeParse({ ...base, card: "traffic.anything", decision: "accepted" }).success, false);
  assert.equal(ActivitySchema.safeParse({ ...base, decision: "approved" }).success, false);
  assert.equal(ActivitySchema.safeParse({ ...base, decision: "accepted", user: "someone@else" }).success, false, "no claim about who decided");
  assert.equal(ActivitySchema.safeParse({ ...base, decision: "accepted", context: { exit: "Balintawak", sql: "x" } }).success, false);
  assert.equal(ActivitySchema.safeParse({ ...base, decision: "accepted", values: { "Bad Key": 1 } }).success, false);
});

test("Z4-c: text is capped and stripped of control characters", () => {
  const r = ActivitySchema.safeParse({ ...base, decision: "modified", note: `ok\u0007${"x".repeat(DECISION_NOTE_MAX + 100)}`, recommendation: "line one\nline two\u001b[31m" });
  assert.equal(r.success, true);
  if (!r.success || r.data.type !== "recommendation.decided") return;
  assert.equal(r.data.note!.length, DECISION_NOTE_MAX);
  assert.ok(!/[\u0000-\u0008\u000B-\u001F\u007F]/.test(r.data.note!));
  assert.equal(r.data.recommendation, "line one line two[31m");
  assert.equal(ActivitySchema.safeParse({ ...base, decision: "rejected", note: "x".repeat(DECISION_NOTE_MAX * 2 + 1) }).success, false, "absurdly long input is refused outright");
});

test("Z4-d: a Sandbox Command apply lists what was applied", () => {
  assert.equal(ActivitySchema.safeParse({ type: "sandbox.command_applied", actions: [] }).success, false);
  assert.equal(ActivitySchema.safeParse({ type: "sandbox.command_applied", actions: ["Close lane 1 NB, Km 20–21"], direction: "NB", actionTypes: ["close_lane"] }).success, true);
  assert.equal(ActivitySchema.safeParse({ type: "sandbox.command_applied", actions: ["x"], actionTypes: ["DROP TABLE"] }).success, false);
});

test("Z4-e: who may decide follows the page rules (Emissions: TCC operator and Data analyst)", () => {
  assert.deepEqual([...decisionRolesFor("emissions.tolling")!].sort(), ["data-analyst", "tcc-operator"]);
  assert.ok(decisionRolesFor("incident.patrol_alert")!.includes("incident-operator"));
  assert.equal(decisionRolesFor("toString"), undefined, "no prototype keys");
  for (const c of Object.values(DECISION_CARDS)) assert.match(c.page, /^\/dashboard\/[a-z-]+$/);
});

test("Z4-f: the decisions summary takes a bounded window", () => {
  assert.deepEqual(DecisionsQuerySchema.parse({}), { days: 30, limit: 200 });
  assert.equal(DecisionsQuerySchema.safeParse({ days: "0" }).success, false);
  assert.equal(DecisionsQuerySchema.safeParse({ days: "366" }).success, false);
});

test("Z4-g: K12 groups the Sandbox's live advice by carriageway and wording, not by its moving figures", () => {
  const a = recommendationSubject("sandbox.recommendations", "Average speed 41 km/h, 1,250 veh/h turned away.", "NB");
  const b = recommendationSubject("sandbox.recommendations", "Average speed 38 km/h, 1,310 veh/h turned away.", "NB");
  const c = recommendationSubject("sandbox.recommendations", "Average speed 38 km/h, 1,310 veh/h turned away.", "SB");
  assert.equal(a, b, "same advice, figures moved");
  assert.notEqual(b, c, "the other carriageway is another recommendation");
  // A prescriptive card's figures belong to its run: a new figure is a new recommendation.
  assert.notEqual(
    recommendationSubject("traffic.staffing_priority", "Open 6 booths at 17:00."),
    recommendationSubject("traffic.staffing_priority", "Open 7 booths at 17:00."),
  );
});
