"""
Chapter 4 evidence figures (adviser's request, 16 Nov 2026): actual vs predicted graphs and MAE / RMSE / MAPE / WMAPE /
R2 for every forecast, drawn from the saved TEST predictions. Nothing is retrained and nothing is written to the
database. Writes fig/*.png (300 dpi, 4.25 in wide = the chapter's figure column) and metrics.json.

Run make_inputs.py first (once), then:
    python chapter4_figures.py

Figure files -> Chapter 4 figures:
    traffic.png             daily traffic forecast vs actual (Figure 4.2.22 in the 3 Dec 2026 draft)
    h48.png                 next-48-hours forecast vs actual
    congestion_horizon.png  congestion score by hours ahead (Figure 4.2.24)
    congestion_day.png      published congestion map vs what happened, Mon 9 Nov 2026
    events.png              event-night forecast vs actual
    incidents.png           daily incident forecast vs actual
    crashes.png             daily crash forecast vs actual
    response.png            predicted vs actual breakdown response time
    severity.png            crash-severity confusion matrix
    co2.png                 corridor CO2 forecast vs actual
    fleet_mix.png           heavy-vehicle share forecast vs actual
"""
import json
import sys
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.dates as mdates
from matplotlib.colors import ListedColormap
import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
FIG = HERE / "fig"; FIG.mkdir(exist_ok=True)
IN = HERE / "inputs"
SCRIPTS = HERE.parents[1]
CACHE = SCRIPTS / "_work" / "cache"   # saved test predictions written by the study scripts
H48 = CACHE / "traffic_hourly_48h"

sys.path.insert(0, str(SCRIPTS / "3_training_testing" / "common"))
import rolling_eval as RE  # noqa: E402

# ── style (light, print) ────────────────────────────────────────────────────
INK, INK2, GRID = "#1f1f1e", "#52514e", "#e4e3df"
ACT, MOD, BASE, THIRD = "#1f1f1e", "#2a78d6", "#eb6834", "#1baf7a"
plt.rcParams.update({
    "font.family": "Arial", "font.size": 7, "axes.titlesize": 7.5, "xtick.labelsize": 6.5, "ytick.labelsize": 6.5, "axes.titleweight": "bold", "axes.titlelocation": "left",
    "axes.edgecolor": "#b9b8b2", "axes.labelcolor": INK2, "xtick.color": INK2, "ytick.color": INK2,
    "axes.grid": True, "grid.color": GRID, "grid.linewidth": 0.6, "axes.axisbelow": True,
    "axes.spines.top": False, "axes.spines.right": False, "legend.frameon": False, "legend.fontsize": 6.5, "legend.handlelength": 2.0, "legend.columnspacing": 1.2,
    "figure.dpi": 100, "savefig.dpi": 300, "lines.linewidth": 1.0, "axes.linewidth": 0.6, "xtick.major.width": 0.6, "ytick.major.width": 0.6, "xtick.major.size": 2.5, "ytick.major.size": 2.5, "grid.linewidth": 0.4,
})


def save(fig, name):
    fig.savefig(FIG / f"{name}.png", bbox_inches="tight", facecolor="white")
    plt.close(fig)


def metrics(a, f):
    a, f = np.asarray(a, float), np.asarray(f, float)
    ok = np.isfinite(a) & np.isfinite(f)
    a, f = a[ok], f[ok]
    e = f - a
    nz = a != 0
    return {"n": int(len(a)), "MAE": float(np.abs(e).mean()), "RMSE": float(np.sqrt((e ** 2).mean())),
            "MAPE": float((np.abs(e[nz]) / np.abs(a[nz])).mean() * 100), "WMAPE": float(np.abs(e).sum() / np.abs(a).sum() * 100),
            "R2": float(1 - (e ** 2).sum() / ((a - a.mean()) ** 2).sum()), "bias_pct": float(e.sum() / a.sum() * 100),
            "mean_actual": float(a.mean()), "sd_actual": float(a.std())}


HOL = set(pd.to_datetime([l.strip() for l in open(IN / "holidays.txt", encoding="utf-8")
                          if l.strip()[:2] == "20" and len(l.strip()) == 10]))
