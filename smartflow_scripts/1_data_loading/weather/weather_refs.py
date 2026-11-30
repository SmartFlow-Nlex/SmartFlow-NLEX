"""
Free reference data for checking public.hourly_weather (30 Nov 2026), cached under _work/cache/weather_refs.

  NASA POWER   daily T2M (2 m air temperature, MERRA-2) and PRECTOTCORR (bias-corrected rain, IMERG-based) for each
               exit point, Philippine local days. No key. About 5 days behind; newer days come back as -999.
  ERA5         ECMWF reanalysis through Open-Meteo's archive (era5_daily), every exit; about 5 days behind.
  NOAA GSOD    the Global Surface Summary of the Day from the two synoptic stations near the corridor:
               Clark International (WMO 98327) and Science Garden, Quezon City (WMO 98430). UTC days.
               Both stop on 24 Aug 2025 in NOAA's archive (checked 30 Nov 2026: no daily or hourly reports after it
               for any station near the corridor), so they check the history up to then; each run asks again in
               case the feed resumes.

Neither is the source of the stored rows: those came from Open-Meteo's models (its default blend, JMA, ERA5). The
cache keeps a run from asking the same years again; only the recent days are re-asked.
"""
from __future__ import annotations

import json
import math
import time
from datetime import date, timedelta
from pathlib import Path

import pandas as pd
import requests

ROOT = Path(__file__).resolve().parents[2]                       # smartflow_scripts
CACHE = ROOT / "_work" / "cache" / "weather_refs"
HISTORY_START = date(2020, 1, 1)

POWER_API = "https://power.larc.nasa.gov/api/temporal/daily/point"
NCEI_API = "https://www.ncei.noaa.gov/access/services/data/v1"

# WMO id -> (name, lat, lon), from NOAA's station search.
STATIONS = {
    "98327099999": ("Clark International (NOAA GSOD 98327)", 15.185989, 120.560325),
    "98430099999": ("Science Garden, Quezon City (NOAA GSOD 98430)", 14.65, 121.05),
}
# A station checks an exit only within this distance: further away, a day's rain at the station says too little.
STATION_MAX_KM = 15.0
# GSOD's PRCP attribute says how much of the day the total covers. D (4 x 6 h), F (2 x 12 h) and G (24 h) are whole
# days; A, B, C, E cover part of it, so their total is only a lower bound ("at least this much fell").
GSOD_FULL_DAY = {"D", "F", "G"}
GSOD_PARTIAL = {"A", "B", "C", "E"}
GSOD_MIN_TEMP_OBS = 12            # a daily mean temperature from fewer hourly readings than this is not used

UA = {"User-Agent": "smartflow-weather-check/1.0"}


