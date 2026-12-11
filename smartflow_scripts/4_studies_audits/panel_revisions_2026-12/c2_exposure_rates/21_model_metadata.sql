-- C2: model metadata the dashboard already receives: GWR block of gold.ml_incident_spatial_metadata (latest) and the
-- feature_importance array of the daily incident forecast (ml_training_metadata, latest = what /api/incident/predictive
-- sends as featureImportance) and of the accident-only forecast (ml_training_metadata_accident, latest).
SELECT 'spatial_gwr' AS source, created_at::text AS created_at, (metadata_json -> 'gwr')::text AS payload
  FROM (SELECT * FROM gold.ml_incident_spatial_metadata ORDER BY created_at DESC LIMIT 1) s
UNION ALL
SELECT 'incident_forecast', created_at::text,
       json_build_object('champion_model', metadata_json -> 'champion_model', 'series', metadata_json -> 'series',
                         'feature_importance', metadata_json -> 'feature_importance')::text
  FROM (SELECT * FROM ml_training_metadata ORDER BY created_at DESC LIMIT 1) m
UNION ALL
SELECT 'accident_forecast', created_at::text,
       json_build_object('champion_model', metadata_json -> 'champion_model', 'series', metadata_json -> 'series',
                         'feature_importance', metadata_json -> 'feature_importance')::text
  FROM (SELECT * FROM ml_training_metadata_accident ORDER BY created_at DESC LIMIT 1) a