OUT = {}


def daily_block(key, csv, model, baselines, unit, title_line, ylab, scale=1.0, fmt="{:,.0f}", ylim=None, sfmt=None):
    sfmt = sfmt or (lambda v: fmt.format(v))
    d = pd.read_csv(CACHE / csv, parse_dates=["date"])
    rec = {"model": model, "file": csv, "origins": int(d.origin.nunique()), "test_from": str(d.date.min().date()),
           "test_to": str(d.date.max().date()), "max_h": int(d.h.max())}
    g = d[d.model == model]
    rec["all"] = metrics(g.actual, g.forecast)
    rec["d1_14"] = metrics(g[g.h <= 14].actual, g[g.h <= 14].forecast)
    # Holidays and the day either side: how much of the squared error they carry
    near_hol = g.date.isin(HOL | {x + pd.Timedelta(days=1) for x in HOL} | {x - pd.Timedelta(days=1) for x in HOL})
    e2 = (g.forecast - g.actual) ** 2
    rec["holiday_share_of_sq_error"] = float(e2[near_hol].sum() / e2.sum())
    rec["holiday_share_of_days"] = float(near_hol.mean())
    rec["no_holiday"] = metrics(g[~near_hol].actual, g[~near_hol].forecast)
    rec["holiday"] = metrics(g[near_hol].actual, g[near_hol].forecast)
    # Harness score (the chapter's headline: mean over the four ranges) for the model and each baseline
    summ = RE.summarize(d, RE.DAILY_BUCKETS, "mae" if key in ("incidents", "crashes") else "wmape")
    rec["harness"] = {m: float(summ.loc[m, "score"]) for m in [model] + baselines if m in summ.index}
    rec["baselines"] = {}
    for b in baselines:
        gb = d[d.model == b]
        rec["baselines"][b] = {"all": metrics(gb.actual, gb.forecast), "d1_14": metrics(gb[gb.h <= 14].actual, gb[gb.h <= 14].forecast)}
    # by range
    rng = [(1, 14), (15, 30), (31, 60), (61, 90)] if d.h.max() > 30 else [(1, 7), (8, 14), (15, 30)]
    rec["by_range"] = {}
    for m in [model] + baselines:
        gm = d[d.model == m]
        rec["by_range"][m] = {f"{a}-{b}": metrics(gm[(gm.h >= a) & (gm.h <= b)].actual, gm[(gm.h >= a) & (gm.h <= b)].forecast)["WMAPE"] for a, b in rng}
    OUT[key] = rec

    # ── figure: top = stitched 1-14 days ahead, bottom-left = scatter, bottom-right = error by range ──
    best_b = min(baselines, key=lambda b: rec["baselines"][b]["all"]["WMAPE"])
    s = g[g.h <= 14].sort_values("date")
    sb = d[(d.model == best_b) & (d.h <= 14)].sort_values("date")
    fig = plt.figure(figsize=(4.25, 4.7))
    gs = fig.add_gridspec(2, 2, height_ratios=[1.15, 1], hspace=0.62, wspace=0.42)
    ax = fig.add_subplot(gs[0, :])
    ax.plot(s.date, s.actual * scale, color=ACT, lw=0.8, label="Actual")
    ax.plot(sb.date, sb.forecast * scale, color=BASE, ls=(0, (3, 2)), alpha=0.9, lw=0.6, label=f"Simple guess ({short(best_b)})")
    ax.plot(s.date, s.forecast * scale, color=MOD, lw=0.8, label=f"{short(model)} (selected)")
    ax.set_title(f"(a) {title_line}", pad=20)
    ax.set_ylabel(ylab)
    ax.xaxis.set_major_locator(mdates.MonthLocator(bymonth=[1, 3, 5, 7, 9, 11]))
    ax.xaxis.set_major_formatter(mdates.DateFormatter("%b %y"))
    ax.yaxis.set_major_formatter(matplotlib.ticker.FuncFormatter(lambda v, _: fmt.format(v)))
    if ylim:
        ax.set_ylim(*ylim)
    ax.legend(loc="lower left", bbox_to_anchor=(0, 0.99), ncol=3, borderaxespad=0.1, handlelength=1.6, columnspacing=0.8, fontsize=5.8)
    # scatter (all horizons)
    ax2 = fig.add_subplot(gs[1, 0])
    ax2.scatter(g.actual * scale, g.forecast * scale, s=2, color=MOD, alpha=0.3, linewidths=0)
    lo = np.nanpercentile(np.r_[g.actual, g.forecast], 0.5) * scale
    hi = np.nanpercentile(np.r_[g.actual, g.forecast], 99.7) * scale
    ax2.plot([lo, hi], [lo, hi], color=INK2, lw=0.7, ls="--")
    ax2.set_xlim(lo, hi); ax2.set_ylim(lo, hi)
    ax2.set_xlabel(f"Actual ({unit})"); ax2.set_ylabel(f"Forecast ({unit})")
    ax2.set_title(f"(b) 1-{rec['max_h']} days ahead, R² {rec['all']['R2']:.2f}")
    for _a in (ax2.xaxis, ax2.yaxis):
        _a.set_major_locator(matplotlib.ticker.MaxNLocator(5))
        _a.set_major_formatter(matplotlib.ticker.FuncFormatter(lambda v, _: sfmt(v)))
    ax2.text(0.04, 0.95, "dashed = perfect", transform=ax2.transAxes, va="top", fontsize=6, color=INK2)
    # error by range
    ax3 = fig.add_subplot(gs[1, 1])
    labs = list(rec["by_range"][model].keys())
    x = np.arange(len(labs)); w = 0.38
    vm = [rec["by_range"][model][k] for k in labs]
    vb = [rec["by_range"][best_b][k] for k in labs]
    b1 = ax3.bar(x - w / 2 - 0.01, vm, w, color=MOD, label=short(model))
    b2 = ax3.bar(x + w / 2 + 0.01, vb, w, color=BASE, label="Simple guess")
    for bars in (b1, b2):
        for r in bars:
            ax3.text(r.get_x() + r.get_width() / 2, r.get_height() + 0.15, f"{r.get_height():.1f}", ha="center", va="bottom", fontsize=5, color=INK)
    ax3.set_xticks(x, [f"{k}" for k in labs]); ax3.set_xlabel("Days ahead"); ax3.tick_params(axis="x", labelsize=6)
    ax3.set_ylabel("WMAPE (%)"); ax3.set_title("(c) Error by range")
    ax3.set_ylim(0, max(vm + vb) * 1.6); ax3.grid(axis="x", visible=False)
    ax3.legend(loc="upper left", ncol=1, fontsize=5.8, handlelength=1.0)
    save(fig, key)
    rec["best_baseline"] = best_b
    return rec


