-- C2 crash exposure rates. Built by Back-End/src/services/incident-exposure.service.ts exposureRatesSql().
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
  ),
  bins AS (SELECT * FROM (VALUES (12, 12.0000::float8, 15.4400::float8, 'South'), (15, 15.4400::float8, 20.2100::float8, 'South'), (20, 20.2100::float8, 25.2767::float8, 'South'), (25, 25.2767::float8, 30.7500::float8, 'South'), (30, 30.7500::float8, 34.4550::float8, 'Middle'), (35, 34.4550::float8, 40.4871::float8, 'Middle'), (40, 40.4871::float8, 45.3300::float8, 'Middle'), (45, 45.3300::float8, 50.5936::float8, 'Middle'), (50, 50.5936::float8, 55.8573::float8, 'Middle'), (55, 55.8573::float8, 60.8522::float8, 'Middle'), (60, 60.8522::float8, 65.7800::float8, 'Middle'), (65, 65.7800::float8, 70.7800::float8, 'North'), (70, 70.7800::float8, 75.5700::float8, 'North'), (75, 75.5700::float8, 80.2200::float8, 'North'), (80, 80.2200::float8, 85.2300::float8, 'North'), (85, 85.2300::float8, 88.2500::float8, 'North')) AS b(bin, lo_km, hi_km, section)),
  seg AS (
    SELECT b.bin, f.d,
           SUM(GREATEST(f.veh, 0) * GREATEST(0, LEAST(f.hi, b.hi_km) - GREATEST(f.lo, b.lo_km))) AS vkm,
           MIN(f.veh) AS min_flow
      FROM bins b JOIN flow f ON f.lo < b.hi_km AND f.hi > b.lo_km
     GROUP BY 1, 2
  ),
  ramps AS (
    SELECT b.bin, dd.d,
           SUM(CASE WHEN an.key = 'bocauebarrier' THEN 0
                    WHEN dd.d = 'NB' THEN COALESCE(r.nb_entry::int, 0) + COALESCE(r.nb_exit::int, 0)
                    ELSE COALESCE(r.sb_entry::int, 0) + COALESCE(r.sb_exit::int, 0) END) AS ramps,
           COUNT(*) FILTER (WHERE an.key <> 'bocauebarrier') AS interchanges,
           COUNT(*) FILTER (WHERE an.key = 'bocauebarrier') AS toll_barriers
      FROM bins b
      JOIN anchors an ON an.km >= b.lo_km AND (an.km < b.hi_km OR (b.bin = 85 AND an.km <= b.hi_km))
      CROSS JOIN dirs dd
      LEFT JOIN silver.nlex_exit_reference r ON lower(regexp_replace(r.exit_name, '[^A-Za-z0-9]', '', 'g')) = an.key
     GROUP BY 1, 2
  ),
  acc AS (
    SELECT GREATEST(FLOOR((CASE WHEN ((e.corridor_km + 12)) <= 12 THEN 12 + (((e.corridor_km + 12)) - 12) WHEN ((e.corridor_km + 12)) <= 13.63 THEN 12 + (((e.corridor_km + 12)) - 12) / 1.6300000000000008 * 1 WHEN ((e.corridor_km + 12)) <= 15.44 THEN 13 + (((e.corridor_km + 12)) - 13.63) / 1.8099999999999987 * 2 WHEN ((e.corridor_km + 12)) <= 20.21 THEN 15 + (((e.corridor_km + 12)) - 15.44) / 4.770000000000001 * 5 WHEN ((e.corridor_km + 12)) <= 23.73 THEN 20 + (((e.corridor_km + 12)) - 20.21) / 3.5199999999999996 * 3 WHEN ((e.corridor_km + 12)) <= 26.05 THEN 23 + (((e.corridor_km + 12)) - 23.73) / 2.3200000000000003 * 3 WHEN ((e.corridor_km + 12)) <= 27.2 THEN 26 + (((e.corridor_km + 12)) - 26.05) / 1.1499999999999986 * 1 WHEN ((e.corridor_km + 12)) <= 27.82 THEN 27 + (((e.corridor_km + 12)) - 27.2) / 0.620000000000001 * 0 WHEN ((e.corridor_km + 12)) <= 28.81 THEN 27 + (((e.corridor_km + 12)) - 27.82) / 0.9899999999999984 * 1 WHEN ((e.corridor_km + 12)) <= 32.69 THEN 28 + (((e.corridor_km + 12)) - 28.81) / 3.879999999999999 * 4 WHEN ((e.corridor_km + 12)) <= 33.09 THEN 32 + (((e.corridor_km + 12)) - 32.69) / 0.4000000000000057 * 2 WHEN ((e.corridor_km + 12)) <= 38.55 THEN 34 + (((e.corridor_km + 12)) - 33.09) / 5.459999999999994 * 4 WHEN ((e.corridor_km + 12)) <= 45.33 THEN 38 + (((e.corridor_km + 12)) - 38.55) / 6.780000000000001 * 7 WHEN ((e.corridor_km + 12)) <= 56.91 THEN 45 + (((e.corridor_km + 12)) - 45.33) / 11.579999999999998 * 11 WHEN ((e.corridor_km + 12)) <= 65.78 THEN 56 + (((e.corridor_km + 12)) - 56.91) / 8.870000000000005 * 9 WHEN ((e.corridor_km + 12)) <= 72.78 THEN 65 + (((e.corridor_km + 12)) - 65.78) / 7 * 7 WHEN ((e.corridor_km + 12)) <= 81.15 THEN 72 + (((e.corridor_km + 12)) - 72.78) / 8.370000000000005 * 9 WHEN ((e.corridor_km + 12)) <= 83.05 THEN 81 + (((e.corridor_km + 12)) - 81.15) / 1.8999999999999915 * 2 WHEN ((e.corridor_km + 12)) <= 85.23 THEN 83 + (((e.corridor_km + 12)) - 83.05) / 2.180000000000007 * 2 WHEN ((e.corridor_km + 12)) <= 88.25 THEN 85 + (((e.corridor_km + 12)) - 85.23) / 3.019999999999996 * 2 ELSE 87 + (((e.corridor_km + 12)) - 88.25) END) / 5) * 5, 12)::int AS bin, e.direction AS d,
           CASE WHEN e.type_of_event IN ('Rear End') THEN 'rearEnd' WHEN e.type_of_event IN ('Side Swipe') THEN 'sideSwipe' WHEN e.type_of_event IN ('Multiple Collision') THEN 'multiple' WHEN e.type_of_event IN ('Self Accident') THEN 'selfAccident' WHEN e.type_of_event IN ('Hit Toll Plaza Equipment') THEN 'plazaEquipment' ELSE 'other' END AS ctype, CASE WHEN COALESCE(e.number_of_fatality, 0) > 0 THEN 'fatal'
                           WHEN COALESCE(e.number_of_injured, 0) > 0 THEN 'injury' ELSE 'pdo' END AS sev,
           CASE WHEN e.location ILIKE 'carriageway' THEN 'carriageway' WHEN e.location ILIKE 'toll plaza' THEN 'tollPlaza'
                WHEN e.location ILIKE 'interchange' THEN 'interchange' ELSE 'other' END AS loc,
           EXTRACT(hour FROM e.event_start_date)::int AS hr
      FROM silver.nlex_accident_events_clean e, win
     WHERE e.event_start_date::date BETWEEN win.lo AND win.hi
       AND e.direction IN ('NB', 'SB')
       AND e.corridor_km IS NOT NULL
       AND (CASE WHEN ((e.corridor_km + 12)) <= 12 THEN 12 + (((e.corridor_km + 12)) - 12) WHEN ((e.corridor_km + 12)) <= 13.63 THEN 12 + (((e.corridor_km + 12)) - 12) / 1.6300000000000008 * 1 WHEN ((e.corridor_km + 12)) <= 15.44 THEN 13 + (((e.corridor_km + 12)) - 13.63) / 1.8099999999999987 * 2 WHEN ((e.corridor_km + 12)) <= 20.21 THEN 15 + (((e.corridor_km + 12)) - 15.44) / 4.770000000000001 * 5 WHEN ((e.corridor_km + 12)) <= 23.73 THEN 20 + (((e.corridor_km + 12)) - 20.21) / 3.5199999999999996 * 3 WHEN ((e.corridor_km + 12)) <= 26.05 THEN 23 + (((e.corridor_km + 12)) - 23.73) / 2.3200000000000003 * 3 WHEN ((e.corridor_km + 12)) <= 27.2 THEN 26 + (((e.corridor_km + 12)) - 26.05) / 1.1499999999999986 * 1 WHEN ((e.corridor_km + 12)) <= 27.82 THEN 27 + (((e.corridor_km + 12)) - 27.2) / 0.620000000000001 * 0 WHEN ((e.corridor_km + 12)) <= 28.81 THEN 27 + (((e.corridor_km + 12)) - 27.82) / 0.9899999999999984 * 1 WHEN ((e.corridor_km + 12)) <= 32.69 THEN 28 + (((e.corridor_km + 12)) - 28.81) / 3.879999999999999 * 4 WHEN ((e.corridor_km + 12)) <= 33.09 THEN 32 + (((e.corridor_km + 12)) - 32.69) / 0.4000000000000057 * 2 WHEN ((e.corridor_km + 12)) <= 38.55 THEN 34 + (((e.corridor_km + 12)) - 33.09) / 5.459999999999994 * 4 WHEN ((e.corridor_km + 12)) <= 45.33 THEN 38 + (((e.corridor_km + 12)) - 38.55) / 6.780000000000001 * 7 WHEN ((e.corridor_km + 12)) <= 56.91 THEN 45 + (((e.corridor_km + 12)) - 45.33) / 11.579999999999998 * 11 WHEN ((e.corridor_km + 12)) <= 65.78 THEN 56 + (((e.corridor_km + 12)) - 56.91) / 8.870000000000005 * 9 WHEN ((e.corridor_km + 12)) <= 72.78 THEN 65 + (((e.corridor_km + 12)) - 65.78) / 7 * 7 WHEN ((e.corridor_km + 12)) <= 81.15 THEN 72 + (((e.corridor_km + 12)) - 72.78) / 8.370000000000005 * 9 WHEN ((e.corridor_km + 12)) <= 83.05 THEN 81 + (((e.corridor_km + 12)) - 81.15) / 1.8999999999999915 * 2 WHEN ((e.corridor_km + 12)) <= 85.23 THEN 83 + (((e.corridor_km + 12)) - 83.05) / 2.180000000000007 * 2 WHEN ((e.corridor_km + 12)) <= 88.25 THEN 85 + (((e.corridor_km + 12)) - 85.23) / 3.019999999999996 * 2 ELSE 87 + (((e.corridor_km + 12)) - 88.25) END) >= 12
  ),
  crash AS (
    SELECT bin, d, COUNT(*) AS crashes,
           COUNT(*) FILTER (WHERE ctype = 'rearEnd') AS type_rearend,
           COUNT(*) FILTER (WHERE ctype = 'sideSwipe') AS type_sideswipe,
           COUNT(*) FILTER (WHERE ctype = 'multiple') AS type_multiple,
           COUNT(*) FILTER (WHERE ctype = 'selfAccident') AS type_selfaccident,
           COUNT(*) FILTER (WHERE ctype = 'plazaEquipment') AS type_plazaequipment,
           COUNT(*) FILTER (WHERE ctype = 'other') AS type_other,
           COUNT(*) FILTER (WHERE sev = 'pdo') AS sev_pdo,
           COUNT(*) FILTER (WHERE sev = 'injury') AS sev_injury,
           COUNT(*) FILTER (WHERE sev = 'fatal') AS sev_fatal,
           COUNT(*) FILTER (WHERE loc = 'carriageway') AS loc_carriageway,
           COUNT(*) FILTER (WHERE loc = 'tollPlaza') AS loc_toll_plaza,
           COUNT(*) FILTER (WHERE loc = 'interchange') AS loc_interchange,
           COUNT(*) FILTER (WHERE loc = 'other') AS loc_other,
           COUNT(*) FILTER (WHERE (hr >= 21 OR hr < 6)) AS night,
           COUNT(*) FILTER (WHERE hr BETWEEN 6 AND 9 OR hr BETWEEN 16 AND 19) AS peak
      FROM acc GROUP BY 1, 2
  ),
  base AS (
    SELECT b.bin, b.section, dd.d, (b.hi_km - b.lo_km) AS length_km,
           COALESCE(s.vkm, 0) AS vkm, s.min_flow,
           COALESCE(r.ramps, 0) AS ramps, COALESCE(r.interchanges, 0) AS interchanges, COALESCE(r.toll_barriers, 0) AS toll_barriers,
           COALESCE(c.crashes, 0) AS crashes,
           COALESCE(c.type_rearend, 0) AS type_rearend, COALESCE(c.type_sideswipe, 0) AS type_sideswipe, COALESCE(c.type_multiple, 0) AS type_multiple, COALESCE(c.type_selfaccident, 0) AS type_selfaccident, COALESCE(c.type_plazaequipment, 0) AS type_plazaequipment, COALESCE(c.type_other, 0) AS type_other,
           COALESCE(c.sev_pdo, 0) AS sev_pdo, COALESCE(c.sev_injury, 0) AS sev_injury, COALESCE(c.sev_fatal, 0) AS sev_fatal,
           COALESCE(c.loc_carriageway, 0) AS loc_carriageway, COALESCE(c.loc_toll_plaza, 0) AS loc_toll_plaza,
           COALESCE(c.loc_interchange, 0) AS loc_interchange, COALESCE(c.loc_other, 0) AS loc_other,
           COALESCE(c.night, 0) AS night, COALESCE(c.peak, 0) AS peak
      FROM bins b CROSS JOIN dirs dd
      LEFT JOIN seg s ON s.bin = b.bin AND s.d = dd.d
      LEFT JOIN ramps r ON r.bin = b.bin AND r.d = dd.d
      LEFT JOIN crash c ON c.bin = b.bin AND c.d = dd.d
  ),
  both_dirs AS (
    SELECT bin, section, d, length_km, vkm, min_flow, ramps, interchanges, toll_barriers, crashes,
           type_rearend, type_sideswipe, type_multiple, type_selfaccident, type_plazaequipment, type_other,
           sev_pdo, sev_injury, sev_fatal, loc_carriageway, loc_toll_plaza, loc_interchange, loc_other, night, peak
      FROM base
    UNION ALL
    SELECT bin, section, 'Both', MAX(length_km), SUM(vkm), MIN(min_flow), SUM(ramps), MAX(interchanges), MAX(toll_barriers), SUM(crashes),
           SUM(type_rearend), SUM(type_sideswipe), SUM(type_multiple), SUM(type_selfaccident), SUM(type_plazaequipment), SUM(type_other),
           SUM(sev_pdo), SUM(sev_injury), SUM(sev_fatal), SUM(loc_carriageway), SUM(loc_toll_plaza), SUM(loc_interchange), SUM(loc_other),
           SUM(night), SUM(peak)
      FROM base GROUP BY bin, section
  ),
  /* A stretch is usable only where the running flow stayed positive in BOTH directions. Past the SCTEX junction
     it does not (northbound trips into SCTEX/TPLEX are unrecorded and the Sta. Ines rows carry no direction), so
     that stretch keeps its crashes on its own row but is left out of the section and corridor totals, crashes and
     vehicle-km alike, so every total is a rate over the same road. */
  rated AS (
    SELECT bd.*, (MIN(min_flow) OVER (PARTITION BY bin) > 0) AS usable FROM both_dirs bd
  )
