# Chapter 4 evidence figures

The actual-vs-predicted graphs in Chapter 4 (4.2.2 Predictive Analytics) are drawn by `chapter4_figures.py` from the
**saved test predictions** of each model. The script draws and measures; it does not train, tune or change any model,
and it writes nothing to the database.

The script was written with an AI assistant (Claude) on 16 Nov 2026 at the adviser's request and moved here on
3 Dec 2026 so anyone in the group can re-run it.

## Run it

From `smartflow_scripts/4_studies_audits/chapter4_figures` (needs `config/.env`, like every script in `smartflow_scripts`):

```
python make_inputs.py --congestion     # once: database extracts + congestion re-score (about 15 minutes)
python chapter4_figures.py             # the figures, in a few seconds
```

`python make_inputs.py` without `--congestion` refreshes only the database extracts (about a minute) and keeps the
last `inputs/congestion_test.json`.

Output: `fig/*.png` (300 dpi, 4.25 in wide, the chapter's figure column) and `metrics.json` (MAE, RMSE, MAPE, WMAPE,
R², bias, and the error by forecast range, for every figure).

## Where each figure's data comes from

| Figure file | Chapter 4 | Data (all held-out test predictions) |
|---|---|---|
| `traffic.png` | 4.2.22 daily traffic forecast vs actual | `_work/cache/traffic_study.csv` (26 forecast start dates, 26 May 2025 – 24 May 2026) |
| `h48.png` | next-48-hours forecast vs actual | `_work/cache/traffic_hourly_48h/` (dataset + test predictions) |
| `congestion_horizon.png` | 4.2.24 congestion score by hours ahead | `inputs/congestion_test.json`: the 12-day test to 15 Nov 2026, re-scored from the saved models in `All_Scripts/Predictive_Modeling/dualpath_models_hist_v2` |
| `congestion_day.png` | published map vs what happened, Mon 9 Nov 2026 | `inputs/cong_live.csv` from `gold.v_congestion_forecast_score` |
| `events.png` | event-night forecast vs actual | `_work/cache/event_study.csv` / `.json` (47 test nights) |
| `incidents.png`, `crashes.png` | daily incident and crash forecasts | `_work/cache/incident_study_blended.csv`, `incident_study_accident.csv` |
| `co2.png` | corridor CO₂ forecast | `_work/cache/emissions_study.csv` |
| `fleet_mix.png` | heavy-vehicle share forecast | `_work/cache/fleet_mix_study.csv` |
| `severity.png` | crash-severity confusion matrix | `inputs/sev.csv` from `gold.ml_incident_severity_predictions` |
| `response.png` | breakdown response time, predicted vs actual | `inputs/resp.csv` from `gold.ml_breakdown_response_predictions` |

`inputs/holidays.txt` (from `public.ph_holidays`) is used to report how much of the daily error falls on holidays;
`inputs/segments_order.csv` (from `gold.exit_km_post`) orders the exits on the congestion map figure.

## Things to know

- **`_work/cache` and the saved congestion models are not in git** (they are large). They are on the machine that ran
  the studies. Without them the script stops with a missing-file error; it never substitutes other data.
- **Severity and response time follow the weekly retrain.** Those two tables are replaced every Sunday. Their test
  period ends with the record (24 May 2026), so a re-run matches the chapter unless a retrain changed the model; if a
  number differs, the chapter should quote the newer one.
- The figure styling (colours, labels such as "Simple guess" and "(selected)") is presentation only; every plotted
  value comes from the files above.