def short(name):
    return {"Prophet + holidays": "Prophet with holidays", "Baseline: last year (scaled)": "same day last year",
            "Baseline: weekday average": "weekday average", "Baseline: last week": "same day last week",
            "Derived + calendar ratio": "Derived from traffic", "RandomForest": "Random Forest",
            "Poisson_GLM (no volume)": "Poisson GLM", "Prophet": "Prophet"}.get(name, name)


B3 = ["Baseline: last week", "Baseline: weekday average", "Baseline: last year (scaled)"]
daily_block("traffic", "traffic_study.csv", "Prophet + holidays", B3, "vehicles", "Actual vs forecast, 1-14 days ahead",
            "Vehicles a day", fmt="{:,.0f}", sfmt=lambda v: f"{v/1000:,.0f}k")
daily_block("co2", "emissions_study.csv", "Derived + calendar ratio", B3, "t CO$_2$", "Actual vs forecast, 1-14 days ahead",
            "Tonnes of CO$_2$ a day", fmt="{:,.0f}")
daily_block("incidents", "incident_study_blended.csv", "RandomForest", B3, "incidents", "Actual vs forecast, 1-14 days ahead",
            "Incidents a day", fmt="{:,.0f}")
daily_block("crashes", "incident_study_accident.csv", "Poisson_GLM (no volume)", B3, "crashes", "Actual vs forecast, 1-14 days ahead",
            "Crashes a day", fmt="{:,.0f}")
