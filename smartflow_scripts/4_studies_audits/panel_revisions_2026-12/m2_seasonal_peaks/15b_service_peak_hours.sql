-- The dashboard endpoint's own query (GET /api/traffic/seasonal-peaks, Back-End/src/services/seasonal-peaks.service.ts),
-- written out verbatim so it can be run through the read-only runner: peak hour by year (PEAK_HOURS_SQL; year 0 = whole record).
WITH hourly AS (
    SELECT t.date, u.hr - 1 AS hour, SUM(u.v)::numeric AS v
    FROM nlex_traffic_volume t,
         LATERAL unnest(ARRAY[h00,h01,h02,h03,h04,h05,h06,h07,h08,h09,h10,h11,h12,h13,h14,h15,h16,h17,h18,h19,h20,h21,h22,h23]) WITH ORDINALITY AS u(v, hr)
    WHERE t.type = 'Entries' AND t.vehicle_class = 'Total'
    GROUP BY 1, 2
  ), scoped AS (
    SELECT 0 AS year, date, EXTRACT(isodow FROM date)::int AS dow, hour, v FROM hourly
    UNION ALL
    SELECT EXTRACT(year FROM date)::int, date, EXTRACT(isodow FROM date)::int, hour, v FROM hourly
  ), cells AS (
    SELECT year, 'weekdays'::text AS grp, NULL::int AS dow, hour, AVG(v) AS avg_v, COUNT(*) AS days
    FROM scoped WHERE dow <= 5 GROUP BY year, hour
    UNION ALL
    SELECT year, 'weekends', NULL, hour, AVG(v), COUNT(*) FROM scoped WHERE dow >= 6 GROUP BY year, hour
    UNION ALL
    SELECT year, 'friday', 5, hour, AVG(v), COUNT(*) FROM scoped WHERE dow = 5 GROUP BY year, hour
    UNION ALL
    SELECT year, 'cell', dow, hour, AVG(v), COUNT(*) FROM scoped GROUP BY year, dow, hour
  )
  SELECT DISTINCT ON (year, grp) year, grp, dow, hour, avg_v::float8 AS avg_v, days::int AS days
  FROM cells
  ORDER BY year, grp, avg_v DESC;
