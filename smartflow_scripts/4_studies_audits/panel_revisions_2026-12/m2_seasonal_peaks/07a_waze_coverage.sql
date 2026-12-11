-- Waze history coverage check (silver.waze_jam_hourly_exit, Jan 2022 - 19 Apr 2026): how many distinct hours each
-- day has any row (any exit, on or off corridor), to choose the denominator of the congested-exit-hour share.
WITH d AS (
  SELECT date_day, COUNT(DISTINCT hour_of_day) AS hrs, COUNT(*) AS rows_n
  FROM silver.waze_jam_hourly_exit GROUP BY 1
)
SELECT hrs, COUNT(*)::int AS days, MIN(date_day)::text AS first_day, MAX(date_day)::text AS last_day,
       ROUND(AVG(rows_n))::int AS avg_rows
FROM d GROUP BY hrs ORDER BY hrs;