# Random noise floor for counts: a forecast that knew each day's true expected count exactly would still miss by
# about E|X - lambda| for a Poisson count (~0.8 sqrt(lambda)). Estimated with the model's own forecasts as lambda.
for key in ("incidents", "crashes"):
    d = pd.read_csv(CACHE / OUT[key]["file"]); g = d[d.model == OUT[key]["model"]]
    lam = g.forecast.clip(lower=0.1).values
    rng = np.random.default_rng(1)
    sim = rng.poisson(np.repeat(lam[None, :], 200, axis=0))
    OUT[key]["poisson_floor_MAE"] = float(np.abs(sim - lam).mean())
    OUT[key]["poisson_floor_R2_ceiling"] = float(1 - lam.mean() / g.actual.var())  # variance a perfect-mean forecast cannot explain

# ── Vehicle mix: heavy-vehicle share (Class 2 + 3), 1-14 days ahead ────────
fm = pd.read_csv(CACHE / "fleet_mix_study.csv", parse_dates=["date"])
rec = {"model": "Prophet + holidays", "origins": int(fm.origin.nunique()), "test_from": str(fm.date.min().date()), "test_to": str(fm.date.max().date())}
for m in ["Prophet + holidays", "Baseline: weekday average", "Baseline: last week", "Baseline: last year (scaled)"]:
    g = fm[fm.model == m]
    rec[m] = {"aitchison": float(g.aitchison.mean()), "heavy": metrics(g.heavy_a * 100, g.heavy_f * 100),
              "c1": metrics(g.a1 * 100, g.f1 * 100), "c2": metrics(g.a2 * 100, g.f2 * 100), "c3": metrics(g.a3 * 100, g.f3 * 100)}
OUT["fleet_mix"] = rec
g = fm[(fm.model == "Prophet + holidays") & (fm.h <= 14)].sort_values("date")
gb = fm[(fm.model == "Baseline: weekday average") & (fm.h <= 14)].sort_values("date")
fig, ax = plt.subplots(figsize=(4.25, 2.4))
ax.plot(g.date, g.heavy_a * 100, color=ACT, lw=0.8, label="Actual")
ax.plot(gb.date, gb.heavy_f * 100, color=BASE, lw=0.6, ls=(0, (3, 2)), label="Simple guess (weekday average)")
ax.plot(g.date, g.heavy_f * 100, color=MOD, lw=0.8, label="Prophet with holidays (selected)")
ax.set_ylabel("Class 2 + 3, % of traffic")
ax.set_title("Heavy-vehicle share, actual vs forecast 1-14 days ahead", pad=16)
ax.xaxis.set_major_locator(mdates.MonthLocator(bymonth=[1, 3, 5, 7, 9, 11])); ax.xaxis.set_major_formatter(mdates.DateFormatter("%b %y"))
ax.legend(loc="lower left", bbox_to_anchor=(0, 0.99), ncol=3, borderaxespad=0.1, fontsize=5.8, handlelength=1.6, columnspacing=0.8)
save(fig, "fleet_mix")

# ── 48-hour hourly forecast ─────────────────────────────────────────────────
ds = np.load(H48 / "dataset.npz", allow_pickle=True)
ts = pd.to_datetime(ds["ts"])
P = {k: np.load(H48 / f"preds_test_{k}.npz") for k in ("stacked", "profile", "snaive")}
comp = P["stacked"]["complete"]
tr = P["stacked"]["truth"]
rec = {"origins": int(np.unique(P["stacked"]["origins"]).size), "series": int(np.unique(P["stacked"]["series"]).size),
       "first": str(ts[P["stacked"]["origins"].min()].date()), "last": str(ts[P["stacked"]["origins"].max()].date())}
for k, z in P.items():
    a = tr[comp].sum(axis=2).ravel(); f = z["pred"][comp].sum(axis=2).ravel()   # series-hour totals (3 classes)
    rec[k] = {"series_hour": metrics(a, f),
              "by_h": [float(np.abs(z["pred"][comp][:, h, :] - tr[comp][:, h, :]).sum() / tr[comp][:, h, :].sum() * 100) for h in range(48)]}
    b = [(0, 6), (6, 24), (24, 48)]
    rec[k]["bucket_wape"] = [float(np.abs(z["pred"][comp][:, a_:b_, :] - tr[comp][:, a_:b_, :]).sum() / tr[comp][:, a_:b_, :].sum() * 100) for a_, b_ in b]
    rec[k]["score"] = float(np.mean(rec[k]["bucket_wape"]))
