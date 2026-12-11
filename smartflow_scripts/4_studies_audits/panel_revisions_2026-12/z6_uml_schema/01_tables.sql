-- Z6 UML class diagram: every table/view in the warehouse schemas, with its kind and column count.
SELECT t.table_schema, t.table_name, t.table_type,
       (SELECT count(*) FROM information_schema.columns c
         WHERE c.table_schema = t.table_schema AND c.table_name = t.table_name) AS n_columns
  FROM information_schema.tables t
 WHERE t.table_schema IN ('bronze','silver','gold','public','etl_undo')
 ORDER BY t.table_schema, t.table_type, t.table_name;
