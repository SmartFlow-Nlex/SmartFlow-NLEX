-- C2 flow diagnostics. Built by Back-End/src/services/incident-exposure.service.ts exposureFlowCheckSql().
WITH 
  win AS (
    SELECT GREATEST(a.lo, t.lo) AS lo, LEAST(a.hi, t.hi) AS hi
      FROM (SELECT min(event_start_date)::date AS lo, max(event_start_date)::date AS hi FROM silver.nlex_accident_events_clean) a,
           (SELECT min(date) AS lo, max(date) AS hi FROM gold.fact_traffic_hourly WHERE total IS NOT NULL) t
  ),
  dirs AS (SELECT * FROM (VALUES ('NB'), ('SB')) AS v(d)),
  anchors AS (SELECT * FROM (VALUES ('balintawak', 12::float8), ('nlexharborlink', 13.63::float8), ('pasodeblasvalenzuela', 15.44::float8), ('meycauayan', 20.21::float8), ('marilao', 23.73::float8), ('cdvpharena', 26.05::float8), ('bocauebarrier', 27.2::float8), ('bocaueinterchange', 27.82::float8), ('tambubong', 28.81::float8), ('tabangguiguinto', 32.69::float8), ('balagtas', 33.09::float8), ('staritaguiguinto', 38.55::float8), ('pulilan', 45.33::float8), ('sansimon', 56.91::float8), ('sanfernando', 65.78::float8), ('mexico', 72.78::float8), ('angeles', 81.15::float8), ('dau', 83.05::float8), ('sctex', 85.23::float8), ('staines', 88.25::float8)) AS a(key, km)),
  paid0 AS (
    SELECT f.date, lower(regexp_replace(f.exit_canonical, '[^A-Za-z0-9]', '', 'g')) AS key, f.direction, f.role, f.toll_system, SUM(f.total)::float8 AS trips
      FROM gold.fact_traffic_hourly f, win
     WHERE f.total IS NOT NULL AND f.date BETWEEN win.lo AND win.hi
     GROUP BY 1, 2, 3, 4, 5
  ),
  open_plaza AS (
    SELECT DISTINCT key FROM paid0 WHERE role = 'Entry' AND toll_system = 'OS' AND key <> 'bocauebarrier'
  ),
  paid AS (
    SELECT p.date, p.key, dd.d,
           SUM(CASE WHEN p.role = 'Entry' THEN p.trips * (CASE WHEN p.direction = dd.d THEN 1.0 ELSE 0.5 END) ELSE 0 END) AS paid_in,
           SUM(CASE WHEN p.role = 'Exit' AND p.key <> 'bocauebarrier'
                    THEN p.trips * (CASE WHEN p.direction = dd.d THEN 1.0 ELSE 0.5 END) ELSE 0 END) AS paid_out
      FROM paid0 p
      JOIN dirs dd ON p.direction = dd.d OR p.direction IS NULL OR p.direction = 'NB/SB'
     GROUP BY 1, 2, 3
  ),
  tick0 AS (
    SELECT o.date, o.entry_canonical AS name, o.direction, SUM(o.total)::float8 AS trips
      FROM gold.fact_traffic_hourly_origin o, win
     WHERE o.total IS NOT NULL AND o.date BETWEEN win.lo AND win.hi AND o.entry_canonical !~* '^no ticket$'
     GROUP BY 1, 2, 3
  ),
  tick AS (
    SELECT t.date,
           CASE WHEN t.name ~* '\((SCTEX|TPLEX)\)|^SFEX\y|^SCTEX$' THEN 'sctex' ELSE lower(regexp_replace(t.name, '[^A-Za-z0-9]', '', 'g')) END AS key,
           dd.d,
           SUM(t.trips * (CASE WHEN t.name ~* '\((SCTEX|TPLEX)\)|^SFEX\y|^SCTEX$' THEN (CASE WHEN dd.d = 'SB' THEN 1.0 ELSE 0 END)
                               WHEN t.direction = dd.d THEN 1.0
                               WHEN t.direction IS NULL OR t.direction = 'NB/SB' THEN 0.5
                               ELSE 0 END)) AS tick_in
      FROM tick0 t CROSS JOIN dirs dd
     GROUP BY 1, 2, 3
  ),
  plaza_day AS (
    SELECT x.date, x.key, dd.d
      FROM (SELECT date, key FROM paid UNION SELECT date, key FROM tick) x CROSS JOIN dirs dd
  ),
  ons AS (
    SELECT k.date, k.key, k.d,
           COALESCE(p.paid_out, 0) AS paid_out,
           CASE WHEN COALESCE(p.paid_in, 0) > 0 THEN p.paid_in ELSE COALESCE(t.tick_in, 0) END AS on_v,
           (COALESCE(p.paid_in, 0) > 0) AS on_paid
      FROM plaza_day k
      LEFT JOIN paid p ON p.date = k.date AND p.key = k.key AND p.d = k.d
      LEFT JOIN tick t ON t.date = k.date AND t.key = k.key AND t.d = k.d
  ),
  moves AS (
    SELECT a.key, a.d,
           SUM(a.on_v) AS on_v,
           SUM(CASE WHEN a.on_paid THEN a.on_v ELSE 0 END) AS on_paid_v,
           SUM(a.paid_out) AS off_paid_v,
           SUM(CASE WHEN a.paid_out > 0 THEN 0
                    WHEN a.key IN (SELECT key FROM open_plaza) OR (a.key = 'sctex' AND a.d = 'NB') THEN COALESCE(b.on_v, 0)
                    ELSE 0 END) AS off_est_v
      FROM ons a
      LEFT JOIN ons b ON b.date = a.date AND b.key = a.key AND b.d <> a.d
     GROUP BY 1, 2
  ),
  bar AS (
    SELECT (SELECT COALESCE(SUM(trips), 0) FROM paid0 WHERE key = 'bocauebarrier' AND role = 'Exit' AND direction = 'SB') AS b,
           (SELECT km FROM anchors WHERE key = 'bocauebarrier') AS km
  ),
  sb_north AS (
    SELECT COALESCE(SUM(m.on_v), 0) AS starts, COALESCE(SUM(m.off_paid_v + m.off_est_v), 0) AS leaves
      FROM moves m JOIN anchors an ON an.key = m.key, bar
     WHERE m.d = 'SB' AND an.km > bar.km
  ),
  scale AS (
    SELECT CASE WHEN bar.b > 0 AND sb_north.starts > 0 THEN (bar.b + sb_north.leaves) / sb_north.starts ELSE 1.0 END AS s,
           bar.b AS barrier_count
      FROM bar, sb_north
  ),
  pos AS (
    SELECT m.d, an.km,
           SUM(m.on_v - m.off_paid_v - m.off_est_v) AS net_raw,
           SUM((CASE WHEN m.d = 'SB' AND an.km > bar.km THEN scale.s ELSE 1.0 END) * m.on_v - m.off_paid_v - m.off_est_v) AS net
      FROM moves m JOIN anchors an ON an.key = m.key, bar, scale
     GROUP BY 1, 2
  ),
  pieces AS (
    SELECT km AS lo, lead(km) OVER (ORDER BY km) AS hi FROM (SELECT DISTINCT km FROM anchors) x
  ),
  flow AS (
    SELECT dd.d, pc.lo, pc.hi,
           CASE WHEN dd.d = 'NB' THEN (SELECT COALESCE(SUM(net), 0) FROM pos WHERE pos.d = 'NB' AND pos.km <= pc.lo)
                WHEN bar.b <= 0 THEN (SELECT COALESCE(SUM(net_raw), 0) FROM pos WHERE pos.d = 'SB' AND pos.km >= pc.hi)
                WHEN pc.lo >= bar.km THEN (SELECT COALESCE(SUM(net), 0) FROM pos WHERE pos.d = 'SB' AND pos.km >= pc.hi)
                ELSE bar.b + (SELECT COALESCE(SUM(net), 0) FROM pos WHERE pos.d = 'SB' AND pos.km >= pc.hi AND pos.km <= bar.km) END AS veh,
           CASE WHEN dd.d = 'NB' THEN (SELECT COALESCE(SUM(net_raw), 0) FROM pos WHERE pos.d = 'NB' AND pos.km <= pc.lo)
                ELSE (SELECT COALESCE(SUM(net_raw), 0) FROM pos WHERE pos.d = 'SB' AND pos.km >= pc.hi) END AS veh_unanchored
      FROM pieces pc CROSS JOIN dirs dd, bar
     WHERE pc.hi IS NOT NULL
  )