# corridor hourly total, hours 1-24 of each daily origin (complete series only, same set for every method)
orig = P["stacked"]["origins"]
rows = []
for o in np.unique(orig):
    sel = (orig == o) & comp
    for h in range(24):
        rows.append({"t": ts[o] + pd.Timedelta(hours=h), "actual": tr[sel][:, h, :].sum(),
                     **{k: P[k]["pred"][sel][:, h, :].sum() for k in P}})
C = pd.DataFrame(rows).sort_values("t")
rec["corridor_hourly"] = {k: metrics(C.actual, C[k]) for k in P}
OUT["h48"] = rec
w0, w1 = pd.Timestamp("2026-03-02"), pd.Timestamp("2026-03-16")
W = C[(C.t >= w0) & (C.t < w1)]
fig = plt.figure(figsize=(4.25, 4.5))
gs = fig.add_gridspec(2, 1, height_ratios=[1.2, 1], hspace=0.5)
ax = fig.add_subplot(gs[0])
ax.plot(W.t, W.actual, color=ACT, lw=0.8, label="Actual")
ax.plot(W.t, W.profile, color=BASE, lw=0.6, ls=(0, (3, 2)), label="Previous method")
ax.plot(W.t, W.stacked, color=MOD, lw=0.8, label="Stacked LSTM (selected)")
ax.set_title("(a) Actual vs forecast, 2-15 March 2026 (1-24 hours ahead)")
ax.set_ylabel("Vehicles an hour")
ax.xaxis.set_major_locator(mdates.DayLocator(interval=2)); ax.xaxis.set_major_formatter(mdates.DateFormatter("%a %d"))
ax.yaxis.set_major_formatter(matplotlib.ticker.FuncFormatter(lambda v, _: f"{v:,.0f}"))
ax.legend(loc="upper left", ncol=3, fontsize=6)
ax.set_ylim(0, W[["actual", "stacked", "profile"]].max().max() * 1.28)
ax2 = fig.add_subplot(gs[1])
hh = np.arange(1, 49)
ax2.plot(hh, rec["snaive"]["by_h"], color=THIRD, lw=0.9, ls=(0, (1, 1.5)), label="Same hour last week")
ax2.plot(hh, rec["profile"]["by_h"], color=BASE, lw=0.9, ls=(0, (3, 2)), label="Previous method")
ax2.plot(hh, rec["stacked"]["by_h"], color=MOD, lw=1.2, label="Stacked LSTM")
ax2.set_xlabel("Hours ahead"); ax2.set_ylabel("WAPE (%)")
ax2.set_title("(b) Error by hours ahead (139 test days)")
ax2.set_xticks([1, 6, 12, 18, 24, 30, 36, 42, 48]); ax2.set_ylim(0, max(max(rec[k]["by_h"]) for k in P) * 1.45)
ax2.legend(loc="upper center", ncol=3, fontsize=6)
save(fig, "h48")

# ── Congestion: test (12 days to 15 Nov) and the published map vs what happened ──
cj = json.load(open(IN / "congestion_test.json", encoding="utf-8"))

rec = {"test_from": cj["test_from"], "test_to": cj["test_to"], "scored_rows": cj["scored_rows"], "champion": cj["selection"]["champion"],
       "models": {m["model"]: {k: m.get(k) for k in ("score", "accuracy", "macro_f1", "heavy_recall", "severe_recall", "bucket_f1")} for m in cj["models"]},
       "per_class": cj["per_class"], "ci_vs_baseline": cj["selection"].get("vs_best_baseline_ci")}
