#!/usr/bin/env python3
"""
Validate public.hourly_weather: the weather the models train on (30 Nov 2026, user: the hourly ingested weather
"should be validated because it is considered historical data").

Every hour the weather job adds what Open-Meteo's models said about the hour just finished. Measurements and other
analyses of that hour arrive days later, so the check runs later too: weekly, as the first step of the Sunday batch
(.github/workflows/weekly-retrain.yml), and once over the 2020-2026 history. It fills the validation columns the
table was built with and never used (until now every row said 'pending'). It never changes a weather value, and it
never touches validation_notes (the hourly job's undo marker).

Checks, per hour:
  range      every value physically possible (temperature 10-45 C, rain 0-150 mm/h, wind 0-250 km/h, gusts 0-350,
             humidity 1-100 %, dew point 0-35 C, pressure 870-1085 hPa). Catches broken values, not unusual weather.
  temporal   a temperature spike: more than 5 C away from BOTH neighbouring hours, in opposite directions, or a
             pressure spike of more than 4 hPa the same way; and a temperature stuck at one value for 12 hours or
             more. (Not 6: on calm humid nights the models hold one value to 0.1 C for 6-11 hours while humidity keeps
             moving, 833 times in 2020-2026; a tropical day always moves the temperature within 12 hours.)
  cross-var  the variables agree with each other: dew point not above the temperature, gusts not below the mean wind,
             humidity within 20 points of what temperature and dew point give (Magnus formula). These fail almost only
             where two variables of an hour come from different models (checked 30 Nov 2026: 98% of gust/wind and all
             dew-point/temperature conflicts), so they lower the quality score and are listed, but do not flag the hour.
Checks, per exit and day, against references that are not the source of the stored rows (weather_refs.py):
  NASA POWER (MERRA-2 temperature, IMERG-based rain) and ERA5 (ECMWF reanalysis) for every exit, local days; the NOAA
  station within 15 km where there is one (Clark International for Mexico-Sta. Ines, Science Garden for
  Balintawak-Meycauayan), up to 24 Aug 2025 when NOAA's record for the area ends. ERA5 is not used for rain at an
  exit-day whose stored rain IS ERA5 (about half the 2020-Oct 2026 history): a source cannot check itself.
  temperature  the day's mean agrees when within 3 C of the reference after removing that exit's usual offset from
               it (the median difference over the whole record: a 50 km grid cell or a station 5 km away is not the
               same spot, and the offset is steady: 0.2-2.0 C by exit).
  rain         gross disagreement only: under 1 mm against 20 mm or more, either way. A day's rain at one point and
               on a 50 km grid, or at a station 6 km away, differ a lot in tropical storms; only that kind of gap is
               evidence. A station's partial-day total counts as "at least this much fell"; only whole-day totals
               count as "dry". NOAA's day D is the 24 h ending 08:00 Manila on D, so it is compared with UTC day D-1.

Result, per hour:
  validation_status   flagged: a range failure, a temporal failure, or a day whose temperature or rain disagrees
                      with EVERY reference when there are at least two of them. One reference alone is not enough
                      to throw an hour away (it may be the one that is wrong): that is recorded ("..._only"), not
                      flagged;
                      pending: nothing wrong yet, but no reference has published the day yet (NASA POWER is about
                      5 days behind), so the next weekly run checks it again;
                      passed: otherwise.
  range_check_passed, temporal_check_passed, cross_var_check_passed   each check family
  consensus_agreement  the share of the day's reference comparisons that agreed (NULL: no reference yet)
  quality_score        the mean of the three check families (1/0) and consensus_agreement where there is one
  failed_checks        what failed, e.g. ["temp_spike", "gust_below_wind", "rain_vs_power_only"]
  validation_version, validated_at

Usage, from smartflow_scripts:
  python 1_data_loading/weather/validate_weather.py                 dry run: check the rows still pending, report
  python 1_data_loading/weather/validate_weather.py --all           dry run over every row (the whole history)
  python 1_data_loading/weather/validate_weather.py --write         write the results (the weekly batch)
  python 1_data_loading/weather/validate_weather.py --all --write   write them for the whole history
  python 1_data_loading/weather/validate_weather.py --undo          set every row this script checked back to pending
  --offline  use only the cached references (no network)    --report DIR  where the report goes
"""
from __future__ import annotations

