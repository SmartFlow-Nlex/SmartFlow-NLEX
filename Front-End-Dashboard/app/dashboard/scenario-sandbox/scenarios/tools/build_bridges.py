"""Write lib/nlex-bridges.ts: every bridge on the NLEX mainline, from OpenStreetMap, on the corridor's km scale.

Why (29 Nov 2026, user's field check of the whole corridor): parts of NLEX are bridges, not plain road, and the
sandbox drew grass and trees under all of it.

How:
  1. Read the North Luzon Expressway carriageways (highway=motorway, name="North Luzon Expressway") from the public
     Overpass API, with their geometry and bridge tags.
  2. Chain the northbound pieces end to end, from Balintawak, into one line, and measure along it.
  3. Put each exit of lib/nlex-exits.ts on that line; the exits' own km (the measured scale every km in the app uses)
     then maps the line's metres to km piecewise between neighbouring exits, so a bridge lands on the same scale as
     the exits, plazas and lanes around it.
  4. Each bridge piece (bridge=yes / viaduct / ...) is placed by its two ends, per carriageway.
  5. What passes UNDER it (29 Nov 2026, user: "are you sure that's the only bridge?"): every waterway, road and railway
     that OpenStreetMap maps crossing the bridge, with the km where it crosses. Most NLEX bridges span a river or a
     creek; some carry NLEX over a road or the old PNR line, and are drawn that way rather than over water.

Free data: (c) OpenStreetMap contributors, ODbL. Run from the repo root:
    python Front-End-Dashboard/app/dashboard/scenario-sandbox/scenarios/tools/build_bridges.py
"""
import json
import math
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[6]
EXITS_TS = ROOT / "Front-End-Dashboard" / "lib" / "nlex-exits.ts"
OUT = ROOT / "Front-End-Dashboard" / "lib" / "nlex-bridges.ts"
MIRRORS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
]
QUERY = """[out:json][timeout:120];
way["highway"="motorway"]["name"="North Luzon Expressway"](14.60,120.55,15.26,121.06);
out geom tags;"""


def overpass(q: str) -> dict:
    data = urllib.parse.urlencode({"data": q}).encode()
    for attempt in range(3):
        for url in MIRRORS:
            try:
                req = urllib.request.Request(url, data=data, headers={"User-Agent": "SmartFlow-NLEX-student-project"})
                with urllib.request.urlopen(req, timeout=240) as r:
                    body = r.read()
                if body[:1] == b"{":
                    return json.loads(body)
            except Exception as e:  # busy or timed out: next mirror
                print(f"  {url}: {e}", file=sys.stderr)
        time.sleep(20 * (attempt + 1))
    raise SystemExit("Overpass unavailable on every mirror; try again later.")


def hav(a, b) -> float:
    R = 6371000.0
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))


def exits_from_ts():
    rows = []
    for m in re.finditer(r'exit_name:\s*"([^"]+)",\s*latitude:\s*([\d.]+),\s*longitude:\s*([\d.]+),\s*km:\s*([\d.]+)', EXITS_TS.read_text(encoding="utf-8")):
        rows.append((m.group(1), float(m.group(2)), float(m.group(3)), float(m.group(4))))
    if len(rows) < 10:
        raise SystemExit("could not read the exit list from lib/nlex-exits.ts")
    return rows