ph = cj["per_horizon"]
hz = np.array([p["horizon"] for p in ph])
fig, ax = plt.subplots(figsize=(4.25, 2.6))
# The selected model is whatever this test chose (3 Dec 2026: it used to be hard-coded as the Stacked LSTM, so a test
# that did not score it drew a legend entry with no line). A model this test did not score is left out, not drawn empty.
champ = rec["champion"]
lines = [("Persistence (now)", THIRD, (0, (1, 1.5)), "Persistence (state now)"),
         ("Exit-hour profile", BASE, (0, (3, 2)), "Usual state for that exit and hour"),
         ("XGBoost", "#6250d6", (0, (5, 1.5)), "XGBoost"),
         ("Stacked LSTM", "#1baf7a", (0, (5, 1.5)), "Stacked LSTM")]
lines = [l for l in lines if l[0] != champ] + [(champ, MOD, "-", f"{champ} (selected)")]
for nm, col, ls, lab in lines:
    vals = [p.get(f"{nm} macro_f1") for p in ph]
    if all(v is None for v in vals):
        continue
    y = pd.Series(vals, dtype=float).rolling(6, center=True, min_periods=1).mean()
    ax.plot(hz, y, color=col, ls=ls, lw=1.2 if nm == champ else 0.8, label=lab)
ax.set_xlabel("Hours ahead"); ax.set_ylabel("Balanced score (macro-F1)")
_t0, _t1 = pd.Timestamp(rec["test_from"]), pd.Timestamp(rec["test_to"])
ax.set_title(f"Balanced score by hours ahead, {_t0:%d}-{_t1:%d %b %Y} (6-hour average)".replace(" 0", " "))
ax.set_xticks([1, 24, 48, 72, 96, 120, 144, 168]); ax.set_ylim(0.2, 0.72)
ax.legend(loc="lower right", ncol=2, fontsize=6)
save(fig, "congestion_horizon")
# published map vs actual (gold.v_congestion_forecast_score, already scored on active hours)
L = pd.read_csv(IN / "cong_live.csv")

L["base_ts"] = pd.to_datetime(L.base_ts); L["target_ts"] = pd.to_datetime(L.target_ts)
cands = L.groupby("base_ts").size()
cands = cands[cands >= 20 * 24].index
cands = [b for b in cands if b.hour in (4, 5, 6) and b.dayofweek < 5]
base = cands[0] if cands else L.base_ts.min()
X = L[L.base_ts == base]
order = (pd.read_csv(IN / "segments_order.csv").segment_name.tolist() if (IN / "segments_order.csv").exists()
         else sorted(X.segment_name.unique()))
lv = {"Low": 0, "Med": 1, "High": 2}
_lab = (pd.read_csv(IN / "segments_order.csv").set_index("segment_name").label.to_dict() if (IN / "segments_order.csv").exists() else {})
fig, axs = plt.subplots(2, 1, figsize=(4.25, 5.9), sharex=True)
cmap = ListedColormap(["#d9ead3", "#f6c36b", "#d9534f"])
for ax, col, ttl in [(axs[0], "shown_state", "Forecast shown on the map"), (axs[1], "actual_state", "What happened (live Waze)")]:
    Mx = X.pivot_table(index="segment_name", columns="hours_ahead", values=col, aggfunc="first").reindex(order)
    ax.imshow(Mx.apply(lambda c: c.map(lv)).astype(float).values, aspect="auto", cmap=cmap, vmin=0, vmax=2, interpolation="nearest")
    ax.set_title(ttl, fontsize=7.5)
    hours = [(base + pd.Timedelta(hours=int(h))).strftime("%H") for h in Mx.columns]
    ax.set_xticks(range(0, len(hours), 3), [hours[i] for i in range(0, len(hours), 3)])
    ax.grid(False)
    ax.set_yticks(range(len(order)), [_lab.get(o, o) for o in order], fontsize=5.8)
axs[1].set_xlabel("Hour of day")
acc_day = float((X.shown_state == X.actual_state).mean())
fig.suptitle(f"Map made at {base:%H:%M}, {base:%a %d %b %Y}, next 24 hours: {acc_day*100:.0f}% of exit-hours correct",
             x=0.02, ha="left", fontsize=7.5, fontweight="bold")
from matplotlib.patches import Patch
fig.legend(handles=[Patch(color="#d9ead3", label="Low (20+ km/h)"), Patch(color="#f6c36b", label="Med (10-20 km/h)"),
                    Patch(color="#d9534f", label="High (under 10 km/h)")], loc="lower center", ncol=3, bbox_to_anchor=(0.55, 0.0), fontsize=6)
