import type { Request, Response } from "express";
import { cached } from "../utils/ttl-cache.js";
import { getExposureRatesFromDb, getTrafficStateFromDb } from "../services/incident-exposure.service.js";

/* Both reads aggregate the whole toll or Waze history (about 10 s and 5 s measured on the shared database), and
   what they read changes only when an upload is published, so each keeps its answer for six hours. A publish
   clears the route cache in front of this; the six hours here bound how long an unpublished change could hide. */
const SIX_HOURS_MS = 6 * 60 * 60_000;

// GET /api/incident/exposure-rates — crashes per 100 million vehicle-km by 5-km stretch, section and direction,
// with exact 95% intervals and each stretch's crash-type, severity, location and time-of-day mix and ramps per km.
// No query params: the window is fixed to the span both the accident and the toll records cover, and the client
// filters direction and level from the one payload.
export const getIncidentExposureRates = async (_req: Request, res: Response) => {
  const data = await cached("incident:exposure-rates", SIX_HOURS_MS, getExposureRatesFromDb);
  if (!data) {
    return res.status(503).json({ success: false, message: "Crash exposure rates unavailable: database not reachable" });
  }
  res.json({ success: true, source: "database", data });
};

// GET /api/incident/by-traffic-state — crashes per 1,000 exit-hours by the traffic state at the crash's nearest
// exit in the hour before it (congestion-model speed bands), all hours and day/night, with type and severity mix
// and chi-square tests. No query params: the window is the Waze history's.
export const getIncidentByTrafficState = async (_req: Request, res: Response) => {
  const data = await cached("incident:by-traffic-state", SIX_HOURS_MS, getTrafficStateFromDb);
  if (!data) {
    return res.status(503).json({ success: false, message: "Accidents by traffic condition unavailable: database not reachable" });
  }
  res.json({ success: true, source: "database", data });
};
