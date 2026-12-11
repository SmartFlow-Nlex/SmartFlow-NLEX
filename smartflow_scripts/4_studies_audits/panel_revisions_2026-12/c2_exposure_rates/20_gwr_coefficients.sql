-- C2: the GWR coefficients the dashboard's /api/incident/spatial serves (gold.ml_incident_spatial_coefficients),
-- latest training run only, one row per exit x variable, plus a corridor summary per variable.
WITH latest AS (SELECT max(trained_at) AS t FROM gold.ml_incident_spatial_coefficients),
c AS (SELECT * FROM gold.ml_incident_spatial_coefficients, latest WHERE trained_at = latest.t)
SELECT 'exit' AS level, exit_id, exit_name, km, variable,
       ROUND(coefficient::numeric, 4)::float8 AS coefficient, ROUND(std_error::numeric, 4)::float8 AS std_error,
       ROUND(t_value::numeric, 3)::float8 AS t_value, significant, trained_at::text AS trained_at,
       NULL::int AS n_exits, NULL::int AS n_positive, NULL::int AS n_significant, NULL::float8 AS min_coef, NULL::float8 AS max_coef
  FROM c
UNION ALL
SELECT 'summary', NULL, NULL, NULL, variable, ROUND(AVG(coefficient)::numeric, 4)::float8, NULL, NULL, NULL, max(trained_at)::text,
       COUNT(*)::int, COUNT(*) FILTER (WHERE coefficient > 0)::int, COUNT(*) FILTER (WHERE significant)::int,
       ROUND(MIN(coefficient)::numeric, 4)::float8, ROUND(MAX(coefficient)::numeric, 4)::float8
  FROM c GROUP BY variable
ORDER BY 1 DESC, 5, 4
