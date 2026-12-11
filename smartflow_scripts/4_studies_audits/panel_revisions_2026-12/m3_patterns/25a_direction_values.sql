-- M3 check: direction values recorded in the two incident tables (to define "missing direction" for 25_).
SELECT 'accident' AS tbl, COALESCE(direction, '(null)') AS direction, COUNT(*) AS n FROM silver.nlex_accident_events_clean GROUP BY 1, 2
UNION ALL
SELECT 'breakdown', COALESCE(direction, '(null)'), COUNT(*) FROM silver.nlex_breakdown_events_clean GROUP BY 1, 2
ORDER BY 1, 3 DESC
