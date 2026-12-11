-- M3 check: the four most frequent crash sub_causes per calendar year (to explain the year-to-year swing in 18_).
WITH c AS (SELECT EXTRACT(year FROM event_start_date)::int AS yr, sub_cause, COUNT(*) AS n
           FROM silver.nlex_accident_events_clean GROUP BY 1, 2)
SELECT yr AS year, rn AS rank, sub_cause, n, ROUND(100.0 * n / tot, 1) AS share_pct
FROM (SELECT c.*, SUM(n) OVER (PARTITION BY yr) AS tot, ROW_NUMBER() OVER (PARTITION BY yr ORDER BY n DESC) AS rn FROM c) x
WHERE rn <= 4 ORDER BY 1, 2
