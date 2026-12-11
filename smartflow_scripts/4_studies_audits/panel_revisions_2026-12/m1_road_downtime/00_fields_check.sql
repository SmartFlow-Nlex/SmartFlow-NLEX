-- M1: what the incident tables record about lanes and blockage (read-only check).
-- Accident type_of_event values and how blockage_cleared is filled; the breakdown table's integer "sloop" column
-- (checked because it is the only other candidate for a lane field). No column counts lanes blocked.
SELECT 'accident.type_of_event' AS field, COALESCE(type_of_event, '(null)') AS value, COUNT(*) AS n,
       COUNT(*) FILTER (WHERE blockage_cleared IS NULL) AS blockage_null,
       COUNT(*) FILTER (WHERE blockage_cleared = event_start_date) AS blockage_equals_start,
       COUNT(*) FILTER (WHERE blockage_cleared < event_start_date) AS blockage_before_start,
       COUNT(*) FILTER (WHERE blockage_cleared > event_start_date AND blockage_cleared - event_start_date <= interval '24 hours') AS blockage_0_to_24h,
       COUNT(*) FILTER (WHERE blockage_cleared - event_start_date > interval '24 hours') AS blockage_over_24h
FROM silver.nlex_accident_events_clean GROUP BY 1, 2
UNION ALL
SELECT 'breakdown.sloop', COALESCE(sloop::text, '(null)'), COUNT(*), NULL, NULL, NULL, NULL, NULL
FROM silver.nlex_breakdown_events_clean GROUP BY 1, 2
ORDER BY 1, 3 DESC