fig.subplots_adjust(bottom=0.1, top=0.915, hspace=0.14, left=0.33)
save(fig, "congestion_day")
rec["map_day"] = {"base": str(base), "accuracy": acc_day}
OUT["congestion"] = rec


# ── Event surge: the 47 walk-forward test nights ───────────────────────────
E = pd.read_csv(CACHE / "event_study.csv", parse_dates=["date"])
EJ = json.load(open(CACHE / "event_study.json", encoding="utf-8"))
NAMES = {1: "No adjustment", 2: "Flat uplift", 3: "Per-exit uplift", 8: "Gradient Boosting", 20: "Served"}
rec = {"test_nights": int(E.date.nunique()), "table": EJ["table"], "intervals": EJ.get("intervals"), "champion": EJ.get("champion")}
for m in (1, 2, 3, 8, 20):
    g = E[E.m == m]
    rec[NAMES[m]] = {"near": metrics(g[g.near].v, g[g.near].pred), "venue_exit": metrics(g[g.anchor].v, g[g.anchor].pred),
                     "all": metrics(g.v, g.pred)}
    nt = g[g.near].groupby("date")[["v", "pred"]].sum()
    rec[NAMES[m]]["near_night_total"] = metrics(nt.v, nt.pred)
OUT["events"] = rec
a20 = E[(E.m == 20) & E.anchor].sort_values("date").reset_index(drop=True)
a1 = E[(E.m == 1) & E.anchor].set_index("date").pred
fig = plt.figure(figsize=(4.25, 4.6))
gs = fig.add_gridspec(2, 1, height_ratios=[1.25, 1], hspace=0.6)
ax = fig.add_subplot(gs[0])
x = np.arange(len(a20))
ax.vlines(x, np.minimum(a20.v, a20.pred), np.maximum(a20.v, a20.pred), color="#c9c8c2", lw=0.8, zorder=1)
ax.scatter(x, a20.date.map(a1), s=10, marker="_", color=BASE, lw=1.2, label="Normal day", zorder=2)
ax.scatter(x, a20.pred, s=7, color=MOD, label="Forecast", zorder=3)
ax.scatter(x, a20.v, s=6, color=ACT, marker="D", label="Actual", zorder=4)
step = max(1, len(x) // 9)
ax.set_xticks(x[::step], [d.strftime("%b %y") for d in a20.date[::step]])
ax.set_ylabel("Vehicles a day")
ax.yaxis.set_major_formatter(matplotlib.ticker.FuncFormatter(lambda v, _: f"{v:,.0f}"))
ax.set_title(f"(a) Venue exit on each of the {len(a20)} test nights", pad=16)
ax.legend(loc="lower left", bbox_to_anchor=(0, 0.99), ncol=3, borderaxespad=0.1, fontsize=6)
ax.grid(axis="x", visible=False)
ax2 = fig.add_subplot(gs[1])
groups = [("Venue exit", "venue_exit"), ("All exits near the venue", "near")]
meths = [("No adjustment", BASE, "No adjustment"), ("Served", MOD, "Selected method"), ("Gradient Boosting", "#6250d6", "Gradient Boosting")]
w = 0.26
for i, (mk, col, lab) in enumerate(meths):
    vals = [rec[mk][gk]["WMAPE"] for _, gk in groups]
    bars = ax2.bar(np.arange(2) + (i - 1) * (w + 0.02), vals, w, color=col, label=lab)
    for r in bars:
        ax2.text(r.get_x() + r.get_width() / 2, r.get_height() + 0.25, f"{r.get_height():.1f}", ha="center", va="bottom", fontsize=5.5)
ax2.set_xticks(np.arange(2), [g for g, _ in groups]); ax2.set_ylabel("WMAPE (%)")
ax2.set_ylim(0, max(rec[m][g]["WMAPE"] for m, _, _ in meths for _, g in groups) * 1.45)
ax2.set_title("(b) Error on the test nights"); ax2.grid(axis="x", visible=False)
ax2.legend(loc="upper right", ncol=3, fontsize=6)
save(fig, "events")

# ── Incident severity: confusion matrix on the held-out crashes ─────────────
SV = pd.read_csv(IN / "sev.csv")
labs3 = ["Property damage", "Injury", "Fatal"]
cm = pd.crosstab(SV.a, SV.p).reindex(index=[0, 1, 2], columns=[0, 1, 2], fill_value=0).values
rec = {"n": int(len(SV)), "from": str(SV.incident_date.min()), "to": str(SV.incident_date.max()), "cm": cm.tolist(),
       "accuracy": float(np.trace(cm) / cm.sum())}
rec["recall"] = [float(cm[i, i] / cm[i].sum()) if cm[i].sum() else None for i in range(3)]
rec["precision"] = [float(cm[i, i] / cm[:, i].sum()) if cm[:, i].sum() else None for i in range(3)]
f1 = [2 * p * r / (p + r) if p and r else 0.0 for p, r in zip(rec["precision"], rec["recall"])]
rec["f1"] = f1; rec["macro_f1"] = float(np.mean(f1)); rec["majority_accuracy"] = float(cm[0].sum() / cm.sum())
OUT["severity"] = rec
fig, ax = plt.subplots(figsize=(3.1, 2.5))
pct = cm / cm.sum(axis=1, keepdims=True)
ax.imshow(pct, cmap=ListedColormap(["#eef4fc", "#cde2fb", "#9ec5f4", "#5598e7", "#256abf", "#104281"]), vmin=0, vmax=1)
for i in range(3):
    for j in range(3):
        ax.text(j, i, f"{cm[i, j]:,}\n({pct[i, j]*100:.0f}%)", ha="center", va="center", fontsize=6.5,
                color="white" if pct[i, j] > 0.55 else INK)
ax.set_xticks(range(3), ["Property\ndamage", "Injury", "Fatal"]); ax.set_yticks(range(3), ["Property\ndamage", "Injury", "Fatal"])
ax.set_xlabel("Predicted severity"); ax.set_ylabel("Actual severity"); ax.grid(False)
ax.set_title(f"{cm.sum():,} test crashes (row %)", fontsize=7.5)
save(fig, "severity")

# ── Response time: predicted vs actual on held-out breakdown dispatches ─────
R = pd.read_csv(IN / "resp.csv")
rec = {"n": int(len(R)), "from": str(R.event_date.min()), "to": str(R.event_date.max()), "all": metrics(R.a, R.p),
       "median_abs_error": float((R.p - R.a).abs().median()), "actual_median": float(R.a.median()),
       "share_over_60": float((R.a > 60).mean()), "share_within_10": float(((R.p - R.a).abs() <= 10).mean())}
q = pd.qcut(R.p, 8, duplicates="drop")
gq = R.groupby(q, observed=True).agg(p=("p", "median"), a_med=("a", "median"), a25=("a", lambda s: s.quantile(.25)),
                                      a75=("a", lambda s: s.quantile(.75)), n=("a", "size"))
rec["by_band"] = gq.reset_index(drop=True).to_dict(orient="records")
OUT["response"] = rec
fig, ax = plt.subplots(figsize=(4.25, 2.5))
xx = np.arange(len(gq))
ax.fill_between(xx, gq.a25, gq.a75, color="#cde2fb", label="Middle half of actual waits")
ax.plot(xx, gq.a_med, color=ACT, marker="D", ms=2.5, lw=0.9, label="Actual median")
ax.plot(xx, gq.p, color=MOD, marker="o", ms=2.5, lw=1.0, label="Predicted")
ax.set_xticks(xx, [f"{v:.0f}" for v in gq.p]); ax.set_xlabel("8 equal groups of dispatches, labelled by predicted wait (minutes)")
ax.set_ylabel("Minutes"); ax.set_title(f"Predicted vs actual wait, {len(R):,} test dispatches")
ax.legend(loc="upper left", ncol=3, fontsize=6); ax.set_ylim(0, max(gq.a75.max(), gq.p.max()) * 1.35)
save(fig, "response")

json.dump(OUT, open(HERE / "metrics.json", "w"), indent=1, default=str)
print("ok", list(OUT))
