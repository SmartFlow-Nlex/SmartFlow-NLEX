/**
 * SmartFlow's own availability, measured from inside the API (panel revision M1, Dec 2026).
 *
 * Before this, nothing in the repo polled /api/health in production, so uptime, outages, MTBF and MTTR could not be
 * reported for any period. This module keeps that record, cheaply:
 *
 *   - every 60 s it runs the database check /api/health uses (services/health.service.ts checkDb: SELECT 1, given up
 *     after 2 s) and counts the minute as DB-up or DB-down;
 *   - requestMetrics (mounted on /api in app.ts) counts every API request's status and time into the current clock
 *     hour, except /api/health itself and the server's own cache warmer;
 *   - each clock hour is one row of public.system_availability (kind 'hour'): minutes observed, minutes DB-up,
 *     requests, 5xx, 4xx, aborted, p50/p95/p99 and the latency histogram (lib/latency-sketch.ts). The row is inserted
 *     at the hour's first check, brought up to date every 15 minutes, finished when the hour ends, and written once
 *     more on a graceful shutdown: about five small writes an hour;
 *   - when the check recovers after failing, a 'db_outage' row records the outage (first failed check to first good
 *     one);
 *   - on a production start, the time since any production server last wrote is a 'backend_down' row: the API was
 *     not running (a crash, a deploy, or an idle host that sleeps). Not on a development laptop: a laptop that is
 *     switched off is not an outage of the service.
 *
 * Safety: every write is caught, at most one is in flight, and nothing here can throw into a request or the process.
 * While the database is down the rows wait in memory (bounded) and are written once it answers. If the table has not
 * been created (Back-End/scripts/system-availability.sql has not been run), nothing is written and the endpoint
 * reports this process's figures from memory with a "table not created" state; the table is looked for again hourly.
 *
 * Started by server.ts (never by app.ts, so the tests that import the app start no timers). AVAILABILITY_MONITOR=off
 * turns it off.
 */
import os from "node:os";
import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { db } from "../config/db.js";
import { env } from "../config/env.js";
import { checkDb } from "./health.service.js";
import { isWarmerRequest } from "../middleware/route-cache.js";
import { add, quantile, type Sketch } from "../lib/latency-sketch.js";

export const AVAILABILITY_TABLE = "public.system_availability";
export const AVAILABILITY_MIGRATION = "Back-End/scripts/system-availability.sql";

const TICK_MS = 60_000;
const FIRST_TICK_MS = 10_000;
const CHECKPOINT_MS = 15 * 60_000;
const HOUR_MS = 3_600_000;
/** A production start waits this long before looking for a gap, so an old instance in a rolling deploy can finish its last write. */
const GAP_CHECK_AFTER_MS = 90_000;
/** Gaps shorter than one check interval are inside the measurement's resolution and are not recorded. */
const MIN_GAP_MS = TICK_MS;
/** How long the table is assumed absent before it is looked for again. */
const TABLE_RECHECK_MS = HOUR_MS;
const MAX_PENDING_HOURS = 48;
const MAX_PENDING_OUTAGES = 50;

export type Environment = "production" | "development";
/** Same rule server.ts uses to decide it is the hosted API (it listens on every interface there). */
export const ENVIRONMENT: Environment = env.NODE_ENV === "production" || Boolean(process.env.RENDER) ? "production" : "development";
export const HOST = (process.env.RENDER_INSTANCE_ID || os.hostname() || "unknown").slice(0, 80);
/** This process, so a start never mistakes its own rows for the previous server's. */
export const BOOT_ID = randomUUID();
export const STARTED_AT = Date.now();

export type HourBucket = {
  start: number;
  observed: number;
  up: number;
  requests: number;
  e5xx: number;
  e4xx: number;
  aborted: number;
  sketch: Sketch;
  /** Its row in the table once inserted. */
  rowId: number | null;
  lastWrite: number;
  /** Finished (the hour has ended) and waiting for its last write. */
  closed: boolean;
};

export type OutageRecord = { kind: "db_outage" | "backend_down"; start: number; end: number };

const hourOf = (t: number) => Math.floor(t / HOUR_MS) * HOUR_MS;
const newBucket = (start: number): HourBucket => ({
  start, observed: 0, up: 0, requests: 0, e5xx: 0, e4xx: 0, aborted: 0, sketch: {}, rowId: null, lastWrite: 0, closed: false,
});

let current: HourBucket = newBucket(hourOf(Date.now()));
/** Finished hours whose last write has not gone through yet, oldest first. */
const closedHours: HourBucket[] = [];
const pendingOutages: OutageRecord[] = [];
let openOutageSince: number | null = null;

export type StorageState = "ready" | "table_missing" | "db_unreachable" | "not_configured" | "unknown";
let storage: StorageState = db ? "unknown" : "not_configured";
let tableCheckedAt = 0;
let writing = false;
let running = false;
let timer: NodeJS.Timeout | null = null;
let gapChecked = ENVIRONMENT !== "production";
let lastCheck: { at: number; up: boolean; dbMs: number | null } | null = null;
let consecutiveFailures = 0;

