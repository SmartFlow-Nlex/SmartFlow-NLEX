-- C2: every plaza's recorded trips over the whole toll record, by direction, role and toll system.
-- gold.fact_traffic_hourly = trips at the plaza where they PAID; gold.fact_traffic_hourly_origin = the same
-- closed-system trips at the plaza where they took their ticket.
SELECT 'paid' AS tbl, exit_canonical AS plaza, COALESCE(direction,'(null)') AS direction, role, toll_system,
       min(date)::text AS first_day, max(date)::text AS last_day, count(DISTINCT date)::int AS days,
       round(sum(total))::bigint AS trips
  FROM gold.fact_traffic_hourly WHERE total IS NOT NULL
 GROUP BY 1,2,3,4,5
UNION ALL
SELECT 'origin', entry_canonical, COALESCE(direction,'(null)'), 'Ticket', NULL,
       min(date)::text, max(date)::text, count(DISTINCT date)::int, round(sum(total))::bigint
  FROM gold.fact_traffic_hourly_origin WHERE total IS NOT NULL
 GROUP BY 1,2,3,4,5
ORDER BY 1, 2, 3, 4
