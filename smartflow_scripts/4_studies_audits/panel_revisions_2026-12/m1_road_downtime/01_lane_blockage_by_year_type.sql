-- M1 (road side): lane-blockage "downtime" per period and accident type, from silver.nlex_accident_events_clean.
-- Blockage minutes = blockage_cleared - event_start_date (the time a lane stayed closed; the same field and rule as the
-- delay-CO2 model, emissions-source.ts clearedIncidents): a lane-blocking incident is one with 0 < minutes <= 1440.
-- blockage_cleared = event_start_date (0 min) is the export's default when no blockage was logged and is NOT a blockage
-- (clearance-protocol.service.ts note: 21-32% of rows); negative values are data errors; > 24 h is left out as in K8.
-- Lanes: the export logs one lane per event and NO count of lanes blocked (p. 453), so lane-hours cannot be measured.
-- blocked_hours = sum of blockage hours = lane-hours if each blockage closed one lane (lower bound);
-- lane_hours_mc2 = the same with Multiple Collision counted as 2 lanes for its whole blockage (the sandbox's own
-- assumption, Table 4.2.24, applied as an upper variant). Periods: calendar years, 2026 = 1 Jan-24 May, L12, all.
WITH periods(period, lo, hi) AS (VALUES
  ('2022', DATE '2022-01-01', DATE '2022-12-31'), ('2023', DATE '2023-01-01', DATE '2023-12-31'),
  ('2024', DATE '2024-01-01', DATE '2024-12-31'), ('2025', DATE '2025-01-01', DATE '2025-12-31'),
  ('2026p', DATE '2026-01-01', DATE '2026-05-24'), ('L12', DATE '2025-05-25', DATE '2026-05-24'),
  ('all', DATE '2022-01-01', DATE '2026-05-24')),
a AS (
  SELECT p.period, p.lo, e.type_of_event,
         EXTRACT(EPOCH FROM (e.blockage_cleared - e.event_start_date)) / 60.0 AS m
  FROM silver.nlex_accident_events_clean e JOIN periods p ON e.event_start_date::date BETWEEN p.lo AND p.hi),
g AS (
  SELECT period, MIN(lo) AS lo, COALESCE(type_of_event, 'ALL TYPES') AS accident_type, GROUPING(type_of_event) AS is_total,
    COUNT(*) AS accidents,
    COUNT(*) FILTER (WHERE m = 0) AS zero_min_default,
    COUNT(*) FILTER (WHERE m < 0) AS negative_error,
    COUNT(*) FILTER (WHERE m > 1440) AS over_24h,
    COUNT(*) FILTER (WHERE m > 0 AND m <= 1440) AS lane_blocking,
    percentile_cont(0.5) WITHIN GROUP (ORDER BY m) FILTER (WHERE m > 0 AND m <= 1440) AS med,
    percentile_cont(0.9) WITHIN GROUP (ORDER BY m) FILTER (WHERE m > 0 AND m <= 1440) AS p90,
    AVG(m) FILTER (WHERE m > 0 AND m <= 1440) AS mean,
    SUM(m) FILTER (WHERE m > 0 AND m <= 1440) / 60.0 AS blocked_hours,
    SUM(m * CASE WHEN type_of_event = 'Multiple Collision' THEN 2 ELSE 1 END) FILTER (WHERE m > 0 AND m <= 1440) / 60.0 AS lane_hours_mc2,
    COUNT(*) FILTER (WHERE m >= 60 AND m <= 1440) AS blocking_ge_60min,
    COUNT(*) FILTER (WHERE m >= 180 AND m <= 1440) AS blocking_ge_180min
  FROM a GROUP BY GROUPING SETS ((period), (period, type_of_event)))
SELECT period, accident_type, accidents, zero_min_default, negative_error, over_24h, lane_blocking,
  ROUND(100.0 * lane_blocking / accidents, 1) AS lane_blocking_share_pct,
  ROUND(med::numeric, 1) AS median_blockage_min, ROUND(p90::numeric, 1) AS p90_blockage_min, ROUND(mean::numeric, 1) AS mean_blockage_min,
  ROUND(blocked_hours::numeric, 1) AS blocked_hours_1lane, ROUND(lane_hours_mc2::numeric, 1) AS lane_hours_mc2,
  blocking_ge_60min, blocking_ge_180min
FROM g
WHERE is_total = 1 OR accidents >= 1
ORDER BY lo, period, is_total DESC, lane_blocking DESC
