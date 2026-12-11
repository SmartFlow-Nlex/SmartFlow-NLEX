import { createHash } from "crypto";
import type { Request, Response } from "express";
import { getAuditLogsFromDb } from "../services/audit-log.service.js";
import { getAuditInsights } from "../services/audit-insights.service.js";
import { getDecisionLog } from "../services/decision-log.service.js";
import { getAvailability } from "../services/availability.service.js";
import { actorOf, audit, requestIdOf, writeAudit, type Actor, type AuditEvent } from "../services/audit.js";
import type { AuthenticatedRequest } from "../middleware/auth.middleware.js";
import { DECISION_CARDS, recommendationSubject } from "../lib/decision-cards.js";
import { db } from "../config/db.js";
import {
  ActivitySchema, AuditQuerySchema, AuditSummarySchema, AvailabilityQuerySchema, DecisionsQuerySchema,
} from "../validators/audit-log.validator.js";

/* A decision is written while the operator waits (Z4, Dec 2026), unlike the fire-and-forget page reports: the card
   says "Recorded" only once the entry exists. The user and role are the ones middleware/decision-gate.ts verified. */
async function recordDecision(req: Request, res: Response, e: AuditEvent) {
  const r = req as AuthenticatedRequest;
  const actor: Actor = { user: r.user?.email ?? r.user?.id ?? "unknown", role: r.userRole ?? null, verified: true };
  try {
    const row = await writeAudit(actor, e, requestIdOf(req));
    if (!row) return res.status(503).json({ success: false, message: "Decision not recorded: the audit log is not reachable." });
    return res.status(201).json({ success: true, data: { id: Number(row.id), at: row.timestamp, role: actor.role } });
  } catch (err: any) {
    console.error(`[audit] could not record ${e.action}:`, err?.message ?? err);
    return res.status(503).json({ success: false, message: "Decision not recorded: the audit log could not be written. Try again." });
  }
}

// POST /api/audit-log/activity — what a page reports about itself: viewed, signed in, signed out, exported, and
// (Dec 2026) an operator's decision on a recommendation or an applied Sandbox Command.
export const recordActivity = async (req: Request, res: Response) => {
  const parsed = ActivitySchema.safeParse(req.body);
  if (!parsed.success) {
    // Say which rule a decision broke (a missing note, an over-long field), never echo what was sent.
    const decision = (req.body as { type?: unknown } | undefined)?.type === "recommendation.decided";
    const why = decision ? parsed.error.issues.find((i) => i.path[0] === "note")?.message : undefined;
    return res.status(400).json({ success: false, error: why ?? "Not an activity this endpoint records." });
  }
  const a = parsed.data;
  switch (a.type) {
    case "recommendation.decided": {
      const card = DECISION_CARDS[a.card];
      // One recommendation = this card's wording at this moment (the Sandbox's with its live figures masked, see
      // recommendationSubject); K12 counts an operator's latest verdict on each.
      const recKey = createHash("sha1").update(recommendationSubject(a.card, a.recommendation, a.context?.direction)).digest("hex").slice(0, 16);
      return recordDecision(req, res, {
        action: "recommendation.decided",
        module: "decision",
        entityType: "recommendation",
        entityId: a.card,
        target: `recommendation:${a.card}`,
        toStatus: a.decision,
        outcome: a.decision,
        details: {
          card_id: a.card,
          card_title: card.title,
          page: card.page,
          tab: card.tab,
          decision: a.decision,
          note: a.note || null,
          recommendation: a.recommendation,
          values: a.values ?? {},
          context: a.context ?? {},
          rec_key: recKey,
        },
      });
    }
    case "sandbox.command_applied":
      return recordDecision(req, res, {
        action: "sandbox.command_applied",
        module: "decision",
        entityType: "sandbox_command",
        target: "sandbox:command",
        outcome: "applied",
        details: {
          card_title: "Sandbox Command",
          page: "/dashboard/scenario-sandbox",
          command: a.command || null,
          reply: a.reply || null,
          actions: a.actions,
          action_types: a.actionTypes ?? [],
          direction: a.direction ?? null,
          view: a.view ?? null,
          window: a.window ?? null,
        },
      });
    case "page.viewed":
      audit(req, { action: "page.viewed", module: "navigation", entityType: "page", entityId: a.path, target: a.path, outcome: "success" });
      break;
    case "session.login":
      audit(req, { action: "session.login", module: "session", entityType: "session", outcome: "success" });
      break;
    case "session.authenticator_added":
      // An authenticator app was bound to the account at sign-in. Worth its own entry: on an
      // account that had none, it is the one thing a stolen password would let someone do.
      audit(req, { action: "session.authenticator_added", module: "session", entityType: "session", outcome: "success" });
      break;
    case "session.logout": {
      // Awaited: the page signs out once this answers, and the token has to still be valid to name the user.
      // How long the session lasted: since this user's last sign-in.
      const actor = await actorOf(req);
      const last = db
        ? (await db.query(`SELECT max("timestamp") AS at FROM audit_logs WHERE action = 'session.login' AND user_id = $1`, [actor.user]).catch(() => ({ rows: [] }))).rows[0]?.at
        : null;
      await writeAudit(actor, {
        action: "session.logout", module: "session", entityType: "session", outcome: "success",
        durationMs: last ? Date.now() - new Date(last).getTime() : null,
      }, requestIdOf(req)).catch(() => null);
      break;
    }
    case "session.password_reset":
      audit(req, { action: "session.password_reset", module: "session", entityType: "session", outcome: "success" });
      break;
    case "session.password_changed":
      audit(req, { action: "session.password_changed", module: "session", entityType: "session", outcome: "success" });
      break;
    case "session.idle_timeout":
      audit(req, { action: "session.idle_timeout", module: "session", entityType: "session", outcome: "success", details: { minutes: a.minutes } });
      break;
    case "settings.updated":
      audit(req, { action: "settings.updated", module: "session", entityType: "account", outcome: "success", details: { fields: a.fields } });
      break;
    case "session.signed_out_everywhere":
      audit(req, { action: "session.signed_out_everywhere", module: "session", entityType: "session", outcome: "success" });
      break;
    case "audit.exported":
      audit(req, { action: "audit.exported", module: "audit_log", entityType: "audit_log", outcome: "success", details: { rows: a.rows, format: a.format } });
      break;
  }
  res.status(202).json({ success: true });
};