import argparse
import json
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd
import psycopg2
from psycopg2.extras import execute_values

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]                                            # smartflow_scripts
sys.path.insert(0, str(ROOT / "config"))
sys.path.insert(0, str(HERE))
from db import PG  # noqa: E402
import weather_refs as refs  # noqa: E402

VERSION = "wxqc-1"
DEFAULT_REPORT = ROOT / "_work" / "logs" / "weather_validation"

RANGES = {  # column -> (min, max): physically possible on this corridor, generous on purpose
    "temperature": (10, 45), "rainfall": (0, 150), "wind_speed": (0, 250), "wind_gusts": (0, 350),
    "humidity": (1, 100), "dew_point": (0, 35), "surface_pressure": (870, 1085),
}
TEMP_SPIKE_C = 5.0
PRESSURE_SPIKE_HPA = 4.0
STUCK_HOURS = 12
DEW_ABOVE_TEMP_C = 0.5
GUST_BELOW_WIND_KMH = 1.0
RH_MISMATCH_PTS = 20.0
TEMP_AGREE_C = 3.0
RAIN_WET_MM = 20.0
RAIN_DRY_MM = 1.0

COLS = ["timestamp_utc", "temperature", "rainfall", "wind_speed", "wind_gusts", "humidity", "dew_point",
        "surface_pressure", "rainfall_source", "validation_status", "validation_version"]


def say(msg: str = "") -> None:
    print(msg, flush=True)


def connect():
    return psycopg2.connect(**PG) if isinstance(PG, dict) else psycopg2.connect(PG)


# ── per-hour checks ────────────────────────────────────────────────────────────────────────────────────────────────

def hourly_checks(df: pd.DataFrame) -> pd.DataFrame:
    """Adds range_ok, temporal_ok, cross_ok and fails (a list per row). df: one exit, hourly, sorted, no gaps."""
    fails = [[] for _ in range(len(df))]

    def mark(mask: pd.Series, code: str) -> None:
        for i in np.flatnonzero(mask.to_numpy()):
            fails[i].append(code)

    range_bad = pd.Series(False, index=df.index)
    for col, (lo, hi) in RANGES.items():
        bad = df[col].notna() & ((df[col] < lo) | (df[col] > hi))
        mark(bad, f"range_{col}")
        range_bad |= bad

    t, p = df["temperature"], df["surface_pressure"]
    one_h = pd.Timedelta(hours=1)
    contiguous_prev = df["timestamp_utc"].diff() == one_h
    contiguous_next = df["timestamp_utc"].diff(-1) == -one_h

    def spike(s: pd.Series, limit: float) -> pd.Series:
        up, down = s - s.shift(1), s - s.shift(-1)
        return contiguous_prev & contiguous_next & (up.abs() > limit) & (down.abs() > limit) & (np.sign(up) == np.sign(down))

    t_spike, p_spike = spike(t, TEMP_SPIKE_C), spike(p, PRESSURE_SPIKE_HPA)
    run_id = (t.ne(t.shift()) | ~contiguous_prev).cumsum()
    stuck = t.groupby(run_id).transform("size") >= STUCK_HOURS
    mark(t_spike, "temp_spike"); mark(p_spike, "pressure_spike"); mark(stuck, "temp_stuck")
    temporal_bad = t_spike | p_spike | stuck

    td = df["dew_point"]
    rh_calc = 100 * np.exp(17.625 * td / (243.04 + td)) / np.exp(17.625 * t / (243.04 + t))
    dew_bad = td > t + DEW_ABOVE_TEMP_C
    gust_bad = df["wind_gusts"] < df["wind_speed"] - GUST_BELOW_WIND_KMH
    rh_bad = (rh_calc - df["humidity"]).abs() > RH_MISMATCH_PTS
    mark(dew_bad, "dew_point_above_temp"); mark(gust_bad, "gust_below_wind"); mark(rh_bad, "humidity_mismatch")
    cross_bad = dew_bad | gust_bad | rh_bad

    out = df.copy()
    out["range_ok"], out["temporal_ok"], out["cross_ok"] = ~range_bad, ~temporal_bad, ~cross_bad
    out["fails"] = fails
    return out


