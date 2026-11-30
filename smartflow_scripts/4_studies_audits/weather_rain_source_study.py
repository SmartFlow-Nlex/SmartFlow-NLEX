#!/usr/bin/env python3
"""
Which model's rain should the hourly weather job keep using? (30 Nov 2026)

The 2020-Oct 2026 history labels each exit's rain with the model it was read from: ERA5 at about half the exits,
Open-Meteo's default blend ("best_match") at the rest. Since late October the hourly job (fetch_weather_open_meteo.py)
writes the default blend at every exit, because ERA5 is about 5 days late. This scores the three candidates the job
could use -- ERA5, the default blend, and JMA -- for the same exits and days, against references that are none of
them: NASA POWER (IMERG-based rain, local days) at every exit, and the NOAA stations (Clark International, Science
Garden) at the exits within 15 km, up to 24 Aug 2025 when NOAA's record ends there. Period: 2022-01-01 (the start of
the forecast archive used for the blend and JMA) to the last day every source has.

Scores per candidate: Pearson correlation of daily totals; total ratio (candidate / reference: 1 = same amount);
wet-day detection (reference >= 1 mm: share the candidate also called wet) and false alarms (candidate >= 1 mm on a
reference-dry day). Read-only; writes a report under _work/logs/weather_validation.

Usage, from smartflow_scripts:  python 4_studies_audits/weather_rain_source_study.py
"""
from __future__ import annotations

import sys
from datetime import date, timedelta
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "config"))
sys.path.insert(0, str(ROOT / "1_data_loading" / "weather"))
from db import PG  # noqa: E402
import psycopg2  # noqa: E402
import weather_refs as refs  # noqa: E402

HF_API = "https://historical-forecast-api.open-meteo.com/v1/forecast"
START = date(2022, 1, 1)
OUT = ROOT / "_work" / "logs" / "weather_validation"
WET = 1.0


def forecast_archive(points, model: str, end: date) -> dict[str, pd.DataFrame]:
    """Hourly rain of one Open-Meteo forecast model, archived, per exit -> daily local and UTC totals (24 h only)."""
    parts = {n: [] for n, _, _ in points}
    y0 = START
    while y0 <= end:
        y1 = min(date(y0.year, 12, 31), end)
        r = refs._get(HF_API, {"latitude": ",".join(f"{la:.4f}" for _, la, _ in points),
                               "longitude": ",".join(f"{lo:.4f}" for _, _, lo in points),
                               "start_date": (y0 - timedelta(days=1)).isoformat(), "end_date": y1.isoformat(),
                               "hourly": "precipitation", "models": model, "timezone": "GMT"})
        data = r.json()
        for (n, _, _), d in zip(points, data if isinstance(data, list) else [data]):
            h = d["hourly"]
            parts[n].append(pd.DataFrame({"ts": pd.to_datetime(h["time"]), "r": h["precipitation"]}))
        y0 = date(y0.year + 1, 1, 1)
    out = {}
    for n, ps in parts.items():
        h = pd.concat(ps).drop_duplicates("ts").dropna()
        days = {}
        for tag, shift in (("loc", 8), ("utc", 0)):
            g = h.assign(date=(h["ts"] + pd.Timedelta(hours=shift)).dt.normalize()).groupby("date")["r"].agg(["sum", "size"])
            days[f"r_{tag}"] = g.loc[g["size"] == 24, "sum"]
        out[n] = pd.DataFrame(days)
    return out


def scores(cand: pd.Series, ref: pd.Series) -> dict:
    j = pd.concat([cand.rename("c"), ref.rename("r")], axis=1).dropna()
    wet, dry = j["r"] >= WET, j["r"] < WET
    return {"days": len(j), "corr": j["c"].corr(j["r"]), "ratio": j["c"].sum() / j["r"].sum() if j["r"].sum() else None,
            "wet_found": ((j["c"] >= WET) & wet).sum() / wet.sum() if wet.sum() else None,
            "false_alarm": ((j["c"] >= WET) & dry).sum() / dry.sum() if dry.sum() else None}


def main() -> int:
    conn = psycopg2.connect(**PG) if isinstance(PG, dict) else psycopg2.connect(PG)
    conn.set_session(readonly=True)
    cur = conn.cursor()
    cur.execute("""SELECT location_name, avg(latitude)::float, avg(longitude)::float,
                          mode() WITHIN GROUP (ORDER BY rainfall_source) FILTER (WHERE timestamp_utc < '2026-10-01')
                   FROM public.hourly_weather WHERE timestamp_utc < '2026-01-01' GROUP BY 1 ORDER BY 2""")
    rows = cur.fetchall()
    points = [(n, la, lo) for n, la, lo, _ in rows]
    stored_src = {n: s for n, _, _, s in rows}

    era5 = refs.era5_daily(points)
    end = min(e["date"].max() for e in era5.values()).date()
    cands = {"ERA5": {n: e.set_index("date")[["r_loc", "r_utc"]] for n, e in era5.items()},
             "default blend": forecast_archive(points, "best_match", end),
             "JMA": forecast_archive(points, "jma_seamless", end)}

    recs = []
    for n, la, lo in points:
        power = refs.power_daily(n, la, lo).set_index("date")["rain_mm"]
        near = refs.nearest_station(la, lo)
        station = None
        if near:
            g = refs.gsod_daily(near[0]).set_index("date")
            g = g[g["rain_full_day"]]["rain_mm"]
            station = g.copy(); station.index = station.index - pd.Timedelta(days=1)   # NOAA day D = UTC day D-1
        for cname, per in cands.items():
            c = per[n]
            c = c[(c.index >= pd.Timestamp(START)) & (c.index <= pd.Timestamp(end))]
            recs.append({"exit": n, "stored": stored_src[n], "candidate": cname, "reference": "NASA POWER", **scores(c["r_loc"], power)})
            if station is not None:
                recs.append({"exit": n, "stored": stored_src[n], "candidate": cname, "reference": f"NOAA {near[0][:5]}",
                             **scores(c["r_utc"], station)})
    df = pd.DataFrame(recs)
    OUT.mkdir(parents=True, exist_ok=True)
    df.to_csv(OUT / "rain_source_study_by_exit.csv", index=False)

    def table(sub: pd.DataFrame) -> list[str]:
        g = sub.groupby("candidate")[["corr", "ratio", "wet_found", "false_alarm"]].mean()
        return ["| candidate | correlation | total ratio | wet days found | false alarms |", "|---|---:|---:|---:|---:|",
                *[f"| {i} | {r['corr']:.3f} | {r['ratio']:.2f} | {r['wet_found']:.1%} | {r['false_alarm']:.1%} |" for i, r in g.iterrows()]]

    lines = [f"# Rain source study ({START} to {end})", "",
             "Mean over exits of each daily score. Higher correlation and wet days found are better, false alarms lower,"
             " total ratio closest to 1.", "",
             "## Against NASA POWER (all 20 exits)", "", *table(df[df["reference"] == "NASA POWER"]), "",
             "## Against the NOAA stations (exits within 15 km, to 24 Aug 2025)", "", *table(df[df["reference"] != "NASA POWER"]), "",
             "## Exits whose stored history rain is ERA5, against NASA POWER", "",
             *table(df[(df["reference"] == "NASA POWER") & (df["stored"] == "era5")]), "",
             f"Per exit: rain_source_study_by_exit.csv. Exits by stored rain source: "
             f"{sum(s == 'era5' for s in stored_src.values())} ERA5, {sum(s != 'era5' for s in stored_src.values())} default blend."]
    (OUT / "rain_source_study.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines))
    return 0


if __name__ == "__main__":
    sys.exit(main())
