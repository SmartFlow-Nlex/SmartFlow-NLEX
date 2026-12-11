import type { NextFunction, Request, Response } from "express";
import { authenticateToken, authorizeRoles, type AuthenticatedRequest } from "./auth.middleware.js";
import { decisionRolesFor, SANDBOX_COMMAND_ROLES } from "../lib/decision-cards.js";
import { ROLES } from "../lib/user-roles.js";

/*
 * Who may record an operator decision (panel revision Z4, Dec 2026).
 *
 * POST /api/audit-log/activity is open to anonymous callers, because a sign-in page reports itself before there is a
 * token. A decision is different: an entry that says "accepted" means nothing unless the server knows who accepted
 * and that their role may open the page the card is on. So for the two decision types only, this runs the same
 * checks as every protected route -- a token Supabase accepts, the authenticator step, a role the server assigned --
 * and then the page's own role list (lib/decision-cards.ts). Every other activity type passes straight through,
 * exactly as before.
 *
 * An unknown card id is let through to the validator, which refuses it (400) after the sign-in check.
 */
export function requireDecider(req: Request, res: Response, next: NextFunction): void {
  const type = (req.body as { type?: unknown } | undefined)?.type;
  if (type !== "recommendation.decided" && type !== "sandbox.command_applied") return next();
  const roles =
    type === "sandbox.command_applied"
      ? SANDBOX_COMMAND_ROLES
      : decisionRolesFor((req.body as { card?: unknown }).card) ?? ROLES;
  void authenticateToken(req as AuthenticatedRequest, res, (err?: unknown) => {
    if (err) return next(err);
    authorizeRoles([...roles])(req as AuthenticatedRequest, res, next);
  });
}
