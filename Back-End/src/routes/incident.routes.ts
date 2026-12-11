import { Router } from "express";
import { getIncidentList, getIncidentMetrics, getWeatherCorrelation, getIncidentAnalytics, getIncidentPredictive, getIncidentHourly, getIncidentSpatial, getIncidentSeverity, getIncidentWeatherSpeed, getEventBreakdown, getIncidentBreakdownResponse, getClearanceProtocol } from "../controllers/incident.controller.js";
import { getIncidentExposureRates, getIncidentByTrafficState } from "../controllers/incident-exposure.controller.js";
import { asyncHandler } from "../middleware/error.middleware.js";

const router = Router();

// Every handler here is async and validates its query with zod. Without
// asyncHandler a rejected promise — a ZodError from one bad query param, say
// ?months=99 — escapes the router and takes the whole process down instead of
// returning 400. The traffic routes already wrap for this reason.
router.get("/analytics", asyncHandler(getIncidentAnalytics));
router.get("/predictive", asyncHandler(getIncidentPredictive));
router.get("/spatial", asyncHandler(getIncidentSpatial));
router.get("/severity", asyncHandler(getIncidentSeverity));
router.get("/breakdown-response", asyncHandler(getIncidentBreakdownResponse));
router.get("/clearance-protocol", asyncHandler(getClearanceProtocol));
router.get("/weather-speed", asyncHandler(getIncidentWeatherSpeed));
router.get("/event-breakdown", asyncHandler(getEventBreakdown));
router.get("/hourly", asyncHandler(getIncidentHourly));
router.get("/list", asyncHandler(getIncidentList));
router.get("/metrics", asyncHandler(getIncidentMetrics));
router.get("/weather-correlation", asyncHandler(getWeatherCorrelation));
// Panel revisions (Dec 2026): crash rates per vehicle-km by stretch and direction (C2), and by the traffic state
// in the hour before each crash (C3). incident-exposure.service.ts holds the SQL the study folder also runs.
router.get("/exposure-rates", asyncHandler(getIncidentExposureRates));
router.get("/by-traffic-state", asyncHandler(getIncidentByTrafficState));

export default router;
