-- C3 crashes by prior-hour traffic state. Built by Back-End/src/services/incident-exposure.service.ts trafficStateSql().
WITH anchors AS (SELECT * FROM (VALUES ('balintawak', 12::float8), ('nlexharborlink', 13.63::float8), ('pasodeblasvalenzuela', 15.44::float8), ('meycauayan', 20.21::float8), ('marilao', 23.73::float8), ('cdvpharena', 26.05::float8), ('bocauebarrier', 27.2::float8), ('bocaueinterchange', 27.82::float8), ('tambubong', 28.81::float8), ('tabangguiguinto', 32.69::float8), ('balagtas', 33.09::float8), ('staritaguiguinto', 38.55::float8), ('pulilan', 45.33::float8), ('sansimon', 56.91::float8), ('sanfernando', 65.78::float8), ('mexico', 72.78::float8), ('angeles', 81.15::float8), ('dau', 83.05::float8), ('sctex', 85.23::float8), ('staines', 88.25::float8)) AS a(key, km)),
  ex AS (
    SELECT x.id AS exit_id, x.exit_name, an.km
      FROM bronze.nlex_exits x JOIN anchors an ON an.key = lower(regexp_replace(x.exit_name, '[^A-Za-z0-9]', '', 'g'))
  ),
  collected AS (SELECT DISTINCT date_day FROM silver.waze_jam_hourly_exit),
  wwin AS (SELECT min(date_day) AS lo, max(date_day) AS hi, COUNT(*) AS days FROM collected),
  cell AS (
    SELECT h.date_day, h.hour_of_day::int AS hr, h.nlex_exit_id AS exit_id,
           SUM(h.speed_kmh_wavg * h.length_m_avg * h.jam_snapshots) / NULLIF(SUM(h.length_m_avg * h.jam_snapshots), 0) AS spd
      FROM silver.waze_jam_hourly_exit h
     WHERE h.speed_kmh_wavg IS NOT NULL AND h.on_corridor
     GROUP BY 1, 2, 3
  ),
  state AS (
    SELECT (c.date_day + make_interval(hours => g.hr)) AS ts, ex.exit_id, g.hr,
           CASE WHEN cl.spd IS NULL THEN 'noJam' WHEN cl.spd < 10 THEN 'congested' WHEN cl.spd < 20 THEN 'slow' ELSE 'freeJam' END AS st
      FROM collected c
      CROSS JOIN generate_series(0, 23) AS g(hr)
      CROSS JOIN ex
      LEFT JOIN cell cl ON cl.exit_id = ex.exit_id AND cl.date_day = c.date_day AND cl.hr = g.hr
  ),
  expo AS (
    SELECT st, CASE WHEN (((hr + 1) % 24) >= 21 OR ((hr + 1) % 24) < 6) THEN 'night' ELSE 'day' END AS period, COUNT(*) AS hours
      FROM state GROUP BY 1, 2
  ),
  acc AS (
    SELECT e.event_start_date AS t, e.direction AS d,
           CASE WHEN e.type_of_event IN ('Rear End') THEN 'rearEnd' WHEN e.type_of_event IN ('Side Swipe') THEN 'sideSwipe' WHEN e.type_of_event IN ('Multiple Collision') THEN 'multiple' WHEN e.type_of_event IN ('Self Accident') THEN 'selfAccident' WHEN e.type_of_event IN ('Hit Toll Plaza Equipment') THEN 'plazaEquipment' ELSE 'other' END AS ctype, CASE WHEN COALESCE(e.number_of_fatality, 0) > 0 THEN 'fatal'
                           WHEN COALESCE(e.number_of_injured, 0) > 0 THEN 'injury' ELSE 'pdo' END AS sev,
           (SELECT ex.exit_id FROM ex ORDER BY abs(ex.km - (e.corridor_km + 12)), ex.km LIMIT 1) AS exit_id
      FROM silver.nlex_accident_events_clean e, wwin
     WHERE e.direction IN ('NB', 'SB')
       AND e.corridor_km IS NOT NULL
       AND (CASE WHEN ((e.corridor_km + 12)) <= 12 THEN 12 + (((e.corridor_km + 12)) - 12) WHEN ((e.corridor_km + 12)) <= 13.63 THEN 12 + (((e.corridor_km + 12)) - 12) / 1.6300000000000008 * 1 WHEN ((e.corridor_km + 12)) <= 15.44 THEN 13 + (((e.corridor_km + 12)) - 13.63) / 1.8099999999999987 * 2 WHEN ((e.corridor_km + 12)) <= 20.21 THEN 15 + (((e.corridor_km + 12)) - 15.44) / 4.770000000000001 * 5 WHEN ((e.corridor_km + 12)) <= 23.73 THEN 20 + (((e.corridor_km + 12)) - 20.21) / 3.5199999999999996 * 3 WHEN ((e.corridor_km + 12)) <= 26.05 THEN 23 + (((e.corridor_km + 12)) - 23.73) / 2.3200000000000003 * 3 WHEN ((e.corridor_km + 12)) <= 27.2 THEN 26 + (((e.corridor_km + 12)) - 26.05) / 1.1499999999999986 * 1 WHEN ((e.corridor_km + 12)) <= 27.82 THEN 27 + (((e.corridor_km + 12)) - 27.2) / 0.620000000000001 * 0 WHEN ((e.corridor_km + 12)) <= 28.81 THEN 27 + (((e.corridor_km + 12)) - 27.82) / 0.9899999999999984 * 1 WHEN ((e.corridor_km + 12)) <= 32.69 THEN 28 + (((e.corridor_km + 12)) - 28.81) / 3.879999999999999 * 4 WHEN ((e.corridor_km + 12)) <= 33.09 THEN 32 + (((e.corridor_km + 12)) - 32.69) / 0.4000000000000057 * 2 WHEN ((e.corridor_km + 12)) <= 38.55 THEN 34 + (((e.corridor_km + 12)) - 33.09) / 5.459999999999994 * 4 WHEN ((e.corridor_km + 12)) <= 45.33 THEN 38 + (((e.corridor_km + 12)) - 38.55) / 6.780000000000001 * 7 WHEN ((e.corridor_km + 12)) <= 56.91 THEN 45 + (((e.corridor_km + 12)) - 45.33) / 11.579999999999998 * 11 WHEN ((e.corridor_km + 12)) <= 65.78 THEN 56 + (((e.corridor_km + 12)) - 56.91) / 8.870000000000005 * 9 WHEN ((e.corridor_km + 12)) <= 72.78 THEN 65 + (((e.corridor_km + 12)) - 65.78) / 7 * 7 WHEN ((e.corridor_km + 12)) <= 81.15 THEN 72 + (((e.corridor_km + 12)) - 72.78) / 8.370000000000005 * 9 WHEN ((e.corridor_km + 12)) <= 83.05 THEN 81 + (((e.corridor_km + 12)) - 81.15) / 1.8999999999999915 * 2 WHEN ((e.corridor_km + 12)) <= 85.23 THEN 83 + (((e.corridor_km + 12)) - 83.05) / 2.180000000000007 * 2 WHEN ((e.corridor_km + 12)) <= 88.25 THEN 85 + (((e.corridor_km + 12)) - 85.23) / 3.019999999999996 * 2 ELSE 87 + (((e.corridor_km + 12)) - 88.25) END) >= 12
       AND e.event_start_date >= wwin.lo::timestamp + interval '1 hour'
       AND e.event_start_date < (wwin.hi + 1)::timestamp + interval '1 hour'
  ),
  hit AS (
    SELECT a.*, s.st,
           CASE WHEN (EXTRACT(hour FROM a.t) >= 21 OR EXTRACT(hour FROM a.t) < 6) THEN 'night' ELSE 'day' END AS period
      FROM acc a
      LEFT JOIN state s ON s.exit_id = a.exit_id AND s.ts = date_trunc('hour', a.t) - interval '1 hour'
  ),
  crash AS (
    SELECT st, period, COUNT(*) AS crashes,
           COUNT(*) FILTER (WHERE d = 'NB') AS nb, COUNT(*) FILTER (WHERE d = 'SB') AS sb,
           COUNT(*) FILTER (WHERE ctype = 'rearEnd') AS type_rearend,
           COUNT(*) FILTER (WHERE ctype = 'sideSwipe') AS type_sideswipe,
           COUNT(*) FILTER (WHERE ctype = 'multiple') AS type_multiple,
           COUNT(*) FILTER (WHERE ctype = 'selfAccident') AS type_selfaccident,
           COUNT(*) FILTER (WHERE ctype = 'plazaEquipment') AS type_plazaequipment,
           COUNT(*) FILTER (WHERE ctype = 'other') AS type_other,
           COUNT(*) FILTER (WHERE sev = 'pdo') AS sev_pdo,
           COUNT(*) FILTER (WHERE sev = 'injury') AS sev_injury,
           COUNT(*) FILTER (WHERE sev = 'fatal') AS sev_fatal
      FROM hit WHERE st IS NOT NULL GROUP BY 1, 2
  ),
  grid AS (
    SELECT s.st, p.period FROM (VALUES ('congested'), ('slow'), ('freeJam'), ('noJam')) AS s(st)
    CROSS JOIN (VALUES ('day'), ('night')) AS p(period)
  )