// GET /api/audit-log/list?module=&action=&user_id=&include_views=1&limit=
export const listAuditLogs = async (req: Request, res: Response) => {
  const parsed = AuditQuerySchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ success: false, error: "Invalid filters" });
  const rows = await getAuditLogsFromDb(parsed.data);
  if (!rows) return res.status(503).json({ success: false, message: "Audit log unavailable: database not reachable." });
  res.json({ success: true, source: "database", data: rows });
};

// GET /api/audit-log/summary?days=30 — usage, where the maintenance flow waits, uploads, retraining.
export const getAuditSummary = async (req: Request, res: Response) => {
  const parsed = AuditSummarySchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ success: false, error: "Invalid range" });
  try {
    const data = await getAuditInsights(parsed.data.days);
    if (!data) return res.status(503).json({ success: false, message: "Audit log unavailable: database not reachable." });
    res.json({ success: true, source: "database", data });
  } catch (e: any) {
    console.error("[audit] summary failed:", e);
    res.status(500).json({ success: false, message: "Audit summary failed. The server log has the detail." });
  }
};

// GET /api/audit-log/decisions?days=30&limit=200 — operator decisions and the K12 acceptance rate (Z4, Dec 2026).
export const getDecisions = async (req: Request, res: Response) => {
  const parsed = DecisionsQuerySchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ success: false, error: "Invalid range" });
  try {
    const data = await getDecisionLog(parsed.data.days, parsed.data.limit);
    if (!data) return res.status(503).json({ success: false, message: "Audit log unavailable: database not reachable." });
    res.json({ success: true, source: "database", data });
  } catch (e: any) {
    console.error("[audit] decisions failed:", e);
    res.status(500).json({ success: false, message: "Decision summary failed. The server log has the detail." });
  }
};

// GET /api/audit-log/availability?days=7|30&env=production|development — SmartFlow's own uptime (M1, Dec 2026).
export const getAvailabilityReport = async (req: Request, res: Response) => {
  const parsed = AvailabilityQuerySchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ success: false, error: "Use days=7 or days=30, and env=production or env=development." });
  try {
    const data = await getAvailability(parsed.data.days, parsed.data.env);
    res.json({ success: true, source: data.storage.state === "ready" ? "database" : "memory", data });
  } catch (e: any) {
    console.error("[audit] availability failed:", e);
    res.status(500).json({ success: false, message: "Availability report failed. The server log has the detail." });
  }
};

// GET /api/audit-log/export — every entry matching the filters, as a JSON file.
export const exportAuditLogs = async (req: Request, res: Response) => {
  const parsed = AuditQuerySchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ success: false, error: "Invalid filters" });
  const rows = await getAuditLogsFromDb({ ...parsed.data, limit: parsed.data.limit ?? 2000 });
  if (!rows) return res.status(503).json({ success: false, message: "Audit log unavailable: database not reachable." });
  audit(req, { action: "audit.exported", module: "audit_log", entityType: "audit_log", outcome: "success", details: { rows: rows.length, format: "json" } });
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Content-Disposition", 'attachment; filename="audit_export.json"');
  res.send(JSON.stringify(rows, null, 2));
};