/** The bucket for `now`, finishing the previous hour when the clock has moved on. */
function bucketAt(now: number): HourBucket {
  const h = hourOf(now);
  if (h !== current.start) {
    if (current.observed > 0 || current.requests > 0 || current.rowId !== null) {
      current.closed = true;
      closedHours.push(current);
      if (closedHours.length > MAX_PENDING_HOURS) closedHours.shift();
    }
    current = newBucket(h);
  }
  return current;
}

/** Counts each /api request's status and time into the current hour. /api/health and the cache warmer are left out. */
export function requestMetrics(req: Request, res: Response, next: NextFunction): void {
  // Mounted on /api, so the path is relative to it.
  if (req.path === "/health" || req.path.startsWith("/health/") || isWarmerRequest(req)) return next();
  const t0 = process.hrtime.bigint();
  res.once("close", () => {
    try {
      const ms = Number(process.hrtime.bigint() - t0) / 1e6;
      const b = bucketAt(Date.now());
      b.requests++;
      if (!res.writableFinished) b.aborted++; // the client gave up before the answer was sent
      else if (res.statusCode >= 500) b.e5xx++;
      else if (res.statusCode >= 400) b.e4xx++;
      add(b.sketch, ms);
    } catch {
      // A measurement must never disturb a request.
    }
  });
  next();
}

async function tableExists(): Promise<boolean> {
  const { rows } = await db!.query(`SELECT to_regclass($1) IS NOT NULL AS ok`, [AVAILABILITY_TABLE]);
  return Boolean(rows[0]?.ok);
}

/** Whether rows can be written now; looks for a missing table again at most hourly. */
async function storageReady(): Promise<boolean> {
  if (!db) return false;
  if (storage === "ready") return true;
  if (storage === "table_missing" && Date.now() - tableCheckedAt < TABLE_RECHECK_MS) return false;
  tableCheckedAt = Date.now();
  try {
    const ok = await tableExists();
    if (!ok && storage !== "table_missing") {
      console.warn(`[availability] ${AVAILABILITY_TABLE} does not exist yet, so availability is kept in memory only. Run ${AVAILABILITY_MIGRATION} to store it.`);
    }
    storage = ok ? "ready" : "table_missing";
    return ok;
  } catch {
    storage = "db_unreachable";
    return false;
  }
}

function isMissingTable(e: unknown): boolean {
  return (e as { code?: string } | null)?.code === "42P01";
}

async function writeHour(b: HourBucket, now: number): Promise<void> {
  const end = b.closed ? b.start + HOUR_MS : Math.min(now, b.start + HOUR_MS);
  const vals = [
    new Date(end), b.observed, b.up, b.requests, b.e5xx, b.e4xx, b.aborted,
    quantile(b.sketch, 0.5), quantile(b.sketch, 0.95), quantile(b.sketch, 0.99), JSON.stringify(b.sketch),
  ];
  if (b.rowId !== null) {
    const r = await db!.query(
      `UPDATE ${AVAILABILITY_TABLE}
          SET period_end = $2, minutes_observed = $3, minutes_db_up = $4, requests = $5, errors_5xx = $6, errors_4xx = $7,
              aborted = $8, p50_ms = $9, p95_ms = $10, p99_ms = $11, latency_hist = $12::jsonb, recorded_at = now()
        WHERE id = $1`,
      [b.rowId, ...vals],
    );
    if ((r.rowCount ?? 0) > 0) {
      b.lastWrite = now;
      return;
    }
  }
  const { rows } = await db!.query(
    `INSERT INTO ${AVAILABILITY_TABLE}
       (kind, environment, host, boot_id, period_start, period_end, minutes_observed, minutes_db_up, requests,
        errors_5xx, errors_4xx, aborted, p50_ms, p95_ms, p99_ms, latency_hist)
     VALUES ('hour', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb)
     RETURNING id`,
    [ENVIRONMENT, HOST, BOOT_ID, new Date(b.start), ...vals],
  );
  b.rowId = Number(rows[0].id);
  b.lastWrite = now;
}

