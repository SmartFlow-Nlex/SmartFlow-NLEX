import type { Role } from "./user-roles.js";

/**
 * The prescriptive outputs an operator can decide on (panel revision Z4, Dec 2026): the human step of the
 * decision-intelligence loop. Each card's Accept / Modify / Reject is recorded in audit_logs through
 * POST /api/audit-log/activity (type "recommendation.decided", module "decision").
 *
 * The page names the card by its id only. Its title, route and tab are taken from here, so an entry can never
 * claim a card or page the dashboard does not have, and who may decide follows the page rules of
 * Front-End-Dashboard/lib/auth-access.ts: Traffic, Incidents and the Sandbox are open to all three roles,
 * Emissions (/dashboard/sustainability) to the TCC operator and the Data analyst only. Keep the ids in step with
 * Front-End-Dashboard/components/dashboard/DecisionControl.tsx.
 */
const ALL: readonly Role[] = ["data-analyst", "tcc-operator", "incident-operator"];
const OPS: readonly Role[] = ["data-analyst", "tcc-operator"];

export type DecisionCard = { title: string; page: string; tab: string; roles: readonly Role[] };

export const DECISION_CARDS = {
  "traffic.staffing_priority": { title: "Staffing Priority", page: "/dashboard/traffic", tab: "Prescriptive", roles: ALL },
  "traffic.congestion_response": { title: "Congestion Response Advisory", page: "/dashboard/traffic", tab: "Prescriptive", roles: ALL },
  "traffic.event_intervention": { title: "Event Intervention Ranking", page: "/dashboard/traffic", tab: "Prescriptive", roles: ALL },
  "incident.resource_staging": { title: "Resource Staging & Patrol Repositioning", page: "/dashboard/incident", tab: "Prescriptive", roles: ALL },
  "incident.patrol_alert": { title: "Patrol Alert Schedule", page: "/dashboard/incident", tab: "Prescriptive", roles: ALL },
  "incident.clearance_protocol": { title: "Clearance Response Protocol", page: "/dashboard/incident", tab: "Prescriptive", roles: ALL },
  "emissions.reduction_strategy": { title: "Emission Reduction Strategy", page: "/dashboard/sustainability", tab: "Prescriptive", roles: OPS },
  "emissions.class3_advisory": { title: "Class 3 Window Advisory", page: "/dashboard/sustainability", tab: "Prescriptive", roles: OPS },
  "emissions.tolling": { title: "Tolling Recommendation", page: "/dashboard/sustainability", tab: "Prescriptive", roles: OPS },
  "sandbox.recommendations": { title: "Sandbox Recommendations", page: "/dashboard/scenario-sandbox", tab: "Recommendations", roles: ALL },
} as const satisfies Record<string, DecisionCard>;

export type DecisionCardId = keyof typeof DECISION_CARDS;
export const DECISION_CARD_IDS = Object.keys(DECISION_CARDS) as [DecisionCardId, ...DecisionCardId[]];

export const DECISIONS = ["accepted", "modified", "rejected"] as const;
export type Decision = (typeof DECISIONS)[number];

/** Applying a Sandbox Command is an operator decision too: open to every role that can open the sandbox. */
export const SANDBOX_COMMAND_ROLES: readonly Role[] = ALL;

/** The roles that may record a decision on `card`; undefined for an id this registry does not know. */
export function decisionRolesFor(card: unknown): readonly Role[] | undefined {
  return typeof card === "string" && Object.prototype.hasOwnProperty.call(DECISION_CARDS, card)
    ? DECISION_CARDS[card as DecisionCardId].roles
    : undefined;
}

/**
 * What makes two decisions "on the same recommendation" for K12 (the server hashes this into rec_key). A prescriptive
 * card's wording only changes with a new run or another filter, so the wording itself is the subject. The Sandbox's
 * advice carries live figures that move every second, so its subject is the carriageway plus the wording with the
 * figures masked: changing one's mind a few seconds later replaces the earlier verdict instead of counting twice.
 */
export function recommendationSubject(card: DecisionCardId, recommendation: string, direction?: string): string {
  if (card !== "sandbox.recommendations") return `${card}\n${recommendation}`;
  return `${card}\n${direction ?? ""}\n${recommendation.replace(/\d[\d,.]*/g, "#")}`;
}
