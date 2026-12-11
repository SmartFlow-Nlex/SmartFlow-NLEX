-- M3 / K9: Average Time to Clear card per period (incident.service.ts accidentClearance + breakdownDeploy):
--  accidents: clearance_min (silver: event start -> site_cleared), valid when > 0 and <= 1440;
--  breakdowns: last logged departure_time across the deployments JSONB minus event_encoded_date, valid when > 0 and <= 1440;
--  overall MTTC = valid-n-weighted mean of the two means; coverage = (valid accidents + valid breakdowns) / all incidents.
WITH periods(period, lo, hi) AS (VALUES
  ('2022', DATE '2022-01-01', DATE '2022-12-31'), ('2023', DATE '2023-01-01', DATE '2023-12-31'),
  ('2024', DATE '2024-01-01', DATE '2024-12-31'), ('2025', DATE '2025-01-01', DATE '2025-12-31'),
  ('2026p', DATE '2026-01-01', DATE '2026-05-24'), ('L12', DATE '2025-05-25', DATE '2026-05-24')),
acc AS (
  SELECT p.period, COUNT(*) AS total,
         COUNT(*) FILTER (WHERE clearance_min > 0 AND clearance_min <= 1440) AS valid_n,
         AVG(clearance_min) FILTER (WHERE clearance_min > 0 AND clearance_min <= 1440) AS mean,
         percentile_cont(0.5) WITHIN GROUP (ORDER BY clearance_min) FILTER (WHERE clearance_min > 0 AND clearance_min <= 1440) AS med,
         percentile_cont(0.9) WITHIN GROUP (ORDER BY clearance_min) FILTER (WHERE clearance_min > 0 AND clearance_min <= 1440) AS p90
  FROM silver.nlex_accident_events_clean e JOIN periods p ON e.event_start_date::date BETWEEN p.lo AND p.hi GROUP BY 1),
scoped AS (
  SELECT p.period, b.event_number, b.event_encoded_date, b.deployments
  FROM silver.nlex_breakdown_events_clean b JOIN periods p ON b.event_encoded_date::date BETWEEN p.lo AND p.hi),
per_event AS (
  SELECT s.period, s.event_number, EXTRACT(EPOCH FROM (MAX(NULLIF(d->>'departure_time', '')::timestamp) - s.event_encoded_date)) / 60 AS m
  FROM scoped s, jsonb_array_elements(s.deployments) d
  WHERE s.deployments IS NOT NULL AND d->>'departure_time' IS NOT NULL AND d->>'departure_time' <> ''
  GROUP BY s.period, s.event_number, s.event_encoded_date, s.deployments),
brk AS (
  SELECT t.period, t.total, x.valid_n, x.mean, x.med, x.p90
  FROM (SELECT period, COUNT(*) AS total FROM scoped GROUP BY 1) t
  LEFT JOIN (SELECT period, COUNT(*) FILTER (WHERE m > 0 AND m <= 1440) AS valid_n,
                    AVG(m) FILTER (WHERE m > 0 AND m <= 1440) AS mean,
                    percentile_cont(0.5) WITHIN GROUP (ORDER BY m) FILTER (WHERE m > 0 AND m <= 1440) AS med,
                    percentile_cont(0.9) WITHIN GROUP (ORDER BY m) FILTER (WHERE m > 0 AND m <= 1440) AS p90
             FROM per_event GROUP BY 1) x USING (period))
SELECT p.period, p.lo::text AS period_from, p.hi::text AS period_to,
  a.total AS accidents, a.valid_n AS accidents_with_clearance, ROUND(100.0 * a.valid_n / a.total, 1) AS accident_coverage_pct,
  ROUND(a.mean::numeric, 1) AS accident_mean_min, ROUND(a.med::numeric, 1) AS accident_median_min, ROUND(a.p90::numeric, 1) AS accident_p90_min,
  b.total AS breakdowns, b.valid_n AS breakdowns_with_clearance, ROUND(100.0 * b.valid_n / b.total, 1) AS breakdown_coverage_pct,
  ROUND(b.mean::numeric, 1) AS breakdown_mean_min, ROUND(b.med::numeric, 1) AS breakdown_median_min, ROUND(b.p90::numeric, 1) AS breakdown_p90_min,
  ROUND(((a.mean * a.valid_n + b.mean * b.valid_n) / (a.valid_n + b.valid_n))::numeric, 1) AS overall_mttc_min,
  ROUND(100.0 * (a.valid_n + b.valid_n) / (a.total + b.total), 1) AS overall_coverage_pct
FROM periods p JOIN acc a USING (period) JOIN brk b USING (period) ORDER BY p.lo, p.hi
