/**
 * GET /api/audit-log/availability: SmartFlow's own availability over the last 7 or 30 days (panel revision M1,
 * Dec 2026), from public.system_availability (written by services/availability-monitor.ts) plus whatever this process
 * holds that is not stored yet.
 *
 * "Downtime" here is the software's: minutes the API was not running, or was running but its database did not answer
 * the health check within 2 s. Road downtime (lane blockage, clearance) is reported on the Incidents tab, not here.
 *
 * Without the table (the migration has not been run) the report still answers, from this process's memory since it
 * started, and says so in `storage`; it never fails because the table is absent.
 */
import { db } from "../config/db.js";
import { checkDb } from "./health.service.js";
import { getFeedFreshness } from "./map-live.service.js";
import { getHourlyRefresh } from "./audit-insights.service.js";
import { listRetrainRunsInDb } from "./upload.service.js";
import { nextRetrain } from "./retrain-schedule.js";
import { merge, quantile, ALPHA, type Sketch } from "../lib/latency-sketch.js";
import {
  AVAILABILITY_MIGRATION, AVAILABILITY_TABLE, ENVIRONMENT, liveAvailability, type Environment, type StorageState,
} from "./availability-monitor.js";

export const AVAILABILITY_DEFINITIONS = {
  availability:
    "Availability % = minutes the API was running AND its database answered the health check ÷ all recorded minutes " +
    "(minutes the monitor checked + minutes the API was recorded as not running), × 100. The check is the one /api/health " +
    "runs: SELECT 1, given up after 2 s, once a minute.",
  dbAvailability: "Database availability % = minutes the database check passed ÷ minutes it was run (only while the API was running), × 100.",
  outages:
    "Outages = database outages (the check failed, from the first failed check to the first passing one) + backend-down " +
    "stretches (no production server was running: a crash, a deploy, or an idle host asleep). One that is still going on counts.",
  mtbf: "MTBF (mean time between failures) = total up time ÷ number of outages, where up time is the minutes the database check passed. Blank with no outage.",
  mttr: "MTTR (mean time to recovery) = mean outage duration = minutes of finished outages ÷ number of finished outages. An ongoing outage is not in it.",
  errorRate: "API error rate = responses with a 5xx status ÷ all API requests, × 100. /api/health and the server's own cache warmer are not counted.",
  latency:
    `Response time p50 / p95 / p99 = the time within which 50%, 95% and 99% of API requests were answered, from the server's ` +
    `own clock (request in to response sent). Each hour keeps its times in logarithmic buckets that add up across hours, ` +
    `so every percentile is within ${ALPHA * 100}% of the exact value.`,
  coverage: "Coverage = recorded minutes ÷ minutes in the window. Before the monitor first ran (or while the table did not exist) nothing was recorded, and those minutes are left out rather than counted as up.",
  databaseHealth: "Database health = the same check run now: up with its round trip in ms, or down.",
  wazeFreshness: "Live Waze feed age = minutes since the newest jam report in silver.fact_waze_jams; over 30 minutes is stale (the threshold the Live Map uses).",
  hourlyRefresh: "Forecast refresh = distinct clock hours in the last 24 with a published hourly congestion refresh (audit log, model.live_refresh).",
  weeklyRetrain: "Weekly retrain = the latest batch in gold.ml_batch_runs (started, finished, status) and the next scheduled run.",
} as const;

const MIN = 60_000;
const round = (x: number, d = 1) => Math.round(x * 10 ** d) / 10 ** d;
const pct = (num: number, den: number) => (den > 0 ? round((num / den) * 100, 3) : null);

type Outage = { kind: "db_outage" | "backend_down"; start: string; end: string; minutes: number; ongoing: boolean; host: string | null };
type Totals = { observed: number; up: number; requests: number; e5xx: number; e4xx: number; aborted: number; sketch: Sketch };

async function tableExists(): Promise<boolean> {
  const { rows } = await db!.query(`SELECT to_regclass($1) IS NOT NULL AS ok`, [AVAILABILITY_TABLE]);
  return Boolean(rows[0]?.ok);
}

