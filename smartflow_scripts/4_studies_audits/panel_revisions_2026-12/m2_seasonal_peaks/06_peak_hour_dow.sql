-- (1b) Peak hour by weekday: average hourly entries per (weekday, hour), for the full record (1 Jan 2022 - 24 May 2026),
-- the dashboard's 12-month default (25 May 2025 - 24 May 2026, to reconcile with p. 297) and each calendar year.
-- Source: nlex_traffic_volume, Entries, class Total, all plazas; one value per (date, hour) = sum over plazas,
-- then averaged over the dates of that weekday (the same rule as the Traffic page's hour x day heatmap).
-- grp: Mon..Sun, plus 'Mon-Fri' and 'Sat-Sun' pooled over their dates.
--   peak_hour / peak_avg  = busiest hour of that group (0-23, Manila time) and its average veh/h
--   second_hour / second_avg = runner-up hour
--   h15_avg, h16_avg, h17_avg = average veh/h at 3, 4 and 5 p.m.;  rank_h16 = rank of 4 p.m. in that group
--   is_top_cell = true on the single busiest (weekday, hour) cell of the scope (Mon..Sun rows only)
WITH hourly AS (
  SELECT t.date, u.hr - 1 AS hour, SUM(u.v)::numeric AS v
  FROM nlex_traffic_volume t,
       LATERAL unnest(ARRAY[h00,h01,h02,h03,h04,h05,h06,h07,h08,h09,h10,h11,h12,h13,h14,h15,h16,h17,h18,h19,h20,h21,h22,h23]) WITH ORDINALITY AS u(v, hr)
  WHERE t.type = 'Entries' AND t.vehicle_class = 'Total'
  GROUP BY 1, 2
), scoped AS (
  SELECT 'all 2022-2026' AS scope, date, hour, v FROM hourly
  UNION ALL SELECT '12 mo to 24 May 2026', date, hour, v FROM hourly WHERE date >= DATE '2025-05-25'
  UNION ALL SELECT EXTRACT(year FROM date)::int::text, date, hour, v FROM hourly
), grouped AS (
  SELECT scope, to_char(date, 'ID') || ' ' || to_char(date, 'Dy') AS grp, date, hour, v FROM scoped
  UNION ALL
  SELECT scope, CASE WHEN EXTRACT(isodow FROM date) <= 5 THEN '8 Mon-Fri' ELSE '9 Sat-Sun' END, date, hour, v FROM scoped
), cell AS (
  SELECT scope, grp, hour, AVG(v) AS avg_v, COUNT(*) AS n_days FROM grouped GROUP BY 1, 2, 3
), ranked AS (
  SELECT c.*, ROW_NUMBER() OVER (PARTITION BY scope, grp ORDER BY avg_v DESC) AS rk FROM cell c
), top_cell AS (
  SELECT DISTINCT ON (scope) scope, grp, hour FROM cell WHERE grp < '8' ORDER BY scope, avg_v DESC
)
SELECT r1.scope, substr(r1.grp, 3) AS grp, r1.n_days::int AS days,
       r1.hour AS peak_hour, ROUND(r1.avg_v)::int AS peak_avg,
       r2.hour AS second_hour, ROUND(r2.avg_v)::int AS second_avg,
       ROUND(h15.avg_v)::int AS h15_avg, ROUND(h16.avg_v)::int AS h16_avg, ROUND(h17.avg_v)::int AS h17_avg,
       h16.rk::int AS rank_h16,
       (tc.scope IS NOT NULL) AS is_top_cell
FROM ranked r1
JOIN ranked r2 ON r2.scope = r1.scope AND r2.grp = r1.grp AND r2.rk = 2
JOIN ranked h15 ON h15.scope = r1.scope AND h15.grp = r1.grp AND h15.hour = 15
JOIN ranked h16 ON h16.scope = r1.scope AND h16.grp = r1.grp AND h16.hour = 16
JOIN ranked h17 ON h17.scope = r1.scope AND h17.grp = r1.grp AND h17.hour = 17
LEFT JOIN top_cell tc ON tc.scope = r1.scope AND tc.grp = r1.grp AND tc.hour = r1.hour
WHERE r1.rk = 1
ORDER BY r1.scope, r1.grp;
