-- Data window and coverage of the sources considered for M2 (one row per source).
SELECT 'nlex_traffic_volume Entries/Total' AS src, min(date)::text AS first_day, max(date)::text AS last_day,
       count(DISTINCT date)::int AS days, count(DISTINCT toll_plaza)::int AS plazas, NULL::text AS note
FROM nlex_traffic_volume WHERE type = 'Entries' AND vehicle_class = 'Total'
UNION ALL
SELECT 'nlex_traffic_volume types/classes', NULL, NULL, NULL, NULL,
       (SELECT string_agg(DISTINCT type || '/' || vehicle_class, '; ') FROM nlex_traffic_volume)
UNION ALL
SELECT 'gold.fact_traffic_hourly', min(date)::text, max(date)::text, count(DISTINCT date)::int, count(DISTINCT exit_canonical)::int,
       (SELECT string_agg(DISTINCT role || '/' || COALESCE(status, '-'), '; ') FROM gold.fact_traffic_hourly)
FROM gold.fact_traffic_hourly
UNION ALL
SELECT 'gold.daily_traffic_volume_corrected', min(date)::text, max(date)::text, count(*)::int, NULL, NULL
FROM gold.daily_traffic_volume_corrected
UNION ALL
SELECT 'ph_holidays', min(date_day)::text, max(date_day)::text, count(*)::int, NULL,
       (SELECT string_agg(DISTINCT source, '; ') FROM ph_holidays)
FROM ph_holidays
UNION ALL
SELECT 'silver.arena_events_verified held', min(show_date)::text, max(show_date)::text, count(DISTINCT show_date)::int, NULL,
       (SELECT string_agg(DISTINCT venue, '; ') FROM silver.arena_events_verified)
FROM silver.arena_events_verified WHERE status = 'held'
UNION ALL
SELECT 'silver.waze_jam_hourly_exit on_corridor', min(date_day)::text, max(date_day)::text, count(DISTINCT date_day)::int,
       count(DISTINCT nlex_exit_id)::int, NULL
FROM silver.waze_jam_hourly_exit WHERE on_corridor;
