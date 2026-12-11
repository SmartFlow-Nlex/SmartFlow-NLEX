-- M4 / K6 check: where the inventory grid has no row (exit x date x hour absent from gold.fact_emissions_hourly),
-- grouped by date, over the whole record 1 Jan 2022-24 May 2026.
WITH ex AS (SELECT DISTINCT exit_canonical FROM gold.fact_emissions_hourly),
grid AS (SELECT ex.exit_canonical, g::date AS date, h AS hour FROM ex, generate_series(DATE '2022-01-01', DATE '2026-05-24', interval '1 day') g, generate_series(0, 23) h),
present AS (SELECT DISTINCT exit_canonical, date, hour FROM gold.fact_emissions_hourly)
SELECT gr.date::text, COUNT(*) AS missing_plaza_hours, COUNT(DISTINCT gr.exit_canonical) AS exits_affected,
       string_agg(DISTINCT gr.hour::text, ',') AS hours_affected
FROM grid gr LEFT JOIN present p USING (exit_canonical, date, hour)
WHERE p.exit_canonical IS NULL GROUP BY 1 ORDER BY 1
