-- Columns of the incident tables used below (read-only schema discovery).
SELECT table_schema, table_name, column_name, data_type
FROM information_schema.columns
WHERE (table_schema, table_name) IN (('silver','nlex_accident_events_clean'),('silver','nlex_breakdown_events_clean'),('gold','fact_emissions_hourly'),('public','ph_holidays'))
ORDER BY table_schema, table_name, ordinal_position
