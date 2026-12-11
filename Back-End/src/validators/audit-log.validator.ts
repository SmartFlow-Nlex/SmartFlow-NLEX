import { z } from "zod";
import { DECISION_CARD_IDS, DECISIONS } from "../lib/decision-cards.js";

/* Text an operator or a card supplies (Z4 decision capture, Dec 2026): trimmed, capped, and stripped of control
   characters so an entry cannot carry terminal escapes or invisible text into the log or its JSON export. A note may
   keep its line breaks; one-line fields may not. */
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F]/g;
const line = (max: number) => z.string().max(max * 2).transform((s) => s.replace(/[\r\n\t]+/g, " ").replace(CONTROL, "").trim().slice(0, max));
const text = (max: number) => z.string().max(max * 2).transform((s) => s.replace(/\r\n?/g, "\n").replace(CONTROL, "").trim().slice(0, max));

/** Longest note an operator may attach to a decision. */
export const DECISION_NOTE_MAX = 500;

/** The figures a card showed when the decision was made: at most 16, short snake_case keys, plain values. */
const SnapshotValues = z
  .record(z.string().regex(/^[a-z][a-z0-9_]{0,39}$/), z.union([line(160), z.number().finite(), z.boolean(), z.null()]))
  .refine((v) => Object.keys(v).length <= 16, { message: "at most 16 values" });

/** Where and when the recommendation applies, as far as the card knows it. Only these keys. */
const DecisionContext = z
  .object({
    exit: line(80),
    segment: line(80),
    direction: z.enum(["NB", "SB", "Both"]),
    window: line(120),
    range: line(80),
    model: line(80),
    runAt: line(40),
  })
  .partial()
  .strict();

const RecommendationDecided = z
  .object({
    type: z.literal("recommendation.decided"),
    card: z.enum(DECISION_CARD_IDS),
    decision: z.enum(DECISIONS),
    note: text(DECISION_NOTE_MAX).optional(),
    /** The recommendation as the card worded it at that moment. */
    recommendation: line(600).pipe(z.string().min(1)),
    values: SnapshotValues.optional(),
    context: DecisionContext.optional(),
  })
  .strict()
  // Accept may stand alone; Modify and Reject must say why, or the record cannot be read later.
  .superRefine((v, ctx) => {
    if (v.decision !== "accepted" && !v.note) ctx.addIssue({ code: "custom", path: ["note"], message: "A note is required to modify or reject." });
  });

/** Applying a Sandbox Command: what was proposed and applied, never a free-form claim about anything else. */
const SandboxCommandApplied = z
  .object({
    type: z.literal("sandbox.command_applied"),
    /** What the operator typed, capped. */
    command: line(300).optional(),
    /** The parser's one-line reply, capped. */
    reply: line(300).optional(),
    /** Each applied action as the Proposed changes list worded it. */
    actions: z.array(line(200).pipe(z.string().min(1))).min(1).max(20),
    actionTypes: z.array(z.string().regex(/^[a-z_]{2,32}$/)).max(20).optional(),
    direction: z.enum(["NB", "SB"]).optional(),
    view: z.enum(["NB", "SB", "Both"]).optional(),
    window: line(120).optional(),
  })
  .strict();

/** The activity types that record an operator decision: they need a signed-in user with an allowed role. */
export const DECISION_ACTIVITY_TYPES = ["recommendation.decided", "sandbox.command_applied"] as const;

/**
 * What any page may report about itself, signed in or not. A short allow-list,
 * so a page can say "this was viewed" or "I exported" but can never write an
 * entry that claims a data change ("upload.loaded"): those are recorded by the
 * backend itself, where the change happens.
 *
 * The two decision types (Dec 2026) are the exception to "signed in or not": middleware/decision-gate.ts requires a
 * verified user whose role may open the card's page before they reach the controller.
 */
export const ActivitySchema = z.discriminatedUnion("type", [
  RecommendationDecided,
  SandboxCommandApplied,
  z.object({ type: z.literal("page.viewed"), path: z.string().regex(/^\/[A-Za-z0-9/_-]{0,120}$/) }),
  z.object({ type: z.literal("session.login") }),
  z.object({ type: z.literal("session.authenticator_added") }),
  z.object({ type: z.literal("session.logout") }),
  // Account events from the sign-in page and Settings (19 Oct 2026). The entry names the verified user;
  // the body carries no claim about who it was.
  z.object({ type: z.literal("session.password_reset") }),
  z.object({ type: z.literal("session.password_changed") }),
  z.object({ type: z.literal("session.idle_timeout"), minutes: z.number().int().min(1).max(240) }),
  z.object({ type: z.literal("settings.updated"), fields: z.array(z.enum(["display_name", "idle_minutes"])).min(1).max(5) }),
  z.object({ type: z.literal("session.signed_out_everywhere") }),
  z.object({ type: z.literal("audit.exported"), rows: z.number().int().min(0).max(1_000_000), format: z.enum(["json", "csv"]) }),
]);

export const AuditQuerySchema = z.object({
  user_id: z.string().optional(),
  action: z.string().optional(),
  module: z.string().optional(),
  /** Page views are left out of the list unless asked for: they would bury every other entry. */
  include_views: z.enum(["0", "1"]).optional(),
  /** The hourly congestion refresh (model.live_refresh, 24 a day) likewise, unless asked for. */
  include_hourly: z.enum(["0", "1"]).optional(),
  limit: z.coerce.number().int().min(1).max(2000).optional(),
  start_date: z.string().datetime().optional(),
  end_date: z.string().datetime().optional(),
});

export const AuditSummarySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30),
});

/** GET /api/audit-log/decisions: the window of the K12 summary, and how many of the latest entries to list. */
export const DecisionsQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});

/** GET /api/audit-log/availability: the last 7 or 30 days, for the production server or a development laptop. */
export const AvailabilityQuerySchema = z.object({
  days: z.enum(["7", "30"]).default("7").transform(Number),
  env: z.enum(["production", "development"]).optional(),
});