SELECT 'piece' AS kind, f.d AS direction, f.lo AS km_from, f.hi AS km_to, NULL::text AS plaza,
       ROUND(f.veh::numeric, 0)::float8 AS vehicles,
       ROUND(f.veh_unanchored::numeric, 0)::float8 AS vehicles_unanchored,
       NULL::float8 AS joins, NULL::float8 AS joins_paid,
       NULL::float8 AS leaves_paid, NULL::float8 AS leaves_estimated,
       ROUND((f.veh / NULLIF((SELECT hi - lo + 1 FROM win), 0))::numeric, 0)::float8 AS vehicles_per_day,
       NULL::float8 AS sb_start_scale, NULL::float8 AS barrier_sb_count,
       (SELECT lo FROM win)::text AS window_from, (SELECT hi FROM win)::text AS window_to
  FROM flow f
UNION ALL
SELECT 'plaza', m.d, an.km, NULL, m.key,
       NULL, NULL, ROUND(m.on_v::numeric, 0)::float8, ROUND(m.on_paid_v::numeric, 0)::float8,
       ROUND(m.off_paid_v::numeric, 0)::float8, ROUND(m.off_est_v::numeric, 0)::float8, NULL, NULL, NULL,
       (SELECT lo FROM win)::text, (SELECT hi FROM win)::text
  FROM moves m LEFT JOIN anchors an ON an.key = m.key
UNION ALL
SELECT 'scale', 'SB', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
       ROUND(s::numeric, 4)::float8, ROUND(barrier_count::numeric, 0)::float8,
       (SELECT lo FROM win)::text, (SELECT hi FROM win)::text
  FROM scale
 ORDER BY 1, 2, 3
