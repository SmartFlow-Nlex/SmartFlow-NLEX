"""
Rebuild the inputs that chapter4_figures.py draws from. Read-only: nothing is written to the database and nothing is
retrained except the congestion step, which re-scores the SAVED congestion models on the original test window.

Usage (from smartflow_scripts/4_studies_audits/chapter4_figures):
    python make_inputs.py                 database extracts only (about a minute)
    python make_inputs.py --congestion    also re-score the congestion test (about 15 minutes)

Writes inputs/:
    holidays.txt          Philippine holidays 2025-2026 (public.ph_holidays), to split holiday error from the rest
    segments_order.csv    exits in km order with their labels (gold.exit_km_post), for the congestion map figure
    cong_live.csv         the published congestion map against what happened, 9-13 Nov 2026
                          (gold.v_congestion_forecast_score)
    sev.csv               held-out crash-severity predictions (gold.ml_incident_severity_predictions)
    resp.csv              held-out breakdown response-time predictions (gold.ml_breakdown_response_predictions)
    congestion_test.json  (--congestion) the 12-day congestion test to 15 Nov 2026, re-scored from the saved models in
                          All_Scripts/Predictive_Modeling/dualpath_models_hist_v2 with the trainer's --dry-run

The daily forecast tests (traffic, CO2, incidents, crashes, vehicle mix, events, 48-hour) are not rebuilt here: the
figures read the saved test predictions in smartflow_scripts/_work/cache that the study scripts wrote.

Note: the severity and response-time tables are replaced by the weekly retrain. Their test period ends on the same
day as the record (24 May 2026), so a re-extract matches the chapter unless a retrain changed the model.
"""
import os
import subprocess
import sys
from pathlib import Path

import pandas as pd
import psycopg2

HERE = Path(__file__).resolve().parent
SCRIPTS = HERE.parents[1]
sys.path.insert(0, str(SCRIPTS / "config"))
from db import PG  # noqa: E402

IN = HERE / "inputs"
IN.mkdir(exist_ok=True)
TRAINER_DIR = SCRIPTS.parent / "All_Scripts" / "Predictive_Modeling"

QUERIES = {
    "segments_order.csv": "SELECT exit_name AS segment_name, km_post::float AS km FROM gold.exit_km_post ORDER BY 2",
    "cong_live.csv": ("SELECT base_ts::text, segment_name, hours_ahead, target_ts::text, shown_state, actual_state "
                      "FROM gold.v_congestion_forecast_score WHERE base_ts >= '2026-11-09' AND base_ts < '2026-11-14'"),
    "sev.csv": ("SELECT incident_date, actual_severity_code a, predicted_severity_code p, predicted_clearance_min, source "
                "FROM gold.ml_incident_severity_predictions"),
    "resp.csv": ("SELECT event_date, main_cause, service, actual_response_min a, predicted_response_min p, "
                 "predicted_response_mean_min pm FROM gold.ml_breakdown_response_predictions"),
}

conn = psycopg2.connect(PG)
try:
    conn.set_session(readonly=True)
    hol = pd.read_sql("SELECT date_day::date::text AS d FROM public.ph_holidays "
                      "WHERE date_day BETWEEN '2025-01-01' AND '2026-12-31' ORDER BY 1", conn)
    (IN / "holidays.txt").write_text("\n".join(hol.d) + "\n", encoding="utf-8")
    print(f"  holidays.txt        {len(hol)} dates")
    for name, sql in QUERIES.items():
        df = pd.read_sql(sql, conn)
        if name == "segments_order.csv":
            df["label"] = df.segment_name + " (km " + df.km.map(lambda v: f"{v:g}") + ")"
        df.to_csv(IN / name, index=False)
        print(f"  {name:<19} {len(df):,} rows")
finally:
    conn.close()

if "--congestion" in sys.argv:
    bundle = TRAINER_DIR / "dualpath_models_hist_v2"
    if not (bundle / "bundle.json").exists():
        raise SystemExit(f"congestion: the saved models are not at {bundle}; they are not in git, copy them from the "
                         "machine that ran the 16 Nov 2026 test.")
    out = IN / "congestion_test.json"
    args = [sys.executable, "-u", "train_congestion_horizon.py", "--fast", "--no-qrf", "--severe-weight", "1.5",
            "--dry-run", "--with-history", "--dualpath-dir", "dualpath_models_hist_v2", "--data-end", "2026-11-15",
            "--max-bundle-age-days", "100000", "--results-json", str(out)]
    print("  congestion: re-scoring the saved models (dry run, about 15 minutes) ...")
    env = {**os.environ, "PYTHONIOENCODING": "utf-8", "PYTHONUTF8": "1", "CONGESTION_PUBLISHER": ""}
    with open(IN / "congestion_test.log", "w", encoding="utf-8") as log:
        rc = subprocess.run(args, cwd=TRAINER_DIR, stdout=log, stderr=subprocess.STDOUT, env=env).returncode
    if rc != 0 or not out.exists():
        raise SystemExit(f"congestion: the trainer exited {rc}; see inputs/congestion_test.log")
    print(f"  congestion_test.json written (log: inputs/congestion_test.log)")
print("done")
