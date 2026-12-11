-- Z6 UML class diagram: definitions of the serving views that join facts to dimensions (shows the join keys used).
SELECT n.nspname AS view_schema, c.relname AS view_name, pg_get_viewdef(c.oid, true) AS definition
  FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
 WHERE c.relkind = 'v' AND (n.nspname, c.relname) IN
   (('public','v_nlex_galaxy_hourly'), ('public','dim_holiday'), ('public','dim_location'), ('public','fact_waze_jams'), ('public','nlex_exits'));