async function writeOutage(o: OutageRecord): Promise<void> {
  await db!.query(
    `INSERT INTO ${AVAILABILITY_TABLE} (kind, environment, host, boot_id, period_start, period_end, outage_minutes)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [o.kind, ENVIRONMENT, HOST, BOOT_ID, new Date(o.start), new Date(o.end), Math.round(((o.end - o.start) / 60_000) * 100) / 100],
  );
}

/**
 * Write what is due: finished hours, recorded outages, and the current hour when it has no row yet, its checkpoint
 * is 15 minutes old, or `force` (shutdown). One write session at a time; a failure leaves everything queued.
 */
async function flush(force = false): Promise<void> {
  if (writing || !db) return;
  writing = true;
  try {
    if (!(await storageReady())) return;
    const now = Date.now();
    while (closedHours.length > 0) {
      await writeHour(closedHours[0], now);
      closedHours.shift();
    }
    while (pendingOutages.length > 0) {
      await writeOutage(pendingOutages[0]);
      pendingOutages.shift();
    }
    const hasData = current.observed > 0 || current.requests > 0;
    const due = current.rowId === null ? hasData : now - current.lastWrite >= CHECKPOINT_MS;
    if (due || (force && (hasData || current.rowId !== null))) await writeHour(current, now);
  } catch (e) {
    // Dropped table: back to memory only. Anything else (the database did not answer): the rows stay queued for
    // the next minute the check succeeds.
    if (isMissingTable(e)) {
      storage = "table_missing";
      tableCheckedAt = Date.now();
    }
  } finally {
    writing = false;
  }
}

/**
 * On a production start: if no production server wrote for a while before this one started, record that stretch as
 * backend-down time. The previous server's last write is the latest period_end of an hour row from any other boot;
 * if it is at or after this start, the two overlapped (a rolling deploy) and nothing is recorded.
 */
async function recordStartupGap(): Promise<void> {
  if (!(await storageReady())) return;
  const { rows } = await db!.query(
    `SELECT max(period_end) AS last FROM ${AVAILABILITY_TABLE}
      WHERE environment = 'production' AND kind = 'hour' AND boot_id <> $1`,
    [BOOT_ID],
  );
  const last = rows[0]?.last ? new Date(rows[0].last).getTime() : null;
  if (last === null || STARTED_AT - last < MIN_GAP_MS) return;
  pendingOutages.push({ kind: "backend_down", start: last, end: STARTED_AT });
  console.warn(`[availability] the API was not running for ${Math.round((STARTED_AT - last) / 60_000)} min before this start; recorded as backend-down time.`);
}

async function tick(): Promise<void> {
  try {
    const at = Date.now();
    const check = await checkDb();
    const up = check.db === "up";
    const b = bucketAt(at);
    b.observed++;
    if (up) b.up++;
    lastCheck = { at, up, dbMs: check.dbMs ?? null };
    if (!up) {
      consecutiveFailures++;
      openOutageSince ??= at;
    } else {
      consecutiveFailures = 0;
      if (openOutageSince !== null) {
        pendingOutages.push({ kind: "db_outage", start: openOutageSince, end: at });
        if (pendingOutages.length > MAX_PENDING_OUTAGES) pendingOutages.shift();
        console.warn(`[availability] database answered again after ${Math.round((at - openOutageSince) / 60_000)} min down.`);
        openOutageSince = null;
      }
      if (!gapChecked && at - STARTED_AT >= GAP_CHECK_AFTER_MS) {
        gapChecked = true;
        await recordStartupGap().catch((e) => {
          if (!isMissingTable(e)) gapChecked = false; // try again next minute
        });
      }
    }
    if (up) await flush();
  } catch (e) {
    console.error("[availability] monitor tick failed (the API is unaffected):", (e as Error)?.message ?? e);
  }
}

/** Starts the minute-by-minute check. Safe to call once; a no-op without a database, in tests, or with AVAILABILITY_MONITOR=off. */
export function startAvailabilityMonitor(): boolean {
  if (running || !db || env.NODE_ENV === "test" || process.env.AVAILABILITY_MONITOR === "off") return false;
  running = true;
  const first = setTimeout(() => {
    void tick();
    timer = setInterval(() => void tick(), TICK_MS);
    timer.unref();
  }, FIRST_TICK_MS);
  first.unref();
  console.log(`[availability] monitor started (${ENVIRONMENT}, ${HOST}): a database check every ${TICK_MS / 1000} s, one row per hour in ${AVAILABILITY_TABLE}.`);
  return true;
}

/** Final write on a graceful shutdown, given up after `timeoutMs` so a stopped database never holds the exit. */
export async function stopAvailabilityMonitor(timeoutMs = 3_000): Promise<void> {
  if (timer) clearInterval(timer);
  timer = null;
  if (!running) return;
  running = false;
  await Promise.race([flush(true), new Promise((resolve) => setTimeout(resolve, timeoutMs).unref())]).catch(() => undefined);
}

/** What this process holds that may not be in the table yet: for the endpoint, which merges it with the stored rows. */
export function liveAvailability() {
  // Read through bucketAt so an hour that ended with no traffic since is reported as finished.
  bucketAt(Date.now());
  return {
    running,
    environment: ENVIRONMENT,
    host: HOST,
    bootId: BOOT_ID,
    startedAt: STARTED_AT,
    storage,
    lastCheck,
    consecutiveFailures,
    openOutageSince,
    hours: [...closedHours, current].map((b) => ({ ...b, sketch: { ...b.sketch } })),
    pendingOutages: [...pendingOutages],
  };
}
