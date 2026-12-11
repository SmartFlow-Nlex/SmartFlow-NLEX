-- C3: what the Waze exit-hour history holds. silver.waze_jam_hourly_exit, joined to bronze.nlex_exits for names.
WITH d AS (
  SELECT date_day, count(*) AS n FROM silver.waze_jam_hourly_exit GROUP BY 1
), gaps AS (
  SELECT date_day, date_day - lag(date_day) OVER (ORDER BY date_day) AS gap FROM d
)
SELECT 'window' AS k, min(date_day)::text AS v1, max(date_day)::text AS v2, count(*)::text AS n FROM d
UNION ALL
SELECT 'days_in_span', NULL, NULL, ((SELECT max(date_day) - min(date_day) + 1 FROM d))::text
UNION ALL
SELECT 'gap_days>1', date_day::text, gap::text, NULL FROM gaps WHERE gap > 1
UNION ALL
SELECT 'exit', COALESCE(e.exit_name, 'id_' || w.nlex_exit_id), w.nlex_exit_id::text, count(*)::text
  FROM silver.waze_jam_hourly_exit w LEFT JOIN bronze.nlex_exits e ON e.id = w.nlex_exit_id
 WHERE w.on_corridor GROUP BY 2, 3
UNION ALL
SELECT 'on_corridor', on_corridor::text, NULL, count(*)::text FROM silver.waze_jam_hourly_exit GROUP BY 2
ORDER BY 1, 2
