-- M3: seasonality of incidents per calendar year (Incident Trend, monthly): crashes per day and breakdowns per day by
-- month; the busiest crash month and busiest breakdown month of each year, December's crash rank, and the share of the
-- year's breakdowns per day that March-May runs above the rest of the year. Same event tables as 15_.
WITH m AS (
  SELECT EXTRACT(year FROM d)::int AS yr, EXTRACT(month FROM d)::int AS mo,
         COUNT(*) FILTER (WHERE src = 'accident') AS acc, COUNT(*) FILTER (WHERE src = 'breakdown') AS brk
  FROM (SELECT event_start_date::date AS d, 'accident' AS src FROM silver.nlex_accident_events_clean
        UNION ALL SELECT event_encoded_date::date, 'breakdown' FROM silver.nlex_breakdown_events_clean) e
  GROUP BY 1, 2),
md AS (
  SELECT m.*, (make_date(yr, mo, 1) + interval '1 month')::date - make_date(yr, mo, 1) AS ndays FROM m),
md2 AS (  -- 2026 May has data to the 24th only
  SELECT yr, mo, acc, brk, CASE WHEN yr = 2026 AND mo = 5 THEN 24 ELSE ndays END AS ndays FROM md),
r AS (
  SELECT md2.*, acc::numeric / ndays AS acc_pd, brk::numeric / ndays AS brk_pd,
         RANK() OVER (PARTITION BY yr ORDER BY acc::numeric / ndays DESC) AS acc_rk,
         RANK() OVER (PARTITION BY yr ORDER BY brk::numeric / ndays DESC) AS brk_rk
  FROM md2)
SELECT yr AS year, COUNT(*) AS months,
  MAX(to_char(make_date(yr, mo, 1), 'Mon')) FILTER (WHERE acc_rk = 1) AS busiest_crash_month,
  ROUND(MAX(acc_pd) FILTER (WHERE acc_rk = 1), 1) AS busiest_crash_month_per_day,
  MAX(acc_rk) FILTER (WHERE mo = 12) AS december_crash_rank,
  MAX(to_char(make_date(yr, mo, 1), 'Mon')) FILTER (WHERE brk_rk = 1) AS busiest_breakdown_month,
  ROUND(MAX(brk_pd) FILTER (WHERE brk_rk = 1), 1) AS busiest_breakdown_month_per_day,
  string_agg(to_char(make_date(yr, mo, 1), 'Mon'), ',' ORDER BY brk_rk) FILTER (WHERE brk_rk <= 3) AS top3_breakdown_months,
  ROUND((SUM(brk) FILTER (WHERE mo BETWEEN 3 AND 5)::numeric / SUM(ndays) FILTER (WHERE mo BETWEEN 3 AND 5))
        / NULLIF(SUM(brk) FILTER (WHERE mo NOT BETWEEN 3 AND 5)::numeric / NULLIF(SUM(ndays) FILTER (WHERE mo NOT BETWEEN 3 AND 5), 0), 0) * 100 - 100, 1) AS mar_may_breakdowns_vs_rest_pct
FROM r GROUP BY yr ORDER BY yr
