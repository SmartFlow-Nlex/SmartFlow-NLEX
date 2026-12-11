-- (1a, pooled) Seasonal index by calendar month: each month's average daily entries divided by its year's average,
-- then averaged over the full years. Two pools: 2022-2025 (all four full years) and 2023-2025 (leaving out 2022,
-- the COVID-recovery year whose January was the Omicron low). Source and day sums as in 03_month_year.sql.
--   idx_2022_2025 / idx_2023_2025 = mean of (month avg daily / year avg daily); 1.000 = an average month
--   rank_2022_2025 / rank_2023_2025 = 1 = busiest month on that pooled index
--   times_rank1 = in how many of the four full years (2022-2025) the month was the busiest
--   times_top3  = in how many of the four full years it was in the top three
WITH daily AS (
  SELECT date, SUM(h00+h01+h02+h03+h04+h05+h06+h07+h08+h09+h10+h11+h12+h13+h14+h15+h16+h17+h18+h19+h20+h21+h22+h23)::numeric AS v
  FROM nlex_traffic_volume
  WHERE type = 'Entries' AND vehicle_class = 'Total'
  GROUP BY 1
), m AS (
  SELECT EXTRACT(year FROM date)::int AS year, EXTRACT(month FROM date)::int AS month, AVG(v) AS avg_daily
  FROM daily GROUP BY 1, 2
), y AS (
  SELECT EXTRACT(year FROM date)::int AS year, AVG(v) AS year_avg FROM daily GROUP BY 1
), r AS (
  SELECT m.*, m.avg_daily / y.year_avg AS idx,
         RANK() OVER (PARTITION BY m.year ORDER BY m.avg_daily DESC) AS rk
  FROM m JOIN y USING (year)
  WHERE m.year BETWEEN 2022 AND 2025
), p AS (
  SELECT month,
         AVG(idx) AS idx_a,
         AVG(idx) FILTER (WHERE year >= 2023) AS idx_b,
         COUNT(*) FILTER (WHERE rk = 1) AS times_rank1,
         COUNT(*) FILTER (WHERE rk <= 3) AS times_top3,
         ROUND(AVG(avg_daily) FILTER (WHERE year >= 2023))::bigint AS avg_daily_2023_2025
  FROM r GROUP BY month
)
SELECT month, to_char(make_date(2000, month, 1), 'Mon') AS mon,
       ROUND(idx_a, 3)::float AS idx_2022_2025,
       RANK() OVER (ORDER BY idx_a DESC)::int AS rank_2022_2025,
       ROUND(idx_b, 3)::float AS idx_2023_2025,
       RANK() OVER (ORDER BY idx_b DESC)::int AS rank_2023_2025,
       times_rank1::int, times_top3::int, avg_daily_2023_2025
FROM p ORDER BY month;
