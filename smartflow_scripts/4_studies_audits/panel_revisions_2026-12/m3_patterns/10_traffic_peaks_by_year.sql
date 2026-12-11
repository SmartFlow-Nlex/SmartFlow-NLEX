-- M3: hour-of-day and day-of-week traffic peaks, per year.
-- Reproduces the Traffic page heatmap (traffic.service.ts hourDow: corridor entries per date-hour from
-- nlex_traffic_volume, type='Entries', vehicle_class='Total'; cell = ROUND(AVG over dates)) and the
-- "Peak Hour (Weekdays)" card (traffic/page.tsx: mean of the Mon-Fri cells of each hour, max hour).
-- Periods: calendar years 2022-2025, 2026 = 1 Jan-24 May (record end), L12 = manuscript window 25 May 2025-24 May 2026.
WITH periods(period, lo, hi) AS (VALUES
  ('2022', DATE '2022-01-01', DATE '2022-12-31'), ('2023', DATE '2023-01-01', DATE '2023-12-31'),
  ('2024', DATE '2024-01-01', DATE '2024-12-31'), ('2025', DATE '2025-01-01', DATE '2025-12-31'),
  ('2026p', DATE '2026-01-01', DATE '2026-05-24'), ('L12', DATE '2025-05-25', DATE '2026-05-24')),
hourly AS (
  SELECT t.date, u.hr - 1 AS hour, SUM(u.v) AS v
  FROM nlex_traffic_volume t,
       LATERAL unnest(ARRAY[h00,h01,h02,h03,h04,h05,h06,h07,h08,h09,h10,h11,h12,h13,h14,h15,h16,h17,h18,h19,h20,h21,h22,h23]) WITH ORDINALITY AS u(v, hr)
  WHERE t.type = 'Entries' AND t.vehicle_class = 'Total'
  GROUP BY 1, 2),
cells AS (
  SELECT p.period, EXTRACT(dow FROM h.date)::int AS dow, h.hour::int AS hour, ROUND(AVG(h.v))::int AS v
  FROM hourly h JOIN periods p ON h.date BETWEEN p.lo AND p.hi GROUP BY 1, 2, 3),
ranked AS (SELECT c.*, RANK() OVER (PARTITION BY period ORDER BY v DESC) AS rk FROM cells c),
wkd AS (SELECT period, hour, AVG(v) AS v, RANK() OVER (PARTITION BY period ORDER BY AVG(v) DESC) AS rk
        FROM cells WHERE dow BETWEEN 1 AND 5 GROUP BY 1, 2),
wke AS (SELECT period, hour, AVG(v) AS v, RANK() OVER (PARTITION BY period ORDER BY AVG(v) DESC) AS rk
        FROM cells WHERE dow IN (0, 6) GROUP BY 1, 2),
daily AS (SELECT date, SUM(v) AS v FROM hourly GROUP BY 1),
dowavg AS (SELECT p.period, EXTRACT(dow FROM d.date)::int AS dow, AVG(d.v) AS v
           FROM daily d JOIN periods p ON d.date BETWEEN p.lo AND p.hi GROUP BY 1, 2),
dowr AS (SELECT period, dow, v, RANK() OVER (PARTITION BY period ORDER BY v DESC) rk FROM dowavg),
dn(dow, name) AS (VALUES (0,'Sun'),(1,'Mon'),(2,'Tue'),(3,'Wed'),(4,'Thu'),(5,'Fri'),(6,'Sat'))
SELECT p.period, p.lo::text AS period_from, p.hi::text AS period_to,
  (SELECT hour FROM wkd WHERE wkd.period = p.period AND rk = 1 LIMIT 1) AS weekday_peak_hour,
  (SELECT ROUND(v) FROM wkd WHERE wkd.period = p.period AND rk = 1 LIMIT 1) AS weekday_peak_vph,
  (SELECT hour FROM wkd WHERE wkd.period = p.period AND rk = 2 LIMIT 1) AS weekday_2nd_hour,
  (SELECT hour FROM wke WHERE wke.period = p.period AND rk = 1 LIMIT 1) AS weekend_peak_hour,
  (SELECT ROUND(v) FROM wke WHERE wke.period = p.period AND rk = 1 LIMIT 1) AS weekend_peak_vph,
  (SELECT dn.name || ' ' || r.hour || ':00' FROM ranked r JOIN dn USING (dow) WHERE r.period = p.period AND rk = 1 LIMIT 1) AS top_cell,
  (SELECT v FROM ranked r WHERE r.period = p.period AND rk = 1 LIMIT 1) AS top_cell_vph,
  (SELECT v FROM ranked r WHERE r.period = p.period AND dow = 5 AND hour = 16) AS fri_16_vph,
  (SELECT rk FROM ranked r WHERE r.period = p.period AND dow = 5 AND hour = 16) AS fri_16_rank_of_168,
  (SELECT dn.name || ' ' || r.hour || ':00' FROM ranked r JOIN dn USING (dow) WHERE r.period = p.period ORDER BY v ASC LIMIT 1) AS quietest_cell,
  (SELECT dn.name FROM dowr JOIN dn USING (dow) WHERE dowr.period = p.period AND rk = 1) AS busiest_dow,
  (SELECT dn.name FROM dowr JOIN dn USING (dow) WHERE dowr.period = p.period AND rk = 2) AS second_dow,
  (SELECT dn.name FROM dowr JOIN dn USING (dow) WHERE dowr.period = p.period AND rk = 7) AS quietest_dow,
  (SELECT ROUND(((MAX(v) FILTER (WHERE dow = 5)) / AVG(v) FILTER (WHERE dow BETWEEN 1 AND 4) - 1)::numeric * 100, 1) FROM dowavg WHERE dowavg.period = p.period) AS fri_vs_mon_thu_pct,
  (SELECT ROUND(((MAX(v) FILTER (WHERE dow = 0)) / MAX(v) FILTER (WHERE dow = 6) - 1)::numeric * 100, 1) FROM dowavg WHERE dowavg.period = p.period) AS sun_vs_sat_pct
FROM periods p ORDER BY p.lo, p.hi
