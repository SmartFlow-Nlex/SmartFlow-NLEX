-- M4 / K6 Emission inventory coverage = plaza-hours with class-resolved counts / all plaza-hours (Table 3.6.5, p. 167;
-- target 100%, amber 95-99%, red < 95%, Table 3.6.3 p. 165). Computed on the inventory itself, gold.fact_emissions_hourly
-- (one row per date, hour, exit_canonical, direction). A plaza-hour = (exit_canonical, date, hour), directions combined.
-- class-resolved = every row of that plaza-hour has class_1, class_2, class_3 non-null and class_1+class_2+class_3 = total
-- (within 0.5 vehicle). Two denominators: (a) the plaza-hours present in the table; (b) the full grid = every exit that
-- appears in the period x every hour of the period (a missing plaza-hour counts as not covered; some may be true zeros).
WITH periods(period, lo, hi) AS (VALUES
  ('2022', DATE '2022-01-01', DATE '2022-12-31'), ('2023', DATE '2023-01-01', DATE '2023-12-31'),
  ('2024', DATE '2024-01-01', DATE '2024-12-31'), ('2025', DATE '2025-01-01', DATE '2025-12-31'),
  ('2026p', DATE '2026-01-01', DATE '2026-05-24'), ('L12', DATE '2025-05-25', DATE '2026-05-24'),
  ('all', DATE '2022-01-01', DATE '2026-05-24')),
ph AS (
  SELECT exit_canonical, date, hour,
         bool_and(class_1 IS NOT NULL AND class_2 IS NOT NULL AND class_3 IS NOT NULL AND abs(class_1 + class_2 + class_3 - total) <= 0.5) AS resolved,
         SUM(total) AS veh
  FROM gold.fact_emissions_hourly GROUP BY 1, 2, 3)
SELECT p.period, p.lo::text AS period_from, p.hi::text AS period_to,
  COUNT(DISTINCT ph.exit_canonical) AS exits,
  (p.hi - p.lo + 1) * 24 AS hours_in_period,
  COUNT(*) AS plaza_hours_present,
  COUNT(*) FILTER (WHERE ph.resolved) AS plaza_hours_class_resolved,
  COUNT(*) FILTER (WHERE ph.veh = 0) AS plaza_hours_zero_traffic,
  ROUND(100.0 * COUNT(*) FILTER (WHERE ph.resolved) / COUNT(*), 3) AS k6_of_present_pct,
  COUNT(DISTINCT ph.exit_canonical) * (p.hi - p.lo + 1) * 24 AS full_grid_plaza_hours,
  ROUND(100.0 * COUNT(*) FILTER (WHERE ph.resolved) / (COUNT(DISTINCT ph.exit_canonical) * (p.hi - p.lo + 1) * 24), 3) AS k6_of_full_grid_pct
FROM periods p JOIN ph ON ph.date BETWEEN p.lo AND p.hi
GROUP BY p.period, p.lo, p.hi ORDER BY p.lo, p.hi
