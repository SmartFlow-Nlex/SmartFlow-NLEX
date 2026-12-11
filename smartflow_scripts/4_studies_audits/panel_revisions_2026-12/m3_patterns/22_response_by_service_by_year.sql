-- M3: breakdown response times per period.
-- (a) Response Time Breakdown card by service (incident-events.service.ts): every deployment in the deployments JSONB of
--     silver.nlex_breakdown_events_clean, response_time_min kept when 0-1440; median = percentile_cont(0.5).
--     AAP = roadside assistance; 'Patrol Vehicle' = patrol. Window = whole days on event_encoded_date.
-- (b) Average Response Time KPI (incident.service.ts breakdownDeploy): per breakdown, the response_time_min of the
--     EARLIEST-dispatched unit (0-1440), over breakdowns with at least one logged departure_time; coverage = n / all breakdowns.
WITH periods(period, lo, hi) AS (VALUES
  ('2022', DATE '2022-01-01', DATE '2022-12-31'), ('2023', DATE '2023-01-01', DATE '2023-12-31'),
  ('2024', DATE '2024-01-01', DATE '2024-12-31'), ('2025', DATE '2025-01-01', DATE '2025-12-31'),
  ('2026p', DATE '2026-01-01', DATE '2026-05-24'), ('L12', DATE '2025-05-25', DATE '2026-05-24')),
dep AS (
  SELECT p.period, d->>'service' AS service,
         (CASE WHEN NULLIF(d->>'response_time_min', '')::numeric BETWEEN 0 AND 1440 THEN NULLIF(d->>'response_time_min', '')::numeric END) AS resp
  FROM silver.nlex_breakdown_events_clean b JOIN periods p ON b.event_encoded_date >= p.lo AND b.event_encoded_date < p.hi + 1,
       jsonb_array_elements(b.deployments) d
  WHERE d->>'service' IS NOT NULL),
svc AS (
  SELECT period, service, COUNT(resp) AS n_resp, percentile_cont(0.5) WITHIN GROUP (ORDER BY resp) AS med, AVG(resp) AS mean
  FROM dep GROUP BY 1, 2),
scoped AS (
  SELECT p.period, b.event_number, b.event_encoded_date, b.deployments
  FROM silver.nlex_breakdown_events_clean b JOIN periods p ON b.event_encoded_date::date BETWEEN p.lo AND p.hi),
per_event AS (
  SELECT s.period, s.event_number, s.event_encoded_date,
         (SELECT NULLIF(d2->>'response_time_min', '')::numeric FROM jsonb_array_elements(s.deployments) d2
           WHERE d2->>'dispatch_time' IS NOT NULL AND d2->>'dispatch_time' <> ''
           ORDER BY (d2->>'dispatch_time')::timestamp ASC LIMIT 1) AS first_response_min
  FROM scoped s, jsonb_array_elements(s.deployments) d
  WHERE s.deployments IS NOT NULL AND d->>'departure_time' IS NOT NULL AND d->>'departure_time' <> ''
  GROUP BY s.period, s.event_number, s.event_encoded_date, s.deployments),
kpi AS (
  SELECT period, COUNT(*) FILTER (WHERE first_response_min BETWEEN 0 AND 1440) AS n,
         AVG(first_response_min) FILTER (WHERE first_response_min BETWEEN 0 AND 1440) AS mean,
         percentile_cont(0.5) WITHIN GROUP (ORDER BY first_response_min) FILTER (WHERE first_response_min BETWEEN 0 AND 1440) AS med,
         percentile_cont(0.9) WITHIN GROUP (ORDER BY first_response_min) FILTER (WHERE first_response_min BETWEEN 0 AND 1440) AS p90
  FROM per_event GROUP BY 1)
SELECT p.period, p.lo::text AS period_from, p.hi::text AS period_to,
  (SELECT n_resp FROM svc WHERE svc.period = p.period AND service = 'AAP') AS aap_dispatches,
  (SELECT ROUND(med::numeric, 1) FROM svc WHERE svc.period = p.period AND service = 'AAP') AS aap_median_min,
  (SELECT ROUND(mean::numeric, 1) FROM svc WHERE svc.period = p.period AND service = 'AAP') AS aap_mean_min,
  (SELECT n_resp FROM svc WHERE svc.period = p.period AND service = 'Patrol Vehicle') AS patrol_dispatches,
  (SELECT ROUND(med::numeric, 1) FROM svc WHERE svc.period = p.period AND service = 'Patrol Vehicle') AS patrol_median_min,
  (SELECT ROUND(mean::numeric, 1) FROM svc WHERE svc.period = p.period AND service = 'Patrol Vehicle') AS patrol_mean_min,
  (SELECT ROUND((MAX(med) FILTER (WHERE service = 'AAP') / NULLIF(MAX(med) FILTER (WHERE service = 'Patrol Vehicle'), 0))::numeric, 2) FROM svc WHERE svc.period = p.period) AS aap_to_patrol_median_ratio,
  (SELECT SUM(n_resp) FROM svc WHERE svc.period = p.period) AS all_dispatches_with_response,
  (SELECT COUNT(*) FROM scoped WHERE scoped.period = p.period) AS breakdowns,
  kpi.n AS first_responder_n, ROUND(100.0 * kpi.n / NULLIF((SELECT COUNT(*) FROM scoped WHERE scoped.period = p.period), 0), 1) AS first_responder_coverage_pct,
  ROUND(kpi.mean::numeric, 1) AS first_responder_mean_min, ROUND(kpi.med::numeric, 1) AS first_responder_median_min, ROUND(kpi.p90::numeric, 1) AS first_responder_p90_min
FROM periods p LEFT JOIN kpi USING (period) ORDER BY p.lo, p.hi
