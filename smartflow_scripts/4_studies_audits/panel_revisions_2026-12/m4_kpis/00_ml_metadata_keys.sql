-- M4 / K4: what the stored model metadata holds (top-level keys of the latest clearance/severity and breakdown-response runs).
SELECT 'gold.ml_incident_severity_metadata' AS tbl, created_at::text, jsonb_object_keys(metadata_json) AS key
FROM (SELECT * FROM gold.ml_incident_severity_metadata ORDER BY created_at DESC LIMIT 1) m
UNION ALL
SELECT 'gold.ml_breakdown_response_metadata', created_at::text, jsonb_object_keys(metadata_json)
FROM (SELECT * FROM gold.ml_breakdown_response_metadata ORDER BY created_at DESC LIMIT 1) m
