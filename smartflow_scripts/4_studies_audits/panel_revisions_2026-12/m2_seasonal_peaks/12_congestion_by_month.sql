-- (1e) Congestion by calendar month for each year, from the Waze history (silver.waze_jam_hourly_exit, on-corridor
-- rows, 1 Jan 2022 - 19 Apr 2026, already on Manila time), set beside the month's traffic volume.
-- An exit-hour is congested ("High", the congestion model's label: length-weighted jam speed under 10 km/h) or slow
-- or worse (under 20 km/h, "Med" or "High"). Share = such exit-hours / (on-corridor exits x hours collected), over the
-- days with at least 20 collected hours (07a_waze_coverage.sql: partial days cluster in Jul-Dec 2025).
--   jam_days         = days counted;  high_share_pct / slow_share_pct = the two shares (%)
--   high_rank_in_year = 1 = the month with the largest congested share that year
--   high_index_vs_year = month share / the year's share over its counted days (1.000 = an average month)
--   avg_daily_entries / vol_rank_in_year = the month's average daily entries (all days, 03_month_year.sql rule) and its rank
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
  SELECT h.d, x.n * h.h AS slots,
         COUNT(c.spd) FILTER (WHERE c.spd < 10) AS high_eh,
         COUNT(c.spd) FILTER (WHERE c.spd < 20) AS slow_eh
  FROM hrs h CROSS JOIN ex x LEFT JOIN cell c ON c.d = h.d
  WHERE h.h >= 20
  GROUP BY h.d, h.h, x.n
), vol AS (
  SELECT date, SUM(h00+h01+h02+h03+h04+h05+h06+h07+h08+h09+h10+h11+h12+h13+h14+h15+h16+h17+h18+h19+h20+h21+h22+h23)::numeric AS v
  FROM nlex_traffic_volume WHERE type = 'Entries' AND vehicle_class = 'Total' GROUP BY 1
), mv AS (
  SELECT EXTRACT(year FROM date)::int AS year, EXTRACT(month FROM date)::int AS month, AVG(v) AS avg_v
  FROM vol GROUP BY 1, 2
), mj AS (
  SELECT EXTRACT(year FROM d)::int AS year, EXTRACT(month FROM d)::int AS month, COUNT(*) AS jam_days,
         SUM(high_eh) / SUM(slots) AS high_share, SUM(slow_eh) / SUM(slots) AS slow_share
  FROM day GROUP BY 1, 2
), yj AS (
  SELECT EXTRACT(year FROM d)::int AS year, SUM(high_eh) / SUM(slots) AS y_high FROM day GROUP BY 1
)
SELECT mj.year, mj.month, to_char(make_date(mj.year, mj.month, 1), 'Mon') AS mon, mj.jam_days::int,
       ROUND(mj.high_share * 100, 1)::float AS high_share_pct,
       ROUND(mj.slow_share * 100, 1)::float AS slow_share_pct,
       RANK() OVER (PARTITION BY mj.year ORDER BY mj.high_share DESC)::int AS high_rank_in_year,
       ROUND(mj.high_share / yj.y_high, 3)::float AS high_index_vs_year,
       ROUND(mv.avg_v)::bigint AS avg_daily_entries,
       RANK() OVER (PARTITION BY mj.year ORDER BY mv.avg_v DESC)::int AS vol_rank_in_year
FROM mj JOIN yj USING (year) JOIN mv USING (year, month)
ORDER BY mj.year, mj.month;
