-- M3 check: every crash sub_cause and every tire-like breakdown sub_cause in the manuscript window (25 May 2025-24 May 2026),
-- to reconcile 18_ with Table 4.2.5 (which lists the card's top 12 crash causes only) and the 16,672 tire breakdowns (p. 319).
SELECT 'accident' AS tbl, main_cause, sub_cause, COUNT(*) AS n
FROM silver.nlex_accident_events_clean WHERE event_start_date::date BETWEEN '2025-05-25' AND '2026-05-24' GROUP BY 1, 2, 3
UNION ALL
SELECT 'breakdown', main_cause, sub_cause, COUNT(*)
FROM silver.nlex_breakdown_events_clean WHERE event_encoded_date::date BETWEEN '2025-05-25' AND '2026-05-24' AND sub_cause ILIKE '%tire%' GROUP BY 1, 2, 3
ORDER BY 1, 4 DESC