SELECT CASE WHEN GROUPING(bin) = 0 THEN 'bin' WHEN GROUPING(section) = 0 THEN 'section' ELSE 'corridor' END AS level,
       bin, section, d AS direction,
       (SELECT lo FROM win)::text AS window_from, (SELECT hi FROM win)::text AS window_to,
       bool_and(usable) AS exposure_usable,
       CASE WHEN GROUPING(bin) = 0 THEN ROUND(SUM(length_km)::numeric, 3)::float8 ELSE ROUND(COALESCE(SUM(length_km) FILTER (WHERE usable), 0)::numeric, 3)::float8 END AS length_km,
       CASE WHEN GROUPING(bin) = 0 THEN ROUND(SUM(vkm)::numeric, 0)::float8 ELSE ROUND(COALESCE(SUM(vkm) FILTER (WHERE usable), 0)::numeric, 0)::float8 END AS vehicle_km,
       ROUND(MIN(min_flow)::numeric, 0)::float8 AS min_flow_vehicles,
       CASE WHEN GROUPING(bin) = 0 THEN SUM(ramps)::int ELSE COALESCE(SUM(ramps) FILTER (WHERE usable), 0)::int END AS ramps, CASE WHEN GROUPING(bin) = 0 THEN SUM(interchanges)::int ELSE COALESCE(SUM(interchanges) FILTER (WHERE usable), 0)::int END AS interchanges, CASE WHEN GROUPING(bin) = 0 THEN SUM(toll_barriers)::int ELSE COALESCE(SUM(toll_barriers) FILTER (WHERE usable), 0)::int END AS toll_barriers,
       CASE WHEN GROUPING(bin) = 0 THEN SUM(crashes)::int ELSE COALESCE(SUM(crashes) FILTER (WHERE usable), 0)::int END AS crashes,
       CASE WHEN GROUPING(bin) = 0 THEN SUM(type_rearend)::int ELSE COALESCE(SUM(type_rearend) FILTER (WHERE usable), 0)::int END AS type_rearend, CASE WHEN GROUPING(bin) = 0 THEN SUM(type_sideswipe)::int ELSE COALESCE(SUM(type_sideswipe) FILTER (WHERE usable), 0)::int END AS type_sideswipe, CASE WHEN GROUPING(bin) = 0 THEN SUM(type_multiple)::int ELSE COALESCE(SUM(type_multiple) FILTER (WHERE usable), 0)::int END AS type_multiple, CASE WHEN GROUPING(bin) = 0 THEN SUM(type_selfaccident)::int ELSE COALESCE(SUM(type_selfaccident) FILTER (WHERE usable), 0)::int END AS type_selfaccident, CASE WHEN GROUPING(bin) = 0 THEN SUM(type_plazaequipment)::int ELSE COALESCE(SUM(type_plazaequipment) FILTER (WHERE usable), 0)::int END AS type_plazaequipment, CASE WHEN GROUPING(bin) = 0 THEN SUM(type_other)::int ELSE COALESCE(SUM(type_other) FILTER (WHERE usable), 0)::int END AS type_other,
       CASE WHEN GROUPING(bin) = 0 THEN SUM(sev_pdo)::int ELSE COALESCE(SUM(sev_pdo) FILTER (WHERE usable), 0)::int END AS sev_pdo, CASE WHEN GROUPING(bin) = 0 THEN SUM(sev_injury)::int ELSE COALESCE(SUM(sev_injury) FILTER (WHERE usable), 0)::int END AS sev_injury, CASE WHEN GROUPING(bin) = 0 THEN SUM(sev_fatal)::int ELSE COALESCE(SUM(sev_fatal) FILTER (WHERE usable), 0)::int END AS sev_fatal,
       CASE WHEN GROUPING(bin) = 0 THEN SUM(loc_carriageway)::int ELSE COALESCE(SUM(loc_carriageway) FILTER (WHERE usable), 0)::int END AS loc_carriageway, CASE WHEN GROUPING(bin) = 0 THEN SUM(loc_toll_plaza)::int ELSE COALESCE(SUM(loc_toll_plaza) FILTER (WHERE usable), 0)::int END AS loc_toll_plaza,
       CASE WHEN GROUPING(bin) = 0 THEN SUM(loc_interchange)::int ELSE COALESCE(SUM(loc_interchange) FILTER (WHERE usable), 0)::int END AS loc_interchange, CASE WHEN GROUPING(bin) = 0 THEN SUM(loc_other)::int ELSE COALESCE(SUM(loc_other) FILTER (WHERE usable), 0)::int END AS loc_other,
       CASE WHEN GROUPING(bin) = 0 THEN SUM(night)::int ELSE COALESCE(SUM(night) FILTER (WHERE usable), 0)::int END AS night, CASE WHEN GROUPING(bin) = 0 THEN SUM(peak)::int ELSE COALESCE(SUM(peak) FILTER (WHERE usable), 0)::int END AS peak,
       COUNT(*) FILTER (WHERE NOT usable)::int AS stretches_left_out,
       SUM(crashes) FILTER (WHERE NOT usable)::int AS crashes_left_out
  FROM rated
 GROUP BY GROUPING SETS ((bin, section, d), (section, d), (d))
 ORDER BY CASE WHEN GROUPING(bin) = 0 THEN 0 WHEN GROUPING(section) = 0 THEN 1 ELSE 2 END, bin, section, d
