-- M4 / K4 (clearance-time discrimination): the held-out concordance index and MAE stored by the latest weekly training
-- runs (Back-End/incident_model_scripts/train_incident_severity_models.py -> gold.ml_incident_severity_metadata.cox_ph;
-- train_breakdown_response_models.py -> gold.ml_breakdown_response_metadata). The C-index is computed on the TEST rows
-- (last 20% by date), not the training rows; the training figure is shown for reference.
SELECT 'accident clearance (Cox PH)' AS model, m.created_at::text AS stored_at, (m.metadata_json->>'trained_at') AS trained_at,
       (m.metadata_json->'cox_ph')::text AS details_json
FROM (SELECT * FROM gold.ml_incident_severity_metadata ORDER BY created_at DESC LIMIT 1) m
UNION ALL
SELECT 'breakdown response (Cox PH)', m.created_at::text, (m.metadata_json->>'trained_at'), (m.metadata_json->'cox_ph')::text
FROM (SELECT * FROM gold.ml_breakdown_response_metadata ORDER BY created_at DESC LIMIT 1) m
UNION ALL
SELECT 'breakdown response (XGBoost)', m.created_at::text, (m.metadata_json->>'trained_at'), (m.metadata_json->'xgboost')::text
FROM (SELECT * FROM gold.ml_breakdown_response_metadata ORDER BY created_at DESC LIMIT 1) m
UNION ALL
SELECT 'breakdown response (baselines + selection)', m.created_at::text, (m.metadata_json->>'trained_at'),
       jsonb_build_object('baselines', m.metadata_json->'baselines', 'champion', m.metadata_json->'champion', 'champion_is_baseline', m.metadata_json->'champion_is_baseline')::text
FROM (SELECT * FROM gold.ml_breakdown_response_metadata ORDER BY created_at DESC LIMIT 1) m
UNION ALL
SELECT 'secondary-incident label (K14 cross-check)', m.created_at::text, (m.metadata_json->>'trained_at'),
       jsonb_build_object('secondary_risk', m.metadata_json->'secondary_risk', 'km_radius', m.metadata_json->'secondary_km_radius', 'buffer_min', m.metadata_json->'secondary_buffer_min')::text
FROM (SELECT * FROM gold.ml_incident_severity_metadata ORDER BY created_at DESC LIMIT 1) m
