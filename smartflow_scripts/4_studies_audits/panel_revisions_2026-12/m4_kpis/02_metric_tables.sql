-- M4: which stored metric tables exist and their columns (to locate the figures behind Table 4.2.11).
SELECT table_schema, table_name, string_agg(column_name, ', ' ORDER BY ordinal_position) AS columns
FROM information_schema.columns
WHERE table_schema IN ('gold', 'public') AND (table_name ILIKE '%metric%' OR table_name ILIKE '%evaluation%' OR table_name ILIKE '%batch_run%' OR table_name ILIKE '%horizon_accuracy%')
GROUP BY 1, 2 ORDER BY 1, 2
