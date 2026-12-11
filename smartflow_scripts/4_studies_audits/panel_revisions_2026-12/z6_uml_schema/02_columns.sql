-- Z6 UML class diagram: columns (name, type, nullability, position) of the tables drawn in CLS-01.
SELECT c.table_schema, c.table_name, c.ordinal_position, c.column_name,
       CASE WHEN c.data_type = 'USER-DEFINED' THEN c.udt_name ELSE c.data_type END AS data_type,
       c.is_nullable
  FROM information_schema.columns c
 WHERE (c.table_schema, c.table_name) IN (
   ('gold','fact_traffic_hourly'), ('gold','fact_traffic_hourly_origin'), ('gold','fact_vkm_hourly'),
   ('gold','fact_emissions_hourly'), ('public','hourly_weather'), ('silver','fact_waze_jams'),
   ('silver','fact_incident_log'), ('silver','nlex_accident_events_clean'), ('silver','nlex_breakdown_events_clean'),
   ('public','dim_time'), ('public','dim_holiday'), ('public','ph_holidays'), ('silver','nlex_exits_clean'),
   ('silver','dim_location'), ('silver','dim_incident_type'), ('silver','nlex_emission_factors'),
   ('gold','exit_km_post'), ('gold','exit_segment_km'), ('silver','arena_events_verified'),
   ('silver','nlex_exit_reference'), ('gold','daily_traffic_volume_corrected'), ('silver','waze_jam_hourly_exit'),
   ('gold','ml_predictive_volume'), ('gold','ml_congestion_forecast'), ('gold','ml_congestion_forecast_log'),
   ('public','audit_logs'), ('gold','open_plaza_km'), ('gold','exit_name_map'))
 ORDER BY c.table_schema, c.table_name, c.ordinal_position;