def km_between(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 6371.0 * 2 * math.asin(math.sqrt(a))


def nearest_station(lat: float, lon: float) -> tuple[str, float] | None:
    best = min(((sid, km_between(lat, lon, s[1], s[2])) for sid, s in STATIONS.items()), key=lambda x: x[1])
    return best if best[1] <= STATION_MAX_KM else None


def _get(url: str, params: dict, tries: int = 4) -> requests.Response:
    for i in range(tries):
        try:
            r = requests.get(url, params=params, headers=UA, timeout=180)
            if r.status_code == 200:
                return r
            if r.status_code not in (429, 500, 502, 503, 504):
                r.raise_for_status()
        except requests.RequestException:
            if i == tries - 1:
                raise
        time.sleep(10 * (i + 1))
    raise RuntimeError(f"{url} did not answer after {tries} tries")


def _join(old: pd.DataFrame, new: pd.DataFrame, start: date) -> pd.DataFrame:
    """The cached days before `start`, then everything just fetched (which wins where both have a day)."""
    keep = old[old["date"] < pd.Timestamp(start)]
    parts = [f for f in (keep, new) if not f.empty]
    out = pd.concat(parts) if len(parts) > 1 else (parts[0].copy() if parts else new)
    return out.drop_duplicates("date", keep="last").sort_values("date")


def _slug(name: str) -> str:
    return "".join(ch if ch.isalnum() else "_" for ch in name).strip("_").lower()


def power_daily(name: str, lat: float, lon: float, refetch_days: int = 45, offline: bool = False) -> pd.DataFrame:
    """NASA POWER daily for one point: columns date (local), t2m_c, rain_mm. Missing days (-999) are dropped."""
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / f"power_{_slug(name)}.csv"
    old = pd.read_csv(path, parse_dates=["date"]) if path.exists() else pd.DataFrame(columns=["date", "t2m_c", "rain_mm"])
    if offline:
        return old
    start = HISTORY_START if old.empty else (old["date"].max().date() - timedelta(days=refetch_days))
    end = date.today()
    r = _get(POWER_API, {"parameters": "T2M,PRECTOTCORR", "community": "RE", "latitude": f"{lat:.4f}",
                         "longitude": f"{lon:.4f}", "start": start.strftime("%Y%m%d"), "end": end.strftime("%Y%m%d"),
                         "format": "JSON", "time-standard": "LST"})
    p = r.json()["properties"]["parameter"]
    fill = -999.0
    new = pd.DataFrame({
        "date": pd.to_datetime(list(p["T2M"].keys()), format="%Y%m%d"),
        "t2m_c": [None if v == fill else v for v in p["T2M"].values()],
        "rain_mm": [None if v == fill else v for v in p["PRECTOTCORR"].values()],
    }).dropna(subset=["t2m_c", "rain_mm"], how="all")
    out = _join(old, new, start)
    out.to_csv(path, index=False)
    return out


ERA5_API = "https://archive-api.open-meteo.com/v1/archive"


def era5_daily(points: list[tuple[str, float, float]], refetch_days: int = 45, offline: bool = False) -> dict[str, pd.DataFrame]:
    """ERA5 reanalysis (ECMWF, through Open-Meteo's archive) for every exit, aggregated to whole days: date, t_loc,
    r_loc (Philippine local day), t_utc, r_utc (UTC day). Only days with all 24 hours; ERA5 is about 5 days behind.

    Independent of the stored temperatures (checked 30 Nov 2026 on March 2021: 2% of hours equal, JMA or default
    blend alike). NOT independent of the rain labelled "era5", which IS ERA5: the caller skips it there."""
    CACHE.mkdir(parents=True, exist_ok=True)
    paths = {n: CACHE / f"era5_{_slug(n)}.csv" for n, _, _ in points}
    cols = ["date", "t_loc", "r_loc", "t_utc", "r_utc"]
    old = {n: pd.read_csv(p, parse_dates=["date"]) if p.exists() else pd.DataFrame(columns=cols) for n, p in paths.items()}
    if offline:
        return old
    have = [o["date"].max().date() for o in old.values() if not o.empty]
    start = HISTORY_START if len(have) < len(points) else min(have) - timedelta(days=refetch_days)
    hourly: dict[str, list[pd.DataFrame]] = {n: [] for n, _, _ in points}
    y0 = start
    last = date.today() - timedelta(days=2)                           # the archive answers up to the day before yesterday (UTC)
    while y0 <= last:                                                 # a year per request keeps each answer small
        y1 = min(date(y0.year, 12, 31), last)
        r = _get(ERA5_API, {"latitude": ",".join(f"{la:.4f}" for _, la, _ in points),
                            "longitude": ",".join(f"{lo:.4f}" for _, _, lo in points),
                            "start_date": (y0 - timedelta(days=1)).isoformat(), "end_date": y1.isoformat(),
                            "hourly": "temperature_2m,precipitation", "models": "era5", "timezone": "GMT"})
        data = r.json()
        for (n, _, _), d in zip(points, data if isinstance(data, list) else [data]):
            h = d["hourly"]
            hourly[n].append(pd.DataFrame({"ts": pd.to_datetime(h["time"]), "t": h["temperature_2m"], "r": h["precipitation"]}))
        y0 = date(y0.year + 1, 1, 1)
    out = {}
    for n, parts in hourly.items():
        h = pd.concat(parts).drop_duplicates("ts").dropna()

        def days(shift_h: int, tag: str) -> pd.DataFrame:
            g = h.assign(date=(h["ts"] + pd.Timedelta(hours=shift_h)).dt.normalize()).groupby("date")
            a = g.agg(**{f"t_{tag}": ("t", "mean"), f"r_{tag}": ("r", "sum"), "n": ("t", "size")})
            return a[a["n"] == 24].drop(columns="n")

        new = days(8, "loc").join(days(0, "utc"), how="outer").reset_index()
        new = new[new["date"] >= pd.Timestamp(start)]
        o = old[n]
        merged = _join(o, new, start)
        merged.to_csv(paths[n], index=False)
        out[n] = merged
    return out


def gsod_daily(station: str, offline: bool = False) -> pd.DataFrame:
    """NOAA GSOD for one station: date (UTC), tmean_c, rain_mm, rain_full_day (bool). Missing values are NaN."""
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / f"gsod_{station}.csv"
    cols = ["date", "tmean_c", "rain_mm", "rain_full_day"]
    old = pd.read_csv(path, parse_dates=["date"]) if path.exists() else pd.DataFrame(columns=cols)
    if offline:
        return old
    start = HISTORY_START if old.empty else (old["date"].max().date() - timedelta(days=30))
    r = _get(NCEI_API, {"dataset": "global-summary-of-the-day", "stations": station,
                        "startDate": start.isoformat(), "endDate": date.today().isoformat(),
                        "dataTypes": "TEMP,PRCP", "includeAttributes": "true", "format": "json"})
    rows = []
    for d in json.loads(r.text or "[]"):
        t, tn = d.get("TEMP", "").strip(), d.get("TEMP_ATTRIBUTES", "").strip()
        pr, pa = d.get("PRCP", "").strip(), d.get("PRCP_ATTRIBUTES", "").strip()
        tmean = (float(t) - 32) * 5 / 9 if t and t != "9999.9" and tn.isdigit() and int(tn) >= GSOD_MIN_TEMP_OBS else None
        rain = float(pr) * 25.4 if pr and pr != "99.99" and (pa in GSOD_FULL_DAY or pa in GSOD_PARTIAL) else None
        rows.append((pd.Timestamp(d["DATE"]), tmean, rain, pa in GSOD_FULL_DAY))
    new = pd.DataFrame(rows, columns=cols)
    out = _join(old, new, start)
    out.to_csv(path, index=False)
    return out
