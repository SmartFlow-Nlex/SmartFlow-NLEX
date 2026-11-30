import type { NextFunction, Request, Response } from "express";
import { authenticateToken, authorizeRoles, type AuthenticatedRequest } from "./auth.middleware.js";
import { isWarmerRequest } from "./route-cache.js";
import type { Role } from "../lib/user-roles.js";

/*
 * Role checks that run AHEAD of the route cache (30 Nov 2026, role-based access).
 *
 * Emissions is for the TCC operator and the Data analyst. Its four page records (analytics, forecast, prescriptive,
 * fleet mix) take 5-15 s to build, so they must stay in the route cache; but the cache sits before the routers
 * (app.ts) and answers a hit without reaching them, so a check inside emissions.routes.ts alone would only ever see
 * the first caller. This gate checks the token and role first, then marks the answer shareable
 * (res.locals.sharedAnswer): it is the same for every role allowed here, so the cache may keep it and serve it --
 * only ever to a caller who has passed this same gate.
 *
 * The server's own warmer (no account) is let through by its boot key (route-cache.ts isWarmerRequest).
 * emissions.routes.ts keeps its own check on the same routes, so a spelling of a path this gate does not recognise
 * still meets a guard (and is then never stored: authRequired without sharedAnswer).
 */
const OPS: readonly Role[] = ["data-analyst", "tcc-operator"];
const GATES: { path: string; roles: readonly Role[] }[] = [
  { path: "/emissions/analytics", roles: OPS },
  { path: "/emissions/forecast", roles: OPS },
  { path: "/emissions/prescriptive", roles: OPS },
  { path: "/emissions/fleet-mix", roles: OPS },
];

/** The path as Express routes it: case-insensitive, trailing slash and repeated slashes ignored, %-escapes decoded. */
function normalise(path: string): string {
  let p = path;
  try { p = decodeURIComponent(p); } catch { /* malformed escape: keep as sent */ }
  return p.toLowerCase().replace(/\/{2,}/g, "/").replace(/\/+$/, "") || "/";
}

/** The roles a gated path admits; undefined for a path this gate does not cover. `path` is relative to /api. */
export function gateFor(path: string): readonly Role[] | undefined {
  const p = normalise(path);
  return GATES.find((g) => p === g.path)?.roles;
}

/** Mounted on /api before routeCache. Only GETs read these records; any other method falls to the router. */
export function roleGate(req: Request, res: Response, next: NextFunction): void {
  if (req.method !== "GET") return next();
  const roles = gateFor(req.path);
  if (!roles) return next();
  if (isWarmerRequest(req)) {
    res.locals.sharedAnswer = true;
    res.locals.roleGatePassed = true;
    return next();
  }
  void authenticateToken(req as AuthenticatedRequest, res, (err?: unknown) => {
    if (err) return next(err);
    authorizeRoles([...roles])(req as AuthenticatedRequest, res, (err2?: unknown) => {
      if (err2) return next(err2);
      res.locals.sharedAnswer = true;
      res.locals.roleGatePassed = true;
      next();
    });
  });
}

/** For the router: the same roles, skipped when the gate already checked this request (no second token check). */
export function requireRolesUnlessGated(roles: readonly Role[]) {
  const check = authorizeRoles([...roles]);
  return (req: Request, res: Response, next: NextFunction): void => {
    if (res.locals.roleGatePassed === true) return next();
    void authenticateToken(req as AuthenticatedRequest, res, (err?: unknown) => {
      if (err) return next(err);
      check(req as AuthenticatedRequest, res, next);
    });
  };
}
