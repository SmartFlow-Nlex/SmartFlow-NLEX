-- ---------------------------------------------------------------------------
-- system_availability: SmartFlow's own uptime record (panel revision M1, Dec 2026).
--
-- Written by the API itself (Back-End/src/services/availability-monitor.ts), read by
-- GET /api/audit-log/availability and the Audit Log page's System Availability panel.
-- Application-owned rows, like audit_logs and nlex_mobile_config, so it lives in
-- public rather than in the bronze/silver/gold medallion.
--
-- One table, three kinds of row:
--   hour          one per server per clock hour: minutes the database check ran and
--                 passed, API requests, 5xx/4xx/aborted counts, p50/p95/p99 and the
--                 latency histogram the window percentiles are merged from
--   db_outage     the database check failed: first failed check to first passing one
--   backend_down  no production server was running: the gap between the last row a
--                 production server wrote and the next server's start
--
-- The API never creates this table. Until it exists the monitor keeps its figures in
-- memory and the endpoint says "table not created"; nothing fails. Safe to re-run.
--
-- Run once (from Back-End/):
--   npx tsx scripts/run-sql.ts scripts/system-availability.sql
-- or
--   psql "$POSTGRES_URL" -f Back-End/scripts/system-availability.sql
-- (`npm run init-db` creates it too, with the other application tables.)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.system_availability (
  id               bigserial     PRIMARY KEY,
  kind             text          NOT NULL CHECK (kind IN ('hour', 'db_outage', 'backend_down')),
  -- 'production' is the hosted API; 'development' a teammate's laptop on the same database.
  environment      text          NOT NULL CHECK (environment IN ('production', 'development')),
  host             text          NOT NULL,
  -- One per server process, so a start never mistakes its own rows for the previous server's.
  boot_id          text          NOT NULL,
  period_start     timestamptz   NOT NULL,
  period_end       timestamptz   NOT NULL,
  -- hour rows
  minutes_observed integer,
  minutes_db_up    integer,
  requests         integer,
  errors_5xx       integer,
  errors_4xx       integer,
  aborted          integer,
  p50_ms           numeric(10,1),
  p95_ms           numeric(10,1),
  p99_ms           numeric(10,1),
  -- {"bucket": count} in logarithmic buckets (Back-End/src/lib/latency-sketch.ts), so hours add up.
  latency_hist     jsonb,
  -- db_outage and backend_down rows
  outage_minutes   numeric(10,2),
  recorded_at      timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT system_availability_period_chk CHECK (period_end >= period_start)
);

CREATE INDEX IF NOT EXISTS system_availability_env_kind_start_idx
  ON public.system_availability (environment, kind, period_start DESC);

COMMENT ON TABLE public.system_availability IS
  'SmartFlow API availability: hourly rollups (kind=hour), database outages and backend-down gaps. Written by Back-End/src/services/availability-monitor.ts.';
