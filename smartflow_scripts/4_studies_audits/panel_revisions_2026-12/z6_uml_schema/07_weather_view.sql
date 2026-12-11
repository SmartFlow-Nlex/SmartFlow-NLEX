-- Z6 UML class diagram: definition of the weather fact view used by v_nlex_galaxy_hourly,
-- and the columns of its silver source (pg_catalog / information_schema only, read-only).
SELECT 'view' AS kind, schemaname || '.' || viewname AS object, NULL::int AS ordinal_position,
       definition AS detail
  FROM pg_catalog.pg_views
 WHERE schemaname = 'public' AND viewname = 'fact_hourly_weather'
UNION ALL
SELECT 'column', c.table_schema || '.' || c.table_name, c.ordinal_position::int,
       c.column_name || ' ' || CASE WHEN c.data_type = 'USER-DEFINED' THEN c.udt_name ELSE c.data_type END
  FROM information_schema.columns c
 WHERE c.table_schema = 'silver' AND c.table_name = 'hourly_weather_clean'
 ORDER BY 1 DESC, 2, 3;