SELECT g.st AS state, g.period,
       (SELECT lo FROM wwin)::text AS window_from, (SELECT hi FROM wwin)::text AS window_to,
       (SELECT days FROM wwin)::int AS collected_days,
       (SELECT COUNT(*) FROM ex)::int AS exits,
       COALESCE(x.hours, 0)::bigint AS exposure_hours,
       COALESCE(c.crashes, 0)::int AS crashes,
       COALESCE(c.nb, 0)::int AS nb, COALESCE(c.sb, 0)::int AS sb,
       COALESCE(c.type_rearend, 0)::int AS type_rearend, COALESCE(c.type_sideswipe, 0)::int AS type_sideswipe, COALESCE(c.type_multiple, 0)::int AS type_multiple, COALESCE(c.type_selfaccident, 0)::int AS type_selfaccident, COALESCE(c.type_plazaequipment, 0)::int AS type_plazaequipment, COALESCE(c.type_other, 0)::int AS type_other,
       COALESCE(c.sev_pdo, 0)::int AS sev_pdo, COALESCE(c.sev_injury, 0)::int AS sev_injury, COALESCE(c.sev_fatal, 0)::int AS sev_fatal,
       (SELECT COUNT(*) FROM acc)::int AS accidents_in_window,
       (SELECT COUNT(*) FROM hit WHERE st IS NULL)::int AS accidents_prior_hour_uncollected
  FROM grid g
  LEFT JOIN expo x ON x.st = g.st AND x.period = g.period
  LEFT JOIN crash c ON c.st = g.st AND c.period = g.period
 ORDER BY CASE g.st WHEN 'congested' THEN 0 WHEN 'slow' THEN 1 WHEN 'freeJam' THEN 2 ELSE 3 END, g.period
