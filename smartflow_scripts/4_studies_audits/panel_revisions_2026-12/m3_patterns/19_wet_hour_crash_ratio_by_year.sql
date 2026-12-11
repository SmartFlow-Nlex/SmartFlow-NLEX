-- M3: wet-hour effect on crashes per period (Dry vs Wet card; incident.service.ts weatherCells + incident/page.tsx).
-- Wet hour = corridor-average rainfall (AVG over hourly_weather rows of that Manila hour) > 0.3 mm; incidents joined on
-- their local date and hour. Plain ratio = (wet crashes / wet hours) / (dry crashes / dry hours).
-- Same-hour ratio = observed wet crashes / sum over hour-of-day of wet hours x (dry crashes / dry hours) at that hour;
-- 95% interval exp(ln r +/- 1.96 sqrt(1/O + Var(E)/E^2)), Var(E) = sum (wet h / dry h)^2 x dry crashes (page's formula).
WITH periods(period, lo, hi) AS (VALUES
  ('2022', DATE '2022-01-01', DATE '2022-12-31'), ('2023', DATE '2023-01-01', DATE '2023-12-31'),
  ('2024', DATE '2024-01-01', DATE '2024-12-31'), ('2025', DATE '2025-01-01', DATE '2025-12-31'),
  ('2026p', DATE '2026-01-01', DATE '2026-05-24'), ('L12', DATE '2025-05-25', DATE '2026-05-24')),
wx AS (
  SELECT ((timestamp_utc AT TIME ZONE 'UTC') + interval '8 hours')::date AS d,
         EXTRACT(hour FROM timestamp_utc + interval '8 hours')::int AS h, AVG(rainfall) AS rain
  FROM hourly_weather
  WHERE ((timestamp_utc AT TIME ZONE 'UTC') + interval '8 hours')::date BETWEEN '2022-01-01' AND '2026-05-24'
  GROUP BY 1, 2),
acc AS (SELECT event_start_date::date AS d, EXTRACT(hour FROM event_start_date)::int AS h, COUNT(*) AS n
        FROM silver.nlex_accident_events_clean GROUP BY 1, 2),
brk AS (SELECT event_encoded_date::date AS d, EXTRACT(hour FROM event_encoded_date)::int AS h, COUNT(*) AS n
        FROM silver.nlex_breakdown_events_clean GROUP BY 1, 2),
cellh AS (
  SELECT p.period, w.h, (w.rain > 0.3) AS wet, COUNT(*)::numeric AS hours,
         COALESCE(SUM(a.n), 0)::numeric AS crashes, COALESCE(SUM(b.n), 0)::numeric AS breakdowns
  FROM wx w JOIN periods p ON w.d BETWEEN p.lo AND p.hi
  LEFT JOIN acc a ON a.d = w.d AND a.h = w.h LEFT JOIN brk b ON b.d = w.d AND b.h = w.h
  GROUP BY 1, 2, 3),
byh AS (
  SELECT period, h,
         SUM(hours) FILTER (WHERE wet) AS wh, SUM(hours) FILTER (WHERE NOT wet) AS dh,
         SUM(crashes) FILTER (WHERE wet) AS wa, SUM(crashes) FILTER (WHERE NOT wet) AS da,
         SUM(breakdowns) FILTER (WHERE wet) AS wb, SUM(breakdowns) FILTER (WHERE NOT wet) AS db
  FROM cellh GROUP BY 1, 2),
s AS (
  SELECT period,
         SUM(COALESCE(wh, 0)) AS wet_hours, SUM(COALESCE(dh, 0)) AS dry_hours,
         SUM(COALESCE(wa, 0)) AS wet_crashes, SUM(COALESCE(da, 0)) AS dry_crashes,
         SUM(COALESCE(wb, 0)) AS wet_bd, SUM(COALESCE(db, 0)) AS dry_bd,
         SUM(wa) FILTER (WHERE wh > 0 AND dh > 0) AS obs,
         SUM(wh * da / dh) FILTER (WHERE wh > 0 AND dh > 0) AS exp,
         SUM((wh / dh) ^ 2 * da) FILTER (WHERE wh > 0 AND dh > 0) AS var_exp
  FROM byh GROUP BY 1)
SELECT p.period, p.lo::text AS period_from, p.hi::text AS period_to,
  s.wet_hours::int, s.dry_hours::int, ROUND(s.wet_hours / (s.wet_hours + s.dry_hours) * 100, 1) AS wet_hour_share_pct,
  ROUND(s.wet_crashes / s.wet_hours * 24, 1) AS crashes_per_day_wet, ROUND(s.dry_crashes / s.dry_hours * 24, 1) AS crashes_per_day_dry,
  ROUND((s.wet_crashes / s.wet_hours) / (s.dry_crashes / s.dry_hours), 2) AS plain_crash_ratio,
  ROUND(s.obs / s.exp, 2) AS same_hour_crash_ratio,
  ROUND(exp(ln(s.obs / s.exp) - 1.96 * sqrt(1 / s.obs + s.var_exp / s.exp ^ 2))::numeric, 2) AS same_hour_lo95,
  ROUND(exp(ln(s.obs / s.exp) + 1.96 * sqrt(1 / s.obs + s.var_exp / s.exp ^ 2))::numeric, 2) AS same_hour_hi95,
  ROUND(s.wet_bd / s.wet_hours * 24, 1) AS breakdowns_per_day_wet, ROUND(s.dry_bd / s.dry_hours * 24, 1) AS breakdowns_per_day_dry
FROM periods p JOIN s USING (period) ORDER BY p.lo, p.hi
