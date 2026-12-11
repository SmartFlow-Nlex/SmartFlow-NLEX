-- Holiday windows, the days around them, and a like-for-like normal-day baseline.
-- Window definitions (real dates from ph_holidays):
--   Holy Week            = Maundy Thursday (ph_holidays) to Easter Sunday (Maundy Thursday + 3 days)
--   Undas                = 31 Oct - 2 Nov
--   Christmas / New Year = 24 Dec - 1 Jan (labelled with the year of 24 Dec)
--   Long weekend         = any run of 3+ consecutive days off (Saturday, Sunday or a ph_holidays date) holding at
--                          least one holiday and not overlapping the three windows above
-- Phases: 'before' = the 1-3 days before the window (exodus), 'during' = the window, 'after' = the 1-3 days after it
-- (return). Only windows whose before..after span lies wholly inside the toll record are measured.
-- Baseline for each day = MEDIAN of NORMAL days of the same weekday within +/-28 days (at least 3 such days; the
-- mean is kept beside it as a check). The median is used because ph_holidays has no election days or typhoon days
-- (e.g. 12 May 2025 elections, Typhoon Carina 24 Jul 2024, Super Typhoon Uwan 10 Nov 2025), and one such day among
-- the 3-8 baseline days pulls a mean down by several percent. A normal day is
-- not a holiday or the day either side of one, not inside any window or its 3 days either side, and not a verified
-- held Arena show night (silver.arena_events_verified), the same exclusions as the Traffic page's holiday chart.
-- Volume = nlex_traffic_volume, Entries, class Total, all plazas (h00..h23 summed); NB / SB = the rows with that
-- direction (22.9% of entries are at plazas without a direction and are in the total only).
-- Congestion = silver.waze_jam_hourly_exit, on-corridor rows (Jan 2022 - 19 Apr 2026): an exit-hour is congested
-- ("High", the congestion model's label) when its length-weighted jam speed is under 10 km/h; daily share = congested
-- exit-hours / (on-corridor exits x hours collected that day), days with fewer than 20 collected hours left out.
WITH daily AS (
  SELECT date,
         SUM(h00+h01+h02+h03+h04+h05+h06+h07+h08+h09+h10+h11+h12+h13+h14+h15+h16+h17+h18+h19+h20+h21+h22+h23)::numeric AS v,
         SUM(h00+h01+h02+h03+h04+h05+h06+h07+h08+h09+h10+h11+h12+h13+h14+h15+h16+h17+h18+h19+h20+h21+h22+h23) FILTER (WHERE direction = 'NB')::numeric AS nb,
         SUM(h00+h01+h02+h03+h04+h05+h06+h07+h08+h09+h10+h11+h12+h13+h14+h15+h16+h17+h18+h19+h20+h21+h22+h23) FILTER (WHERE direction = 'SB')::numeric AS sb
  FROM nlex_traffic_volume
  WHERE type = 'Entries' AND vehicle_class = 'Total'
  GROUP BY 1
), bounds AS (
  SELECT MIN(date) AS lo, MAX(date) AS hi FROM daily
), hol AS (
  SELECT DISTINCT date_day AS d FROM ph_holidays
), named AS (
  SELECT 'Holy Week'::text AS win, EXTRACT(year FROM date_day)::int AS yr, date_day AS ws, date_day + 3 AS we
  FROM ph_holidays WHERE holiday_name = 'Maundy Thursday'
  UNION ALL
  SELECT 'Undas', y, make_date(y, 10, 31), make_date(y, 11, 2) FROM bounds, generate_series(EXTRACT(year FROM lo)::int - 1, EXTRACT(year FROM hi)::int) y
  UNION ALL
  SELECT 'Christmas / New Year', y, make_date(y, 12, 24), make_date(y + 1, 1, 1) FROM bounds, generate_series(EXTRACT(year FROM lo)::int - 1, EXTRACT(year FROM hi)::int) y
), off AS (
  SELECT g::date AS d, (h.d IS NOT NULL) AS is_hol
  FROM bounds, generate_series(lo - 14, hi + 14, interval '1 day') g
  LEFT JOIN hol h ON h.d = g::date
  WHERE EXTRACT(isodow FROM g) >= 6 OR h.d IS NOT NULL
), runs AS (
  SELECT d, is_hol, d - (ROW_NUMBER() OVER (ORDER BY d))::int AS grp FROM off
), blocks AS (
  SELECT MIN(d) AS ws, MAX(d) AS we FROM runs GROUP BY grp HAVING COUNT(*) >= 3 AND bool_or(is_hol)
), wins AS (
  SELECT win, yr, ws, we FROM named
  UNION ALL
  SELECT 'Long weekend', EXTRACT(year FROM b.ws)::int, b.ws, b.we FROM blocks b
  WHERE NOT EXISTS (SELECT 1 FROM named n WHERE n.ws <= b.we AND n.we >= b.ws)
), wins_in AS (
  SELECT w.* FROM wins w, bounds WHERE w.ws - 3 >= bounds.lo AND w.we + 3 <= bounds.hi
), wz_exits AS (
  SELECT COUNT(DISTINCT nlex_exit_id)::numeric AS n FROM silver.waze_jam_hourly_exit WHERE on_corridor
), wz_hours AS (
  SELECT date_day AS d, COUNT(DISTINCT hour_of_day)::numeric AS hrs FROM silver.waze_jam_hourly_exit GROUP BY 1
), wz_cell AS (
  SELECT date_day AS d, hour_of_day, nlex_exit_id,
         SUM(speed_kmh_wavg * length_m_avg * jam_snapshots) / NULLIF(SUM(length_m_avg * jam_snapshots), 0) AS spd
  FROM silver.waze_jam_hourly_exit
  WHERE on_corridor AND speed_kmh_wavg IS NOT NULL
  GROUP BY 1, 2, 3
), wz_day AS (
  SELECT h.d, COUNT(c.spd) FILTER (WHERE c.spd < 10) / (x.n * h.hrs) AS high_share
  FROM wz_hours h CROSS JOIN wz_exits x LEFT JOIN wz_cell c ON c.d = h.d
  WHERE h.hrs >= 20
  GROUP BY h.d, h.hrs, x.n
), day_all AS (
  SELECT d.date, d.v, d.nb, d.sb, z.high_share FROM daily d LEFT JOIN wz_day z ON z.d = d.date
), clean AS (
  SELECT a.* FROM day_all a
  WHERE NOT EXISTS (SELECT 1 FROM wins w WHERE a.date BETWEEN w.ws - 3 AND w.we + 3)
    AND NOT EXISTS (SELECT 1 FROM hol h WHERE h.d BETWEEN a.date - 1 AND a.date + 1)
    AND NOT EXISTS (SELECT 1 FROM silver.arena_events_verified e WHERE e.show_date = a.date AND e.status = 'held')
), wdays AS (
  SELECT w.win, w.yr, w.ws, w.we, g::date AS d,
         CASE WHEN g::date < w.ws THEN 'before' WHEN g::date > w.we THEN 'after' ELSE 'during' END AS phase,
         CASE WHEN g::date < w.ws THEN g::date - w.ws WHEN g::date > w.we THEN g::date - w.we ELSE g::date - w.ws END AS offs
  FROM wins_in w, generate_series(w.ws - 3, w.we + 3, interval '1 day') g
), scored AS (
  SELECT wd.*, a.v, a.nb, a.sb, a.high_share,
         EXISTS (SELECT 1 FROM hol h WHERE h.d = wd.d) AS is_holiday,
         b.bv, b.bv_mean, b.bn, b.bnb, b.bsb, b.bhigh, b.bhn
  FROM wdays wd
  JOIN day_all a ON a.date = wd.d
  CROSS JOIN LATERAL (
    SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY c.v)::numeric AS bv,
           AVG(c.v) AS bv_mean,
           COUNT(*) AS bn,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY c.nb)::numeric AS bnb,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY c.sb)::numeric AS bsb,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY c.high_share)::numeric AS bhigh,
           COUNT(c.high_share) AS bhn
    FROM clean c
    WHERE EXTRACT(isodow FROM c.date) = EXTRACT(isodow FROM wd.d)
      AND c.date BETWEEN wd.d - 28 AND wd.d + 28
  ) b
  WHERE b.bn >= 3
)
-- (1c, per year) One row per (window, year, phase). Long weekends are pooled within the year.
--   windows   = window occurrences measured;  days = window-days with a baseline (>= 3 normal days)
--   avg_entries / avg_baseline = mean daily entries on those days / mean of their same-weekday baselines (veh/day)
--   pct_vs_normal = avg_entries / avg_baseline - 1 (%); pct_vs_normal_mean = the same against mean baselines (check)
--   nb_pct / sb_pct = the same for northbound / southbound entries
--   high_share_pct / base_high_share_pct / high_diff_pts = congested share of on-corridor exit-hours on those days,
--   on their normal days, and the difference in points; jam_days = days with Waze data and a Waze baseline
SELECT win, yr, phase,
       COUNT(DISTINCT ws)::int AS windows, COUNT(*)::int AS days,
       ROUND(AVG(v))::bigint AS avg_entries, ROUND(AVG(bv))::bigint AS avg_baseline,
       ROUND((SUM(v) / SUM(bv) - 1) * 100, 1)::float AS pct_vs_normal,
       ROUND((SUM(v) / SUM(bv_mean) - 1) * 100, 1)::float AS pct_vs_normal_mean,
       ROUND((SUM(nb) / NULLIF(SUM(bnb), 0) - 1) * 100, 1)::float AS nb_pct,
       ROUND((SUM(sb) / NULLIF(SUM(bsb), 0) - 1) * 100, 1)::float AS sb_pct,
       COUNT(*) FILTER (WHERE high_share IS NOT NULL AND bhn >= 3)::int AS jam_days,
       ROUND(AVG(high_share) FILTER (WHERE high_share IS NOT NULL AND bhn >= 3) * 100, 1)::float AS high_share_pct,
       ROUND(AVG(bhigh) FILTER (WHERE high_share IS NOT NULL AND bhn >= 3) * 100, 1)::float AS base_high_share_pct,
       ROUND((AVG(high_share - bhigh) FILTER (WHERE high_share IS NOT NULL AND bhn >= 3)) * 100, 1)::float AS high_diff_pts
FROM scored
GROUP BY win, yr, phase
ORDER BY win, yr, CASE phase WHEN 'before' THEN 1 WHEN 'during' THEN 2 ELSE 3 END;
