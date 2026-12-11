-- (1e, pooled) Does a busy month also mean a congested month? Per calendar month, over the full Waze years 2022-2025:
-- the mean congested-share index (month share / year share) and the mean volume index (month avg daily entries / year
-- avg daily entries), their ranks, and the rank correlation between the two indices across the 48 month-years.
-- Definitions as in 12_congestion_by_month.sql and 03_month_year.sql.
--   high_idx / vol_idx = mean of the yearly indices (1.000 = an average month);  high_rank / vol_rank = 1 = highest
--   spearman_48 = Spearman rank correlation of high index vs volume index over the 48 month-years (same on every row)
WITH ex AS (
  SELECT COUNT(DISTINCT nlex_exit_id)::numeric AS n FROM silver.waze_jam_hourly_exit WHERE on_corridor
), hrs AS (
  SELECT date_day AS d, COUNT(DISTINCT hour_of_day)::numeric AS h FROM silver.waze_jam_hourly_exit GROUP BY 1
), cell AS (
  SELECT date_day AS d, hour_of_day, nlex_exit_id,
         SUM(speed_kmh_wavg * length_m_avg * jam_snapshots) / NULLIF(SUM(length_m_avg * jam_snapshots), 0) AS spd
  FROM silver.waze_jam_hourly_exit
  WHERE on_corridor AND speed_kmh_wavg IS NOT NULL
  GROUP BY 1, 2, 3
), day AS (
  SELECT h.d, x.n * h.h AS slots, COUNT(c.spd) FILTER (WHERE c.spd < 10) AS high_eh
  FROM hrs h CROSS JOIN ex x LEFT JOIN cell c ON c.d = h.d
  WHERE h.h >= 20
  GROUP BY h.d, h.h, x.n
), vol AS (
  SELECT date, SUM(h00+h01+h02+h03+h04+h05+h06+h07+h08+h09+h10+h11+h12+h13+h14+h15+h16+h17+h18+h19+h20+h21+h22+h23)::numeric AS v
  FROM nlex_traffic_volume WHERE type = 'Entries' AND vehicle_class = 'Total' GROUP BY 1
), my AS (
  SELECT y.year, y.month, y.hs / yy.hs AS high_idx, v.av / vy.av AS vol_idx
  FROM (SELECT EXTRACT(year FROM d)::int AS year, EXTRACT(month FROM d)::int AS month, SUM(high_eh) / SUM(slots) AS hs FROM day GROUP BY 1, 2) y
  JOIN (SELECT EXTRACT(year FROM d)::int AS year, SUM(high_eh) / SUM(slots) AS hs FROM day GROUP BY 1) yy USING (year)
  JOIN (SELECT EXTRACT(year FROM date)::int AS year, EXTRACT(month FROM date)::int AS month, AVG(v) AS av FROM vol GROUP BY 1, 2) v USING (year, month)
  JOIN (SELECT EXTRACT(year FROM date)::int AS year, AVG(v) AS av FROM vol GROUP BY 1) vy USING (year)
  WHERE y.year BETWEEN 2022 AND 2025
), rk AS (
  SELECT my.*, RANK() OVER (ORDER BY high_idx) AS rh, RANK() OVER (ORDER BY vol_idx) AS rv FROM my
), sp AS (
  SELECT corr(rh, rv) AS rho, COUNT(*) AS n FROM rk
), pm AS (
  SELECT month, AVG(high_idx) AS high_idx, AVG(vol_idx) AS vol_idx FROM my GROUP BY month
)
SELECT pm.month, to_char(make_date(2000, pm.month, 1), 'Mon') AS mon,
       ROUND(pm.high_idx, 3)::float AS high_idx, RANK() OVER (ORDER BY pm.high_idx DESC)::int AS high_rank,
       ROUND(pm.vol_idx, 3)::float AS vol_idx, RANK() OVER (ORDER BY pm.vol_idx DESC)::int AS vol_rank,
       ROUND(sp.rho::numeric, 3)::float AS spearman_48, sp.n::int AS month_years
FROM pm CROSS JOIN sp
ORDER BY pm.month;
