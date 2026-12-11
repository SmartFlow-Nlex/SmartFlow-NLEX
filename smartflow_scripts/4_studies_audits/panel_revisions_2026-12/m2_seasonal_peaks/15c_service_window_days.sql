-- The dashboard endpoint's own query (GET /api/traffic/seasonal-peaks, Back-End/src/services/seasonal-peaks.service.ts),
-- written out verbatim so it can be run through the read-only runner: holiday-window days (holidayWindowDaysSql(true)).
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
    SELECT 'Undas', y, make_date(y, 10, 31), make_date(y, 11, 2)
    FROM bounds, generate_series(EXTRACT(year FROM lo)::int - 1, EXTRACT(year FROM hi)::int) y
    UNION ALL
    SELECT 'Christmas / New Year', y, make_date(y, 12, 24), make_date(y + 1, 1, 1)
    FROM bounds, generate_series(EXTRACT(year FROM lo)::int - 1, EXTRACT(year FROM hi)::int) y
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
           b.bv, b.bn, b.bnb, b.bsb, b.bhigh, b.bhn
    FROM wdays wd
    JOIN day_all a ON a.date = wd.d
    CROSS JOIN LATERAL (
      SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY c.v)::numeric AS bv,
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
  SELECT win, yr, ws::text AS ws, we::text AS we, d::text AS d, phase, offs, is_holiday,
         v::float8 AS v, bv::float8 AS bv, nb::float8 AS nb, bnb::float8 AS bnb, sb::float8 AS sb, bsb::float8 AS bsb,
         high_share::float8 AS high_share, bhigh::float8 AS bhigh, bhn::int AS bhn, bn::int AS bn,
         (SELECT MIN(d) FROM wz_day)::text AS jam_from, (SELECT MAX(d) FROM wz_day)::text AS jam_to
  FROM scored
  ORDER BY ws, d;