# ── per-day reference checks ───────────────────────────────────────────────────────────────────────────────────────

def daily_ours(df: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Complete (24-hour) days only: local (UTC+8) days for NASA POWER, UTC days for NOAA."""
    ts = df["timestamp_utc"].dt.tz_convert("UTC").dt.tz_localize(None)
    loc = df.assign(d=(ts + pd.Timedelta(hours=8)).dt.normalize()).groupby("d").agg(
        t=("temperature", "mean"), r=("rainfall", "sum"), h=("temperature", "size"),
        rs=("rainfall_source", lambda s: s.mode().iat[0] if len(s) else None))
    utc = df.assign(d=ts.dt.normalize()).groupby("d").agg(
        t=("temperature", "mean"), r=("rainfall", "sum"), h=("temperature", "size"))
    return loc[loc.h == 24], utc[utc.h == 24]


def rain_verdict(ours: float, ref: float, ref_is_lower_bound: bool) -> bool | None:
    """True agree, False gross disagreement, None the reference cannot say (a partial-day total that is small)."""
    if pd.isna(ref):
        return None
    if ours < RAIN_DRY_MM and ref >= RAIN_WET_MM:
        return False
    if ours >= RAIN_WET_MM and ref < RAIN_DRY_MM:
        return None if ref_is_lower_bound else False
    return True


def reference_days(name: str, lat: float, lon: float, loc_days: pd.DataFrame, utc_days: pd.DataFrame,
                   hist_loc: pd.DataFrame, hist_utc: pd.DataFrame, era5: pd.DataFrame | None, offline: bool) -> pd.DataFrame:
    """Per local day: agree count, total count, flag codes, warning codes. hist_*: the exit's whole record of complete
    days, for its usual offset from each reference."""
    power = refs.power_daily(name, lat, lon, offline=offline).set_index("date")
    near = refs.nearest_station(lat, lon)
    station = refs.gsod_daily(near[0], offline=offline).set_index("date") if near else None

    p_hist = hist_loc.join(power, how="inner")
    p_off = float((p_hist["t"] - p_hist["t2m_c"]).median()) if len(p_hist) else 0.0
    e5 = era5.set_index("date") if era5 is not None and not era5.empty else pd.DataFrame(columns=["t_loc", "r_loc"])
    e_hist = hist_loc.join(e5, how="inner").dropna(subset=["t_loc"])
    e_off = float((e_hist["t"] - e_hist["t_loc"]).median()) if len(e_hist) else 0.0
    s_off = 0.0
    if station is not None:
        s_hist = hist_utc.join(station, how="inner").dropna(subset=["tmean_c"])
        s_off = float((s_hist["t"] - s_hist["tmean_c"]).median()) if len(s_hist) >= 30 else None

    rows = []
    for d, o in loc_days.iterrows():
        temp_votes, rain_votes, codes = [], [], []
        if d in power.index:
            pr = power.loc[d]
            if pd.notna(pr["t2m_c"]):
                temp_votes.append(("power", abs(o["t"] - pr["t2m_c"] - p_off) <= TEMP_AGREE_C))
            v = rain_verdict(o["r"], pr["rain_mm"], False)
            if v is not None:
                rain_votes.append(("power", v))
        if d in e5.index:
            er = e5.loc[d]
            if pd.notna(er["t_loc"]):
                temp_votes.append(("era5", abs(o["t"] - er["t_loc"] - e_off) <= TEMP_AGREE_C))
            if o["rs"] != "era5":                               # stored rain that IS ERA5 cannot be checked by ERA5
                v = rain_verdict(o["r"], er["r_loc"], False)
                if v is not None:
                    rain_votes.append(("era5", v))
        if station is not None:
            # the station's temperature: the UTC day overlapping most of this local day (same date)
            if s_off is not None and d in station.index and d in utc_days.index and pd.notna(station.loc[d, "tmean_c"]):
                temp_votes.append(("noaa", abs(utc_days.loc[d, "t"] - station.loc[d, "tmean_c"] - s_off) <= TEMP_AGREE_C))
            # the station's rain for date D+1 covers UTC day D; compared with UTC day D (the one starting 8 h before)
            nxt = d + pd.Timedelta(days=1)
            if nxt in station.index and d in utc_days.index:
                st = station.loc[nxt]
                v = rain_verdict(utc_days.loc[d, "r"], st["rain_mm"], not bool(st["rain_full_day"]))
                if v is not None:
                    rain_votes.append(("noaa", v))
        votes = temp_votes + rain_votes
        if not votes:
            rows.append((d, None, None, [], False)); continue
        flagged = False
        for var, vs in (("temp", temp_votes), ("rain", rain_votes)):
            bad = [src for src, ok in vs if not ok]
            if not bad:
                continue
            every = len(vs) >= 2 and len(bad) == len(vs)          # every reference, and at least two of them
            codes.append(f"{var}_vs_" + "_".join(bad) + ("" if every else "_only"))
            flagged |= every
        rows.append((d, sum(ok for _, ok in votes), len(votes), codes, flagged))
    return pd.DataFrame(rows, columns=["d", "agree", "votes", "codes", "day_flagged"]).set_index("d")


# ── one exit ───────────────────────────────────────────────────────────────────────────────────────────────────────

def validate_exit(cur, name: str, lat: float, lon: float, only_pending: bool, offline: bool,
                  era5: pd.DataFrame | None = None) -> pd.DataFrame:
    cur.execute(f"SELECT {', '.join(COLS)} FROM public.hourly_weather WHERE location_name = %s ORDER BY timestamp_utc",
                (name,))
    df = pd.DataFrame(cur.fetchall(), columns=COLS)
    for c in RANGES:
        df[c] = pd.to_numeric(df[c], errors="coerce").astype(float)
    df["timestamp_utc"] = pd.to_datetime(df["timestamp_utc"], utc=True)
    df = hourly_checks(df)
    hist_loc, hist_utc = daily_ours(df)
    todo = df[(df["validation_status"] == "pending") | (df["validation_version"] != VERSION)] if only_pending else df
    if todo.empty:
        return todo
    t_loc, t_utc = daily_ours(df[df["timestamp_utc"] >= todo["timestamp_utc"].min() - pd.Timedelta(days=2)])
    days = reference_days(name, lat, lon, t_loc, t_utc, hist_loc, hist_utc, era5, offline)

    ts = todo["timestamp_utc"].dt.tz_convert("UTC").dt.tz_localize(None)
    local_day = (ts + pd.Timedelta(hours=8)).dt.normalize()
    j = days.reindex(local_day.to_numpy())
    out = todo.copy()
    out["consensus"] = np.where(j["votes"].fillna(0).to_numpy() > 0,
                                j["agree"].to_numpy(dtype=float) / j["votes"].replace(0, np.nan).to_numpy(dtype=float), np.nan)
    out["fails"] = [f + (c if isinstance(c, list) else []) for f, c in zip(out["fails"], j["codes"])]
    day_flag = j["day_flagged"].astype("boolean").fillna(False).to_numpy(dtype=bool)
    hour_flag = ~(out["range_ok"] & out["temporal_ok"]).to_numpy()
    has_ref = ~np.isnan(out["consensus"].to_numpy(dtype=float))
    out["status"] = np.where(hour_flag | day_flag, "flagged", np.where(has_ref, "passed", "pending"))
    parts = np.column_stack([out["range_ok"], out["temporal_ok"], out["cross_ok"]]).astype(float)
    cons = out["consensus"].to_numpy(dtype=float)
    out["quality"] = np.where(has_ref, (parts.sum(1) + np.nan_to_num(cons)) / 4, parts.mean(1)).round(3)
    out["location_name"] = name
    return out


WRITE_SQL = """
UPDATE public.hourly_weather h SET
  validation_status = v.status, quality_score = v.quality, range_check_passed = v.range_ok,
  temporal_check_passed = v.temporal_ok, cross_var_check_passed = v.cross_ok, consensus_agreement = v.consensus,
  failed_checks = v.fails::jsonb, validation_version = v.version, validated_at = v.at
FROM (VALUES %s) AS v(location_name, ts, status, quality, range_ok, temporal_ok, cross_ok, consensus, fails, version, at)
WHERE h.location_name = v.location_name AND h.timestamp_utc = v.ts"""


def write(cur, out: pd.DataFrame) -> int:
    at = datetime.now(timezone.utc)
    rows = [(r.location_name, r.timestamp_utc.to_pydatetime(), r.status, float(r.quality), bool(r.range_ok),
             bool(r.temporal_ok), bool(r.cross_ok), None if pd.isna(r.consensus) else round(float(r.consensus), 3),
             json.dumps(r.fails) if r.fails else None, VERSION, at) for r in out.itertuples()]
    execute_values(cur, WRITE_SQL, rows, template="(%s, %s::timestamptz, %s, %s::numeric, %s, %s, %s, %s::numeric, %s, %s, %s::timestamptz)",
                   page_size=5000)
    return len(rows)


# ── report ─────────────────────────────────────────────────────────────────────────────────────────────────────────

def report(results: list[pd.DataFrame], dest: Path, wrote: bool, scope: str) -> Path:
    dest.mkdir(parents=True, exist_ok=True)
    allr = pd.concat(results) if results else pd.DataFrame()
    stamp = datetime.now().strftime("%Y-%m-%d_%H%M")
    path = dest / f"weather_validation_{stamp}.md"
    if allr.empty:
        path.write_text(f"# Weather validation {stamp}\n\nNothing to check ({scope}).\n", encoding="utf-8")
        return path
    by_exit = allr.groupby("location_name").agg(
        hours=("status", "size"), passed=("status", lambda s: int((s == "passed").sum())),
        flagged=("status", lambda s: int((s == "flagged").sum())), pending=("status", lambda s: int((s == "pending").sum())),
        mean_quality=("quality", "mean"), mean_consensus=("consensus", "mean")).round(3)
    by_exit.to_csv(dest / f"weather_validation_{stamp}_by_exit.csv")
    codes = Counter(c for f in allr["fails"] for c in f)
    flagged_codes = Counter(c for f, s in zip(allr["fails"], allr["status"]) if s == "flagged" for c in f)
    st = allr["status"].value_counts()
    span = f"{allr['timestamp_utc'].min():%Y-%m-%d %H:00} to {allr['timestamp_utc'].max():%Y-%m-%d %H:00} UTC"
    lines = [
        f"# Weather validation {stamp} ({VERSION})", "",
        f"Scope: {scope}; {len(allr):,} hours, {span}. {'Written to public.hourly_weather.' if wrote else 'Dry run: nothing written.'}", "",
        "| status | hours | share |", "|---|---:|---:|",
        *[f"| {k} | {int(st.get(k, 0)):,} | {st.get(k, 0) / len(allr):.2%} |" for k in ("passed", "flagged", "pending")], "",
        f"Range checks failed: {int((~allr['range_ok']).sum()):,}; temporal: {int((~allr['temporal_ok']).sum()):,}; "
        f"cross-variable (recorded, not flagged): {int((~allr['cross_ok']).sum()):,}.",
        f"Mean quality score {allr['quality'].mean():.3f}; mean consensus with the references {allr['consensus'].mean():.3f} "
        f"over the {int(allr['consensus'].notna().sum()):,} hours that have one.", "",
        "## What was found (hours)", "", "| check | all hours | of them flagged |", "|---|---:|---:|",
        *[f"| {c} | {n:,} | {flagged_codes.get(c, 0):,} |" for c, n in codes.most_common()], "",
        "## By exit", "", "| exit | " + " | ".join(by_exit.columns) + " |", "|---" + "|---:" * len(by_exit.columns) + "|",
        *[f"| {i} | " + " | ".join("" if pd.isna(r[c]) else f"{int(r[c]):,}" if c in ("hours", "passed", "flagged", "pending")
                                   else f"{r[c]:.3f}" for c in by_exit.columns) + " |" for i, r in by_exit.iterrows()], "",
        "Exits with identical rows lie in the same model grid cell, so the 20 points carry "
        f"{allr.groupby('location_name')['temperature'].apply(lambda s: hash(tuple(s.round(2)))).nunique()} distinct temperature series.", "",
        "References: NASA POWER daily and ERA5 (all exits); NOAA GSOD Clark International and Science Garden (exits within 15 km,"
        " to 24 Aug 2025). Method: validate_weather.py docstring.",
    ]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return path


# ── main ───────────────────────────────────────────────────────────────────────────────────────────────────────────

def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--all", action="store_true", help="check every row, not only the pending ones")
    ap.add_argument("--write", action="store_true", help="write the results (default: dry run)")
    ap.add_argument("--undo", action="store_true", help="set every row this script checked back to pending")
    ap.add_argument("--offline", action="store_true", help="use only the cached references")
    ap.add_argument("--report", type=Path, default=DEFAULT_REPORT)
    a = ap.parse_args()

    conn = connect()
    cur = conn.cursor()
    if a.undo:
        cur.execute("""UPDATE public.hourly_weather SET validation_status = 'pending', quality_score = NULL,
                         range_check_passed = NULL, temporal_check_passed = NULL, cross_var_check_passed = NULL,
                         consensus_agreement = NULL, failed_checks = NULL, validation_version = NULL, validated_at = NULL
                       WHERE validation_version LIKE 'wxqc-%%'""")
        say(f"undo: {cur.rowcount:,} rows set back to pending"); conn.commit(); return 0

    # Only this script writes these columns. Anything else in them would be someone else's work: stop rather than overwrite.
    cur.execute("""SELECT count(*) FROM public.hourly_weather WHERE validation_version IS NOT NULL
                   AND validation_version NOT LIKE 'wxqc-%%'""")
    if cur.fetchone()[0]:
        say("validation columns hold another tool's results; not touching them"); return 1

    cur.execute("""SELECT location_name, avg(latitude)::float, avg(longitude)::float FROM public.hourly_weather
                   WHERE timestamp_utc < '2026-01-01' GROUP BY 1 ORDER BY 2""")
    exits = cur.fetchall()
    scope = "every row" if a.all else "rows still pending"
    say(f"weather validation ({VERSION}), {scope}, {len(exits)} exits, {'WRITE' if a.write else 'dry run'}")
    era5 = refs.era5_daily([(n, la, lo) for n, la, lo in exits], offline=a.offline)
    results, written = [], 0
    for name, lat, lon in exits:
        out = validate_exit(cur, name, lat, lon, only_pending=not a.all, offline=a.offline, era5=era5.get(name))
        if out.empty:
            say(f"  {name}: nothing to check"); continue
        st = out["status"].value_counts()
        say(f"  {name}: {len(out):,} h  passed {st.get('passed', 0):,}  flagged {st.get('flagged', 0):,}  pending {st.get('pending', 0):,}")
        if a.write:
            written += write(cur, out)
            conn.commit()
        results.append(out.drop(columns=["validation_status", "validation_version"]))
    path = report(results, a.report, a.write, scope)
    say(f"{'wrote ' + format(written, ',') + ' rows; ' if a.write else ''}report: {path}")
    conn.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
