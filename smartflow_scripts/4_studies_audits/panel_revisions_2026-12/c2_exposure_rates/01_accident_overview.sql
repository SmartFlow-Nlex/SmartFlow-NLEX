-- C2/C3: what the accident record holds. silver.nlex_accident_events_clean, every row.
SELECT 'window' AS k, min(event_start_date)::text AS v1, max(event_start_date)::text AS v2, count(*)::text AS n
  FROM silver.nlex_accident_events_clean
UNION ALL
SELECT 'direction', COALESCE(direction, '(null)'), NULL, count(*)::text
  FROM silver.nlex_accident_events_clean GROUP BY direction
UNION ALL
SELECT 'type_of_event', COALESCE(type_of_event, '(null)'), NULL, count(*)::text
  FROM silver.nlex_accident_events_clean GROUP BY type_of_event
UNION ALL
SELECT 'severity', CASE WHEN COALESCE(number_of_fatality,0) > 0 THEN 'Fatal' WHEN COALESCE(number_of_injured,0) > 0 THEN 'Injury' ELSE 'PDO' END, NULL, count(*)::text
  FROM silver.nlex_accident_events_clean GROUP BY 2
UNION ALL
SELECT 'corridor_km_null', (corridor_km IS NULL)::text, NULL, count(*)::text
  FROM silver.nlex_accident_events_clean GROUP BY 2
UNION ALL
SELECT 'km_range', min(corridor_km)::text, max(corridor_km)::text, count(*)::text
  FROM silver.nlex_accident_events_clean
UNION ALL
SELECT 'main_cause', COALESCE(main_cause,'(null)'), NULL, count(*)::text
  FROM silver.nlex_accident_events_clean GROUP BY main_cause
UNION ALL
SELECT 'year', EXTRACT(year FROM event_start_date)::text, NULL, count(*)::text
  FROM silver.nlex_accident_events_clean GROUP BY 2
ORDER BY 1, 4 DESC
