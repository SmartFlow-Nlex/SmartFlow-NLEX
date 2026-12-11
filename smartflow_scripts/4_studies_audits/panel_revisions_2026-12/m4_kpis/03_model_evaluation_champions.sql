-- M4 (K1-K5): the champion and best-baseline rows of gold.model_evaluation (the Data Management page's model table),
-- with MAE, WMAPE, MASE, accuracy and concordance as stored. One row per champion; baselines named in best_baseline.
SELECT domain, target, model_name, role, is_champion, primary_metric, ROUND(primary_value::numeric, 4) AS primary_value,
       best_baseline, ROUND(best_baseline_value::numeric, 4) AS best_baseline_value, beats_best_baseline,
       ROUND(mae::numeric, 3) AS mae, ROUND(wmape_pct::numeric, 2) AS wmape_pct, ROUND(mase::numeric, 3) AS mase,
       ROUND(accuracy::numeric, 4) AS accuracy, ROUND(concordance::numeric, 4) AS concordance,
       n_scored, holdout_from::text, holdout_to::text, evaluated_at::text, source
FROM gold.model_evaluation
WHERE is_champion OR concordance IS NOT NULL
ORDER BY domain, target, is_champion DESC, model_name
