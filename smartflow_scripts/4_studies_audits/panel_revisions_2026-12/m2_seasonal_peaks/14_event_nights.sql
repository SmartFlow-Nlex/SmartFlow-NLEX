-- (1d) Arena event nights, recomputed with the Traffic page's Arena Event Impact rule (traffic.service.ts, view
-- 'venue'): each verified held show night (silver.arena_events_verified) at the Philippine Arena or Philippine Sports
-- Stadium, entries at the CDV/PH Arena exit (nlex_traffic_volume, Entries, class Total) against the mean of normal
-- days of the same weekday within +/-45 days (not a show night, not a holiday; at least 4). Multi-act nights are one row.
--   nights / median_pct / nights_up / nights_up_10 / nights_up_20 / max_pct / first_night / last_night
WITH pv AS (
  SELECT date, SUM(h00+h01+h02+h03+h04+h05+h06+h07+h08+h09+h10+h11+h12+h13+h14+h15+h16+h17+h18+h19+h20+h21+h22+h23)::numeric AS v
  FROM nlex_traffic_volume WHERE type = 'Entries' AND vehicle_class = 'Total' AND toll_plaza = 'CDV/PH Arena'
  GROUP BY 1
), clean AS (
  SELECT p.* FROM pv p
  WHERE NOT EXISTS (SELECT 1 FROM silver.arena_events_verified x WHERE x.show_date = p.date AND x.status = 'held')
    AND NOT EXISTS (SELECT 1 FROM ph_holidays h WHERE h.date_day = p.date)
), ev AS (
  SELECT DISTINCT show_date FROM silver.arena_events_verified
  WHERE status = 'held' AND venue IN ('Philippine Arena', 'Philippine Sports Stadium')
), dev AS (
  SELECT e.show_date, (p.v - b.bv) / b.bv AS pct
  FROM ev e JOIN pv p ON p.date = e.show_date
  CROSS JOIN LATERAL (
    SELECT AVG(c.v) AS bv, COUNT(*) AS bn FROM clean c
    WHERE EXTRACT(dow FROM c.date) = EXTRACT(dow FROM e.show_date) AND c.date BETWEEN e.show_date - 45 AND e.show_date + 45
  ) b
  WHERE b.bn >= 4 AND b.bv > 0
)
SELECT COUNT(*)::int AS nights,
       ROUND((percentile_cont(0.5) WITHIN GROUP (ORDER BY pct) * 100)::numeric, 1)::float AS median_pct,
       COUNT(*) FILTER (WHERE pct > 0)::int AS nights_up,
       COUNT(*) FILTER (WHERE pct >= 0.10)::int AS nights_up_10,
       COUNT(*) FILTER (WHERE pct >= 0.20)::int AS nights_up_20,
       ROUND(MAX(pct) * 100, 1)::float AS max_pct,
       MIN(show_date)::text AS first_night, MAX(show_date)::text AS last_night
FROM dev;
