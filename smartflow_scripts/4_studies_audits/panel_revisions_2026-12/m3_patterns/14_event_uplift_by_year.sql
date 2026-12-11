-- M3: event-night uplift per year, at the venue's own exit (Arena Event Impact card, traffic.service.ts eventImpact,
-- view = 'venue', no weather filter, vehicle_class = 'Total'): verified held show nights (silver.arena_events_verified),
-- Philippine Arena + Philippine Sports Stadium measured at CDV/PH Arena, Clark Global City at Dau; baseline = mean of
-- clean days (no verified show night, no holiday) at that exit, same weekday, +/-45 days, at least 4 days.
WITH pv AS (
  SELECT toll_plaza, date, SUM(h00+h01+h02+h03+h04+h05+h06+h07+h08+h09+h10+h11+h12+h13+h14+h15+h16+h17+h18+h19+h20+h21+h22+h23)::numeric AS v
  FROM nlex_traffic_volume WHERE type = 'Entries' AND vehicle_class = 'Total' AND toll_plaza IN ('CDV/PH Arena', 'Dau')
  GROUP BY 1, 2),
clean AS (
  SELECT p.* FROM pv p
  WHERE NOT EXISTS (SELECT 1 FROM silver.arena_events_verified x WHERE x.show_date = p.date AND x.status = 'held')
    AND NOT EXISTS (SELECT 1 FROM ph_holidays h WHERE h.date_day = p.date)),
ev AS (
  SELECT DISTINCT e.show_date AS d,
         CASE WHEN e.venue = 'Clark Global City' THEN 'Dau' ELSE 'CDV/PH Arena' END AS plaza
  FROM silver.arena_events_verified e
  WHERE e.status = 'held' AND e.venue IN ('Philippine Arena', 'Philippine Sports Stadium', 'Clark Global City')),
dev AS (
  SELECT e.d, e.plaza, (p.v - b.bv) / b.bv * 100 AS pct
  FROM ev e JOIN pv p ON p.date = e.d AND p.toll_plaza = e.plaza
  CROSS JOIN LATERAL (SELECT AVG(cb.v) AS bv, COUNT(*) AS bn FROM clean cb
                      WHERE cb.toll_plaza = e.plaza AND EXTRACT(dow FROM cb.date) = EXTRACT(dow FROM e.d)
                        AND cb.date BETWEEN e.d - 45 AND e.d + 45) b
  WHERE b.bn >= 4 AND b.bv > 0)
SELECT plaza AS measured_at, COALESCE(EXTRACT(year FROM d)::int::text, 'all') AS year,
  MIN(d)::text AS first_night, MAX(d)::text AS last_night,
  COUNT(*) AS nights,
  COUNT(*) FILTER (WHERE pct > 0) AS nights_raised,
  COUNT(*) FILTER (WHERE pct >= 10) AS nights_ge_10pct,
  ROUND((percentile_cont(0.5) WITHIN GROUP (ORDER BY pct))::numeric, 1) AS median_uplift_pct,
  ROUND(MIN(pct)::numeric, 1) AS min_pct, ROUND(MAX(pct)::numeric, 1) AS max_pct
FROM dev GROUP BY plaza, ROLLUP (EXTRACT(year FROM d)) ORDER BY plaza, year
