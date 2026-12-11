-- Schema discovery for M2: columns of the tables the seasonal-peak queries read.
SELECT table_schema::text, table_name::text, string_agg(column_name || ':' || data_type, ', ' ORDER BY ordinal_position) AS cols
FROM information_schema.columns
WHERE (table_schema, table_name) IN (
  ('public','nlex_traffic_volume'), ('gold','fact_traffic_hourly'), ('gold','daily_traffic_volume_corrected'),
  ('public','ph_holidays'), ('silver','arena_events_verified'), ('silver','waze_jam_hourly_exit'),
  ('public','fact_hourly_jams'), ('gold','dim_date'), ('gold','dim_holiday'))
GROUP BY 1, 2
UNION ALL
-- matviews are not in information_schema.columns
SELECT n.nspname, c.relname || ' [' || c.relkind::text || ']', string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ', ' ORDER BY a.attnum)
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
WHERE c.relkind = 'm' AND c.relname IN ('nlex_traffic_volume', 'fact_traffic_hourly', 'daily_traffic_volume_corrected')
GROUP BY 1, 2
ORDER BY 1, 2;
