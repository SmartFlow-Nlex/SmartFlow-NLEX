import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { asyncHandler } from "../middleware/error.middleware.js";
import {
  exportAuditLogs, getAuditSummary, getAvailabilityReport, getDecisions, listAuditLogs, recordActivity,
} from "../controllers/audit-log.controller.js";
import { authenticateToken, authorizeRoles } from "../middleware/auth.middleware.js";
import { isLocalRequest } from "../middleware/client-ip.js";
import { requireDecider } from "../middleware/decision-gate.js";

const router = Router();

// What a page reports about itself (viewed, signed in, signed out, exported): any user, signed in or not.
// Only those four kinds are accepted; the user is the one the token names, if any.
// Open to anonymous callers (a sign-in page reports itself before there is a token), so it has its own tight limit:
// 30 a minute per address, against the API's 200 per 15 minutes (security audit #10, 9 Nov 2026). Anonymous
// entries are recorded as "anonymous", never under a name the caller claims (services/audit.ts).
const activityLimiter = rateLimit({
  windowMs: 60_000,
  limit: 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  // The real socket, not req.ip: a forged X-Forwarded-For can't claim to be this machine (21 Nov 2026, audit P8-01).
  skip: (req) => isLocalRequest(req),
  message: { success: false, message: "Too many activity reports; slow down." },
});
// A decision on a recommendation, or an applied Sandbox Command (Dec 2026), needs a verified user whose role may open
// the card's page (middleware/decision-gate.ts); every other activity type passes that gate untouched.
router.post("/activity", activityLimiter, requireDecider, asyncHandler(recordActivity));

// Apply auth middleware to the remaining audit-log endpoints
router.use(authenticateToken);
router.use(authorizeRoles(["data-analyst"]));

// Reads name people and what they did, and the page is the data analyst's only, so the API says the same (31 Oct 2026).
router.get("/list", asyncHandler(listAuditLogs));
router.get("/summary", asyncHandler(getAuditSummary));
// Operator decisions and the K12 acceptance rate, and SmartFlow's own availability (panel revisions Z4 and M1,
// Dec 2026). Same readers as the rest of the Audit Log: the data analyst.
router.get("/decisions", asyncHandler(getDecisions));
router.get("/availability", asyncHandler(getAvailabilityReport));
// POST /event was removed (17 Nov 2026 audit): nothing called it, and it let any data analyst write any action,
// status, outcome and duration, which feed the insights. Pages report what they may through /activity above.
router.get("/export", asyncHandler(exportAuditLogs));

export default router;
