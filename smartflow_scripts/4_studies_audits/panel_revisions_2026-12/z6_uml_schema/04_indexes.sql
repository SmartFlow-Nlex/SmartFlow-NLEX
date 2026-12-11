-- Z6 UML class diagram: indexes (incl. unique indexes that act as the fact tables' logical keys) on the CLS-01 tables.
SELECT schemaname AS table_schema, tablename AS table_name, indexname, indexdef
  FROM pg_catalog.pg_indexes
 WHERE (schemaname, tablename) IN (
   ('gold','fact_traffic_hourly'), ('gold','fact_traffic_hourly_origin'), ('gold','fact_vkm_hourly'),
   ('gold','fact_emissions_hourly'), ('public','hourly_weather'), ('silver','fact_waze_jams'),
   ('silver','fact_incident_log'), ('silver','nlex_accident_events_clean'), ('silver','nlex_breakdown_events_clean'),
   ('silver','nlex_exits_clean'), ('silver','nlex_emission_factors'), ('silver','waze_jam_hourly_exit'))
 ORDER BY 1, 2, 3;