def main() -> None:
    osm = overpass(QUERY)
    ways = [w for w in osm["elements"] if w["type"] == "way" and len(w.get("geometry", [])) > 1]
    P = lambda g: (round(g["lat"], 7), round(g["lon"], 7))
    # northbound pieces: one-way and heading north
    nb = [[P(x) for x in w["geometry"]] for w in ways
          if w.get("tags", {}).get("oneway") in ("yes", "true", "1") and w["geometry"][-1]["lat"] > w["geometry"][0]["lat"]]
    exits = exits_from_ts()
    start_pt = (exits[0][1], exits[0][2])
    starts = {}
    for i, seg in enumerate(nb):
        starts.setdefault(seg[0], []).append(i)
    used = set()
    cur = min(range(len(nb)), key=lambda i: hav(nb[i][0], start_pt))
    line = list(nb[cur]); used.add(cur)
    while True:
        end = line[-1]
        nxt = [i for i in starts.get(end, []) if i not in used]
        if not nxt:
            near = [(hav(end, nb[i][0]), i) for i in range(len(nb)) if i not in used]
            near = [c for c in near if c[0] < 60]
            if not near:
                break
            nxt = [min(near)[1]]
        i = max(nxt, key=lambda k: len(nb[k])); used.add(i); line += nb[i][1:]
    cum = [0.0]
    for a, b in zip(line, line[1:]):
        cum.append(cum[-1] + hav(a, b))

    def along(p):
        best = None
        for i, (a, b) in enumerate(zip(line, line[1:])):
            kx = 111320 * math.cos(math.radians(a[0])); ky = 111320
            bx, by = (b[1] - a[1]) * kx, (b[0] - a[0]) * ky
            px, py = (p[1] - a[1]) * kx, (p[0] - a[0]) * ky
            L2 = bx * bx + by * by or 1e-9
            t = max(0.0, min(1.0, (px * bx + py * by) / L2))
            d = math.hypot(px - t * bx, py - t * by)
            if best is None or d < best[0]:
                best = (d, cum[i] + t * math.sqrt(L2))
        return best

    pairs = sorted((along((la, lo))[1], km) for _, la, lo, km in exits)

    def to_km(m: float) -> float:
        for (x0, y0), (x1, y1) in zip(pairs, pairs[1:]):
            if x0 <= m <= x1 and x1 > x0:
                return y0 + (y1 - y0) * (m - x0) / (x1 - x0)
        (x0, y0), (x1, y1) = (pairs[0], pairs[1]) if m < pairs[0][0] else (pairs[-2], pairs[-1])
        return y0 + (y1 - y0) * (m - x0) / (x1 - x0)

    rows = []
    for w in ways:
        t = w.get("tags", {})
        if t.get("bridge") in (None, "no"):
            continue
        g = w["geometry"]
        a, b = P(g[0]), P(g[-1])
        da, ma = along(a); db, mb = along(b)
        if min(da, db) > 120:  # not on the mainline this line follows
            continue
        lo_km, hi_km = sorted((to_km(ma), to_km(mb)))
        rows.append({
            "dir": "NB" if g[-1]["lat"] > g[0]["lat"] else "SB",
            "fromKm": round(lo_km, 3), "toKm": round(hi_km, 3),
            "lengthM": round(sum(hav(P(p), P(q)) for p, q in zip(g, g[1:]))),
            "kind": t.get("bridge"), "name": t.get("bridge:name") or t.get("name:bridge") or "",
            "osmWay": w["id"],
        })
    rows.sort(key=lambda r: (r["fromKm"], r["dir"]))

    # 5. what crosses under each bridge
    geom = {w["id"]: [P(x) for x in w["geometry"]] for w in ways}
    ids = ",".join(str(r["osmWay"]) for r in rows)
    under = overpass(f"""[out:json][timeout:180];
way(id:{ids})->.b;
(way(around.b:25)["waterway"];
 way(around.b:25)["highway"]["highway"!~"motorway"]["bridge"!~"."];
 way(around.b:25)["railway"];);
out geom tags;""")["elements"]

    def intersect(p1, p2, p3, p4):
        d = (p2[0] - p1[0]) * (p4[1] - p3[1]) - (p2[1] - p1[1]) * (p4[0] - p3[0])
        if d == 0:
            return None
        t = ((p3[0] - p1[0]) * (p4[1] - p3[1]) - (p3[1] - p1[1]) * (p4[0] - p3[0])) / d
        u = ((p3[0] - p1[0]) * (p2[1] - p1[1]) - (p3[1] - p1[1]) * (p2[0] - p1[0])) / d
        if 0 <= t <= 1 and 0 <= u <= 1:
            return (p1[0] + t * (p2[0] - p1[0]), p1[1] + t * (p2[1] - p1[1]))
        return None

    for r in rows:
        bg = geom[r["osmWay"]]
        crossings = []
        for u in under:
            t = u.get("tags", {})
            ug = [P(x) for x in u.get("geometry", [])]
            hit = None
            for a, b in zip(bg, bg[1:]):
                for c, d in zip(ug, ug[1:]):
                    hit = intersect(a, b, c, d)
                    if hit:
                        break
                if hit:
                    break
            if not hit:
                continue
            kind = "water" if "waterway" in t else "rail" if "railway" in t else "road"
            what = t.get("waterway") or t.get("railway") or t.get("highway") or ""
            km = round(min(max(to_km(along(hit)[1]), r["fromKm"]), r["toKm"]), 3)
            crossings.append({"kind": kind, "what": what, "name": t.get("name", ""), "km": km})
        # one entry per thing (a river mapped as two ways crosses twice at the same place)
        seen, uniq = set(), []
        for c in sorted(crossings, key=lambda c: c["km"]):
            key = (c["kind"], c["name"] or c["what"], round(c["km"], 2))
            if key not in seen:
                seen.add(key); uniq.append(c)
        r["under"] = uniq

    lines = [
        "/* GENERATED by app/dashboard/scenario-sandbox/scenarios/tools/build_bridges.py — do not edit by hand.",
        " *",
        " * Every bridge on the NLEX mainline, from OpenStreetMap. (c) OpenStreetMap contributors, available under the",
        " * Open Database Licence (openstreetmap.org/copyright).",
        f" * Read {date.today().isoformat()} through the public Overpass API.",
        " *",
        " * One row per bridge per carriageway, on the measured km scale of lib/nlex-exits.ts (placed between the exits",
        " * either side of it). `kind` is OpenStreetMap's bridge tag: \"yes\" for an ordinary bridge, \"viaduct\" for a long",
        " * elevated run such as the Candaba Viaduct over the Pampanga River floodplain. Volunteer-mapped: good, not official.",
        " */",
        "",
        "export type NlexBridge = {",
        "  direction: \"NB\" | \"SB\";",
        "  fromKm: number;",
        "  toKm: number;",
        "  lengthM: number;",
        "  kind: string;",
        "  /** The bridge's own name where mapped (\"Candaba Viaduct\", \"Malis Bridge\"); empty otherwise. */",
        "  name: string;",
        "  osmWay: number;",
        "  /** What OpenStreetMap maps crossing under it, and the km where it crosses: water (river, stream, canal...),",
        "   *  a road, or a railway. Empty where nothing is mapped under it. */",
        "  under: { kind: \"water\" | \"road\" | \"rail\"; what: string; name: string; km: number }[];",
        "};",
        "",
        f"export const NLEX_BRIDGES_READ = \"{date.today().isoformat()}\";",
        "",
        "export const NLEX_BRIDGES: NlexBridge[] = [",
    ]
    for r in rows:
        lines.append(
            f'  {{ direction: "{r["dir"]}", fromKm: {r["fromKm"]}, toKm: {r["toKm"]}, lengthM: {r["lengthM"]}, '
            f'kind: {json.dumps(r["kind"])}, name: {json.dumps(r["name"])}, osmWay: {r["osmWay"]}, '
            f'under: {json.dumps(r["under"], ensure_ascii=False)} }},'
        )
    lines += ["];", ""]
    OUT.write_text("\n".join(lines), encoding="utf-8", newline="\n")
    print(f"northbound line {cum[-1] / 1000:.2f} km; {len(rows)} bridge pieces written to {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
