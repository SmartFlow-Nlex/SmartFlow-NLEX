-- (1a) Average daily vehicle entries by calendar month for each year, 1 Jan 2022 - 24 May 2026.
-- Source: nlex_traffic_volume (the Traffic page's serving view), type 'Entries', class 'Total', all 19 plazas,
-- h00..h23 summed per day. One row per (year, month).
--   avg_daily      = month total / days in the record that month (veh/day)
--   rank_in_year   = 1 = busiest month of that year by avg_daily (2026 holds only Jan - 24 May)
--   index_vs_year  = avg_daily / that year's avg daily (1.000 = an average month of that year)
--   year_avg_daily = the year's avg daily entries (all its days in the record)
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
  SELECT EXTRACT(year FROM date)::int AS year, AVG(v) AS year_avg FROM daily GROUP BY 1
)
SELECT m.year, m.month, to_char(make_date(m.year, m.month, 1), 'Mon') AS mon, m.days,
       m.total::bigint AS total_entries,
       ROUND(m.avg_daily)::bigint AS avg_daily,
       RANK() OVER (PARTITION BY m.year ORDER BY m.avg_daily DESC)::int AS rank_in_year,
       ROUND(m.avg_daily / y.year_avg, 3)::float AS index_vs_year,
       ROUND(y.year_avg)::bigint AS year_avg_daily
FROM m JOIN y USING (year)
ORDER BY m.year, m.month;