export async function getAvailability(days: number, envParam?: Environment) {
  const environment: Environment = envParam ?? ENVIRONMENT;
  const now = Date.now();
  const windowStart = now - days * 1440 * MIN;
  const live = liveAvailability();
  const mine = environment === live.environment;

  const totals: Totals = { observed: 0, up: 0, requests: 0, e5xx: 0, e4xx: 0, aborted: 0, sketch: {} };
  const outages: Outage[] = [];
  let state: StorageState = db ? "unknown" : "not_configured";
  let firstAt: number | null = null;
  let environments: { environment: string; hours: number; lastAt: string | null }[] = [];

  /* Stored rows. This process's own hours from the oldest one it still holds onward are skipped and taken from its
     memory below, which is newer than its last 15-minute checkpoint. The monitor writes hours oldest first, so every
     own row at or after that hour is one memory holds: nothing is counted twice, even if a write lands meanwhile. */
  const ownFrom = mine && live.hours.length > 0 ? Math.min(...live.hours.map((h) => h.start)) : Date.UTC(3000, 0, 1);
  const ownBoot = mine ? live.bootId : "";
  if (db) {
    try {
      if (await tableExists()) {
        state = "ready";
        const skip = (t = "") => `NOT (${t}boot_id = $3 AND ${t}period_start >= to_timestamp($4 / 1000.0))`;
        const [sums, hist, outRows, envRows] = await Promise.all([
          db.query(
            `SELECT COALESCE(sum(minutes_observed), 0)::int AS observed, COALESCE(sum(minutes_db_up), 0)::int AS up,
                    COALESCE(sum(requests), 0)::bigint AS requests, COALESCE(sum(errors_5xx), 0)::bigint AS e5xx,
                    COALESCE(sum(errors_4xx), 0)::bigint AS e4xx, COALESCE(sum(aborted), 0)::bigint AS aborted,
                    min(period_start) AS first_at
               FROM ${AVAILABILITY_TABLE}
              WHERE kind = 'hour' AND environment = $1 AND period_start >= to_timestamp($2 / 1000.0) AND ${skip()}`,
            [environment, windowStart, ownBoot, ownFrom],
          ),
          // The hours' latency buckets, added up in SQL so only one merged histogram comes back.
          db.query(
            `SELECT h.key, sum(h.value::bigint)::bigint AS n
               FROM ${AVAILABILITY_TABLE} s, jsonb_each_text(COALESCE(s.latency_hist, '{}'::jsonb)) h
              WHERE s.kind = 'hour' AND s.environment = $1 AND s.period_start >= to_timestamp($2 / 1000.0) AND ${skip("s.")}
              GROUP BY h.key`,
            [environment, windowStart, ownBoot, ownFrom],
          ),
          db.query(
            `SELECT kind, period_start, period_end, host
               FROM ${AVAILABILITY_TABLE}
              WHERE kind IN ('db_outage', 'backend_down') AND environment = $1 AND period_end >= to_timestamp($2 / 1000.0)
              ORDER BY period_start DESC LIMIT 500`,
            [environment, windowStart],
          ),
          db.query(
            `SELECT environment, count(*) FILTER (WHERE kind = 'hour')::int AS hours, max(period_end) AS last_at
               FROM ${AVAILABILITY_TABLE} WHERE period_end >= now() - interval '30 days' GROUP BY 1 ORDER BY 1`,
          ),
        ]);
        const s = sums.rows[0] ?? {};
        totals.observed += Number(s.observed ?? 0);
        totals.up += Number(s.up ?? 0);
        totals.requests += Number(s.requests ?? 0);
        totals.e5xx += Number(s.e5xx ?? 0);
        totals.e4xx += Number(s.e4xx ?? 0);
        totals.aborted += Number(s.aborted ?? 0);
        if (s.first_at) firstAt = new Date(s.first_at).getTime();
        merge(totals.sketch, Object.fromEntries(hist.rows.map((r) => [r.key, Number(r.n)])));
        for (const r of outRows.rows) {
          const start = new Date(r.period_start).getTime();
          const end = new Date(r.period_end).getTime();
          outages.push({ kind: r.kind, start: new Date(start).toISOString(), end: new Date(end).toISOString(), minutes: round((end - start) / MIN, 2), ongoing: false, host: r.host ?? null });
          firstAt = firstAt === null ? Math.max(start, windowStart) : Math.min(firstAt, Math.max(start, windowStart));
        }
        environments = envRows.rows.map((r) => ({ environment: r.environment, hours: r.hours, lastAt: r.last_at ? new Date(r.last_at).toISOString() : null }));
      } else {
        state = "table_missing";
      }
    } catch (e) {
      console.error("[availability] could not read the stored record:", (e as Error)?.message ?? e);
      state = "db_unreachable";
    }
  }

  // This process's own hours and outages not stored yet: the only figures there are when the table is missing.
  if (mine) {
    for (const h of live.hours) {
      if (h.start + 3_600_000 <= windowStart) continue;
      totals.observed += h.observed;
      totals.up += h.up;
      totals.requests += h.requests;
      totals.e5xx += h.e5xx;
      totals.e4xx += h.e4xx;
      totals.aborted += h.aborted;
      merge(totals.sketch, h.sketch);
      if (h.observed > 0 || h.requests > 0) firstAt = firstAt === null ? Math.max(h.start, live.startedAt) : Math.min(firstAt, Math.max(h.start, live.startedAt));
    }
    // A pending outage written while this report was being read is already in the stored list.
    const stored = new Set(outages.map((o) => `${o.kind}|${Date.parse(o.start)}`));
    for (const o of live.pendingOutages) {
      if (o.end < windowStart || stored.has(`${o.kind}|${o.start}`)) continue;
      outages.push({ kind: o.kind, start: new Date(o.start).toISOString(), end: new Date(o.end).toISOString(), minutes: round((o.end - o.start) / MIN, 2), ongoing: false, host: live.host });
    }
    if (live.openOutageSince !== null) {
      outages.push({ kind: "db_outage", start: new Date(live.openOutageSince).toISOString(), end: new Date(now).toISOString(), minutes: round((now - live.openOutageSince) / MIN, 2), ongoing: true, host: live.host });
    }
  }
  outages.sort((a, b) => b.start.localeCompare(a.start));

  // Backend-down minutes inside the window: each stretch clipped to it.
  const backendDownMinutes = round(
    outages.filter((o) => o.kind === "backend_down").reduce((t, o) => t + Math.max(0, Date.parse(o.end) - Math.max(Date.parse(o.start), windowStart)) / MIN, 0),
    1,
  );
  const recordedMinutes = totals.observed + backendDownMinutes;
  const finished = outages.filter((o) => !o.ongoing);
  const failures = outages.length;
  const finishedMinutes = finished.reduce((t, o) => t + o.minutes, 0);

  // Pipeline freshness and the database right now: each read on its own, so one failing leaves the others.
  const [dbNow, waze, hourly, retrain] = await Promise.all([
    checkDb(),
    db ? getFeedFreshness().catch(() => null) : Promise.resolve(null),
    db ? getHourlyRefresh().catch(() => null) : Promise.resolve(null),
    db ? listRetrainRunsInDb(1).catch(() => null) : Promise.resolve(null),
  ]);
  const lastRun = retrain?.[0] ?? null;

  return {
    days,
    environment,
    generatedAt: new Date(now).toISOString(),
    storage: {
      state,
      table: AVAILABILITY_TABLE,
      migration: AVAILABILITY_MIGRATION,
      message:
        state === "ready"
          ? recordedMinutes === 0 ? `No availability recorded yet for ${environment} in the last ${days} days.` : null
          : state === "table_missing"
            ? `The table ${AVAILABILITY_TABLE} has not been created, so nothing is stored yet. Run ${AVAILABILITY_MIGRATION}. ` +
              (mine ? "The figures below are this server's own since it started, kept in memory." : `No ${environment} figures can be shown without it.`)
            : state === "db_unreachable"
              ? "The database did not answer, so only this server's own figures since it started are shown."
              : state === "not_configured"
                ? "No database is configured on this server."
                : null,
    },
    coverage: {
      windowMinutes: days * 1440,
      recordedMinutes: round(recordedMinutes, 1),
      coveragePct: pct(recordedMinutes, days * 1440),
      firstRecordAt: firstAt !== null ? new Date(firstAt).toISOString() : null,
    },
    metrics: {
      availabilityPct: pct(totals.up, recordedMinutes),
      dbAvailabilityPct: pct(totals.up, totals.observed),
      observedMinutes: totals.observed,
      dbUpMinutes: totals.up,
      dbDownMinutes: totals.observed - totals.up,
      backendDownMinutes,
      outages: failures,
      dbOutages: outages.filter((o) => o.kind === "db_outage").length,
      backendDowns: outages.filter((o) => o.kind === "backend_down").length,
      ongoing: outages.some((o) => o.ongoing),
      mtbfMinutes: failures > 0 ? round(totals.up / failures, 1) : null,
      mttrMinutes: finished.length > 0 ? round(finishedMinutes / finished.length, 2) : null,
      requests: totals.requests,
      errors5xx: totals.e5xx,
      errors4xx: totals.e4xx,
      aborted: totals.aborted,
      errorRatePct: pct(totals.e5xx, totals.requests),
      p50Ms: quantile(totals.sketch, 0.5),
      p95Ms: quantile(totals.sketch, 0.95),
      p99Ms: quantile(totals.sketch, 0.99),
    },
    outages: outages.slice(0, 200),
    database: {
      now: dbNow,
      checkedAt: new Date().toISOString(),
      monitor: mine
        ? { running: live.running, lastCheck: live.lastCheck ? { ...live.lastCheck, at: new Date(live.lastCheck.at).toISOString() } : null, consecutiveFailures: live.consecutiveFailures }
        : null,
    },
    pipeline: {
      waze: waze ? { newestAt: waze.newestAt, ageMinutes: waze.ageMinutes, stale: waze.stale } : null,
      hourlyRefresh: hourly,
      weeklyRetrain: {
        lastStartedAt: lastRun?.started_at ? new Date(lastRun.started_at).toISOString() : null,
        lastFinishedAt: lastRun?.finished_at ? new Date(lastRun.finished_at).toISOString() : null,
        status: lastRun?.status ?? null,
        nextAt: nextRetrain(),
      },
    },
    server: { environment: live.environment, host: live.host, startedAt: new Date(live.startedAt).toISOString(), monitorRunning: live.running },
    environments,
    definitions: AVAILABILITY_DEFINITIONS,
  };
}
