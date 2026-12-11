-- M3: numeric data-silo / coverage facts per calendar year (2026 = 1 Jan-24 May).
-- Incident tables: silver.nlex_accident_events_clean, silver.nlex_breakdown_events_clean. Direction is never missing in
-- either table (25a_: every row is NB/SB/EB/WB or "Tabang NB/SB"), so it is not a coverage gap there; the toll record's
-- undirected share is in 12_. Clearance coverage is in 23_, lane-blockage defaults in m1_road_downtime/01_.
-- low_incident_days = days whose incident count is below half of that year's median daily count (or zero).
WITH yrs(yr, lo, hi) AS (VALUES (2022, DATE '2022-01-01', DATE '2022-12-31'), (2023, DATE '2023-01-01', DATE '2023-12-31'),
  (2024, DATE '2024-01-01', DATE '2024-12-31'), (2025, DATE '2025-01-01', DATE '2025-12-31'), (2026, DATE '2026-01-01', DATE '2026-05-24')),
a AS (SELECT EXTRACT(year FROM event_start_date)::int AS yr, * FROM silver.nlex_accident_events_clean),
b AS (SELECT EXTRACT(year FROM event_encoded_date)::int AS yr, * FROM silver.nlex_breakdown_events_clean),
cal AS (SELECT y.yr, g::date AS d FROM yrs y, generate_series(y.lo, y.hi, interval '1 day') g),
dcount AS (
  SELECT c.yr, c.d,
         (SELECT COUNT(*) FROM silver.nlex_accident_events_clean e WHERE e.event_start_date >= c.d AND e.event_start_date < c.d + 1) AS acc,
         (SELECT COUNT(*) FROM silver.nlex_breakdown_events_clean e WHERE e.event_encoded_date >= c.d AND e.event_encoded_date < c.d + 1) AS brk,
         EXISTS (SELECT 1 FROM nlex_traffic_volume t WHERE t.date = c.d AND t.type = 'Entries' AND t.vehicle_class = 'Total') AS has_traffic
  FROM cal c),
dstat AS (
  SELECT yr, COUNT(*) AS cal_days,
         COUNT(*) FILTER (WHERE acc + brk = 0) AS zero_incident_days,
         COUNT(*) FILTER (WHERE acc = 0) AS zero_accident_days,
         COUNT(*) FILTER (WHERE brk = 0) AS zero_breakdown_days,
         COUNT(*) FILTER (WHERE NOT has_traffic) AS days_without_toll_data,
         percentile_cont(0.5) WITHIN GROUP (ORDER BY acc + brk) AS med_daily
  FROM dcount GROUP BY 1)
SELECT y.yr AS year, y.lo::text AS from_day, y.hi::text AS to_day,
  (SELECT COUNT(*) FROM a WHERE a.yr = y.yr) AS accidents,
  (SELECT ROUND(100.0 * COUNT(*) FILTER (WHERE corridor_km IS NULL) / COUNT(*), 1) FROM a WHERE a.yr = y.yr) AS accident_km_missing_pct,
  (SELECT ROUND(100.0 * COUNT(*) FILTER (WHERE weather_condition IS NULL OR weather_condition = '') / COUNT(*), 1) FROM a WHERE a.yr = y.yr) AS accident_weather_missing_pct,
  (SELECT ROUND(100.0 * COUNT(*) FILTER (WHERE site_cleared IS NULL OR site_cleared <= event_start_date) / COUNT(*), 1) FROM a WHERE a.yr = y.yr) AS accident_site_cleared_missing_or_not_after_start_pct,
  (SELECT ROUND(100.0 * COUNT(*) FILTER (WHERE blockage_cleared = event_start_date) / COUNT(*), 1) FROM a WHERE a.yr = y.yr) AS accident_blockage_0min_default_pct,
  (SELECT ROUND(100.0 * COUNT(*) FILTER (WHERE blockage_cleared < event_start_date) / COUNT(*), 1) FROM a WHERE a.yr = y.yr) AS accident_blockage_before_start_pct,
  (SELECT COUNT(*) FROM b WHERE b.yr = y.yr) AS breakdowns,
  (SELECT ROUND(100.0 * COUNT(*) FILTER (WHERE corridor_km IS NULL) / COUNT(*), 1) FROM b WHERE b.yr = y.yr) AS breakdown_km_missing_pct,
  (SELECT ROUND(100.0 * COUNT(*) FILTER (WHERE COALESCE(deployment_count, 0) > 0 AND deployments IS NOT NULL) / COUNT(*), 1) FROM b WHERE b.yr = y.yr) AS breakdown_with_deployment_log_pct,
  (SELECT ROUND(100.0 * COUNT(*) FILTER (WHERE sub_cause IS NULL OR sub_cause = '') / COUNT(*), 1) FROM b WHERE b.yr = y.yr) AS breakdown_cause_missing_pct,
  d.cal_days, d.zero_incident_days, d.zero_accident_days, d.zero_breakdown_days,
  (SELECT COUNT(*) FROM dcount x WHERE x.yr = y.yr AND x.acc + x.brk < d.med_daily / 2) AS low_incident_days,
  (SELECT string_agg(x.d::text || ' (' || (x.acc + x.brk) || ')', '; ' ORDER BY x.d) FROM dcount x WHERE x.yr = y.yr AND x.acc + x.brk < d.med_daily / 2) AS low_incident_day_list,
  d.days_without_toll_data
FROM yrs y JOIN dstat d USING (yr) ORDER BY 1
