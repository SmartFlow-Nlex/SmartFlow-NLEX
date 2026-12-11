-- M3: incident volume and timing per period. Events = incident.service.ts EVENTS_CTE: silver.nlex_accident_events_clean
-- (event_start_date) UNION ALL silver.nlex_breakdown_events_clean (event_encoded_date); hour = EXTRACT(hour) of that
-- timestamp (local wall time). Heatmap cell rate = incidents in (weekday, hour) / number of that weekday in the period
-- (incident page). Weekday/weekend hourly rate = incidents at that hour on Mon-Fri (Sat-Sun) / Mon-Fri (Sat-Sun) days.
WITH periods(period, lo, hi) AS (VALUES
  ('2022', DATE '2022-01-01', DATE '2022-12-31'), ('2023', DATE '2023-01-01', DATE '2023-12-31'),
  ('2024', DATE '2024-01-01', DATE '2024-12-31'), ('2025', DATE '2025-01-01', DATE '2025-12-31'),
  ('2026p', DATE '2026-01-01', DATE '2026-05-24'), ('L12', DATE '2025-05-25', DATE '2026-05-24')),
events AS (
  SELECT event_start_date::date AS d, EXTRACT(hour FROM event_start_date)::int AS h, 'accident' AS src,
         COALESCE(number_of_injured, 0) AS inj, COALESCE(number_of_fatality, 0) AS fat
  FROM silver.nlex_accident_events_clean WHERE event_start_date IS NOT NULL
  UNION ALL
  SELECT event_encoded_date::date, EXTRACT(hour FROM event_encoded_date)::int, 'breakdown', 0, 0
  FROM silver.nlex_breakdown_events_clean WHERE event_encoded_date IS NOT NULL),
days AS (SELECT p.period, g::date AS d FROM periods p, generate_series(p.lo, p.hi, interval '1 day') g),
ndow AS (SELECT period, EXTRACT(dow FROM d)::int AS dow, COUNT(*) AS n FROM days GROUP BY 1, 2),
pe AS (SELECT p.period, e.* FROM events e JOIN periods p ON e.d BETWEEN p.lo AND p.hi),
cell AS (SELECT pe.period, EXTRACT(dow FROM d)::int AS dow, h, COUNT(*)::numeric AS c FROM pe GROUP BY 1, 2, 3),
cellr AS (SELECT c.period, c.dow, c.h, c.c / n.n AS rate, RANK() OVER (PARTITION BY c.period ORDER BY c.c / n.n DESC) rk
          FROM cell c JOIN ndow n USING (period, dow)),
wk AS (SELECT c.period, (c.dow BETWEEN 1 AND 5) AS weekday, c.h, SUM(c.c) / MAX(nn.n) AS rate
       FROM cell c JOIN (SELECT period, (dow BETWEEN 1 AND 5) AS weekday, SUM(n) AS n FROM ndow GROUP BY 1, 2) nn
         ON nn.period = c.period AND nn.weekday = (c.dow BETWEEN 1 AND 5)
       GROUP BY 1, 2, 3),
wkr AS (SELECT w.*, RANK() OVER (PARTITION BY period, weekday ORDER BY rate DESC) rk FROM wk w),
dowr AS (SELECT c.period, c.dow, SUM(c.c) / MAX(n.n) AS per_day, RANK() OVER (PARTITION BY c.period ORDER BY SUM(c.c) / MAX(n.n) DESC) rk
         FROM cell c JOIN ndow n USING (period, dow) GROUP BY 1, 2),
crh AS (SELECT period, h, COUNT(*) AS n, RANK() OVER (PARTITION BY period ORDER BY COUNT(*) DESC) rk FROM pe WHERE src = 'accident' GROUP BY 1, 2),
dn(dow, name) AS (VALUES (0,'Sun'),(1,'Mon'),(2,'Tue'),(3,'Wed'),(4,'Thu'),(5,'Fri'),(6,'Sat'))
SELECT p.period, p.lo::text AS period_from, p.hi::text AS period_to,
  (SELECT COUNT(*) FROM pe WHERE pe.period = p.period) AS incidents,
  (SELECT COUNT(*) FROM pe WHERE pe.period = p.period AND src = 'accident') AS accidents,
  (SELECT COUNT(*) FROM pe WHERE pe.period = p.period AND src = 'breakdown') AS breakdowns,
  (SELECT ROUND(100.0 * COUNT(*) FILTER (WHERE src = 'breakdown') / COUNT(*), 1) FROM pe WHERE pe.period = p.period) AS breakdown_share_pct,
  (SELECT ROUND(COUNT(*)::numeric / (p.hi - p.lo + 1), 1) FROM pe WHERE pe.period = p.period) AS incidents_per_day,
  (SELECT SUM(inj) FROM pe WHERE pe.period = p.period) AS injuries,
  (SELECT SUM(fat) FROM pe WHERE pe.period = p.period) AS fatalities,
  (SELECT h FROM wkr WHERE wkr.period = p.period AND weekday AND rk = 1 LIMIT 1) AS weekday_peak_hour,
  (SELECT ROUND(rate, 1) FROM wkr WHERE wkr.period = p.period AND weekday AND rk = 1 LIMIT 1) AS weekday_peak_rate,
  (SELECT h FROM wkr WHERE wkr.period = p.period AND NOT weekday AND rk = 1 LIMIT 1) AS weekend_peak_hour,
  (SELECT ROUND(rate, 1) FROM wkr WHERE wkr.period = p.period AND NOT weekday AND rk = 1 LIMIT 1) AS weekend_peak_rate,
  (SELECT h FROM wkr WHERE wkr.period = p.period AND weekday ORDER BY rate ASC LIMIT 1) AS weekday_quietest_hour,
  (SELECT dn.name || ' ' || c.h || ':00' FROM cellr c JOIN dn USING (dow) WHERE c.period = p.period AND rk = 1 LIMIT 1) AS darkest_cell,
  (SELECT dn.name FROM dowr JOIN dn USING (dow) WHERE dowr.period = p.period AND rk = 1) AS busiest_dow,
  (SELECT ROUND(per_day, 1) FROM dowr WHERE dowr.period = p.period AND rk = 1) AS busiest_dow_per_day,
  (SELECT dn.name FROM dowr JOIN dn USING (dow) WHERE dowr.period = p.period AND rk = 2) AS second_dow,
  (SELECT dn.name FROM dowr JOIN dn USING (dow) WHERE dowr.period = p.period AND rk = 7) AS quietest_dow,
  (SELECT h FROM crh WHERE crh.period = p.period AND rk = 1 LIMIT 1) AS crash_peak_hour,
  (SELECT ROUND(100.0 * COUNT(*) FILTER (WHERE h BETWEEN 12 AND 17) / COUNT(*), 1) FROM pe WHERE pe.period = p.period AND src = 'accident') AS crashes_noon_to_6pm_pct
FROM periods p ORDER BY p.lo, p.hi
