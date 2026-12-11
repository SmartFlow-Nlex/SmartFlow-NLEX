-- Z6 UML class diagram: primary-key, unique and foreign-key constraints declared on the warehouse schemas.
SELECT n.nspname AS table_schema, t.relname AS table_name, con.conname, con.contype,
       pg_get_constraintdef(con.oid) AS definition
  FROM pg_catalog.pg_constraint con
  JOIN pg_catalog.pg_class t ON t.oid = con.conrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
 WHERE n.nspname IN ('bronze','silver','gold','public')
   AND con.contype IN ('p','u','f')
 ORDER BY n.nspname, t.relname, con.contype, con.conname;
