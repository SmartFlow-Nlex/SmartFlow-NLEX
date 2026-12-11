-- Source reconciliation: per-year average daily entries from the dashboard's serving view (nlex_traffic_volume,
-- type Entries, class Total, every plaza) against gold.daily_traffic_volume_corrected and gold.fact_traffic_hourly
-- (role Entry). Checks that the M2 numbers can be read against the manuscript's yearly figures (p. 276).
WITH ntv AS (
  SELECT date, SUM(h00+h01+h02+h03+h04+h05+h06+h07+h08+h09+h10+h11+h12+h13+h14+h15+h16+h17+h18+h19+h20+h21+h22+h23) AS v
  FROM nlex_traffic_volume WHERE type = 'Entries' AND vehicle_class = 'Total' GROUP BY 1
), fth AS (
  SELECT date, SUM(total) AS v FROM gold.fact_traffic_hourly WHERE role = 'Entry' GROUP BY 1
)
SELECT EXTRACT(year FROM n.date)::int AS year,
       COUNT(*)::int AS days,
       ROUND(AVG(n.v))::bigint AS ntv_avg_daily_entries,
       ROUND(AVG(g.total_volume))::bigint AS corrected_avg_daily,
       ROUND(AVG(f.v))::bigint AS fth_entry_avg_daily,
       COUNT(*) FILTER (WHERE g.total_volume <> n.v)::int AS days_ntv_ne_corrected,
       MIN(n.v)::bigint AS min_day, MAX(n.v)::bigint AS max_day
FROM ntv n
LEFT JOIN gold.daily_traffic_volume_corrected g ON g.date = n.date
LEFT JOIN fth f ON f.date = n.date
GROUP BY 1 ORDER BY 1;
