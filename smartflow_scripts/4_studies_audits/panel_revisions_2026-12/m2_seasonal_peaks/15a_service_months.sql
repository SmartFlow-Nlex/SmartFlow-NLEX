-- The dashboard endpoint's own query (GET /api/traffic/seasonal-peaks, Back-End/src/services/seasonal-peaks.service.ts),
-- written out verbatim so it can be run through the read-only runner: month x year (SEASONAL_MONTHS_SQL).
WITH daily AS (
    SELECT date, SUM(h00+h01+h02+h03+h04+h05+h06+h07+h08+h09+h10+h11+h12+h13+h14+h15+h16+h17+h18+h19+h20+h21+h22+h23)::numeric AS v
    FROM nlex_traffic_volume
    WHERE type = 'Entries' AND vehicle_class = 'Total'
    GROUP BY 1
  ), m AS (
    SELECT EXTRACT(year FROM date)::int AS year, EXTRACT(month FROM date)::int AS month,
           COUNT(*)::int AS days, SUM(v) AS total, AVG(v) AS avg_daily
    FROM daily GROUP BY 1, 2
  ), y AS (
    SELECT EXTRACT(year FROM date)::int AS year, AVG(v) AS year_avg, COUNT(*)::int AS year_days FROM daily GROUP BY 1
  )
  SELECT m.year, m.month, m.days, m.total::float8 AS total, m.avg_daily::float8 AS avg_daily,
         y.year_avg::float8 AS year_avg, y.year_days,
         (SELECT MIN(date) FROM daily)::text AS record_from, (SELECT MAX(date) FROM daily)::text AS record_to
  FROM m JOIN y USING (year)
  ORDER BY m.year, m.month;
