-- Record bounds of every table used in M3/M1/M4 (read-only).
SELECT 'nlex_traffic_volume' AS tbl, min(date)::text AS lo, max(date)::text AS hi, count(*)::bigint AS n FROM nlex_traffic_volume
UNION ALL SELECT 'silver.nlex_accident_events_clean', min(event_start_date)::text, max(event_start_date)::text, count(*) FROM silver.nlex_accident_events_clean
UNION ALL SELECT 'silver.nlex_breakdown_events_clean', min(event_encoded_date)::text, max(event_encoded_date)::text, count(*) FROM silver.nlex_breakdown_events_clean
UNION ALL SELECT 'gold.fact_emissions_hourly', min(date)::text, max(date)::text, count(*) FROM gold.fact_emissions_hourly
UNION ALL SELECT 'fact_hourly_jams', min(date_day)::text, max(date_day)::text, count(*) FROM fact_hourly_jams
UNION ALL SELECT 'hourly_weather', min(timestamp_utc)::text, max(timestamp_utc)::text, count(*) FROM hourly_weather
UNION ALL SELECT 'ph_holidays', min(date_day)::text, max(date_day)::text, count(*) FROM ph_holidays
UNION ALL SELECT 'silver.arena_events_verified(held)', min(show_date)::text, max(show_date)::text, count(*) FROM silver.arena_events_verified WHERE status='held'
