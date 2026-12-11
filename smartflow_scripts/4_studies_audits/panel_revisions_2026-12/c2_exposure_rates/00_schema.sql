SELECT table_schema, table_name, string_agg(column_name || ':' || data_type, ', ' ORDER BY ordinal_position) AS cols
FROM information_schema.columns
WHERE (table_schema IN ('silver','gold') AND (
        table_name ILIKE '%accident%' OR table_name ILIKE '%breakdown%' OR table_name ILIKE '%incident%'
     OR table_name ILIKE '%traffic_hourly%' OR table_name ILIKE '%vkm%' OR table_name ILIKE '%waze_jam%'
     OR table_name ILIKE '%exit_ref%' OR table_name ILIKE '%spatial%' OR table_name ILIKE '%feature%' OR table_name ILIKE '%importance%'))
GROUP BY 1,2 ORDER BY 1,2
