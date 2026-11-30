import { Router } from "express";
import { asyncHandler } from "../middleware/error.middleware.js";
import { getEmissionsIndex, getPeakPenalty, getClimateResilience, getEmissionsAnalytics, getEmissionsForecast, getEmissionsPrescriptive, getFleetMix, getFleetProfileHandler } from "../controllers/emissions.controller.js";
import { authenticateToken, authorizeRoles } from "../middleware/auth.middleware.js";
import { requireRolesUnlessGated } from "../middleware/role-gate.js";
import type { Role } from "../lib/user-roles.js";

const router = Router();

/* Role-based access (30 Nov 2026): Emissions is for the TCC operator and the Data analyst; the Incident operator
   does not see the tab, and its records are refused here too, not only hidden in the sidebar. */
const EMISSIONS_ROLES: Role[] = ["data-analyst", "tcc-operator"];

/* Public: the sandbox (every role) sizes each vehicle class's CO2 from the fleet profile. Registered above the guard
   deliberately: an unregistered path falls through to router.use(authenticateToken) below. */
router.get("/fleet-profile", asyncHandler(getFleetProfileHandler));

/* The Emissions page's records. middleware/role-gate.ts checks these before the route cache (they stay cached); the
   same check here catches a path spelling the gate did not recognise. */
const gated = requireRolesUnlessGated(EMISSIONS_ROLES);
router.get("/analytics", gated, asyncHandler(getEmissionsAnalytics));
router.get("/forecast", gated, asyncHandler(getEmissionsForecast));
router.get("/prescriptive", gated, asyncHandler(getEmissionsPrescriptive));
router.get("/fleet-mix", gated, asyncHandler(getFleetMix));

// Every remaining emissions endpoint: signed in, Emissions roles.
router.use(authenticateToken);
router.use(authorizeRoles(EMISSIONS_ROLES));

router.get("/index", asyncHandler(getEmissionsIndex));
router.get("/peak-penalty", asyncHandler(getPeakPenalty));
router.get("/resilience", asyncHandler(getClimateResilience));

export default router;
