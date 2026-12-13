"""Fixes and split activities on top of specs.py."""
import sys, os
from uml import draw, stack
from specs import DIAGRAMS, mk, A, D, M, I, F, e

PARTS = {}

# ── 3.2.1.1.2.1: no entering a box on the side it leaves from ────────────────────────────────────────────────
d = DIAGRAMS["3.2.1.1.2.1"]; X, Y = mk(d["lane_w"]); U, S = 0, 1
for ed in d["edges"]:
    if (ed["s"], ed["d"]) == ("r2", "r3"):
        ed.update(dp="t", via=[(X(S), Y(3.55)), (X(U) + 1.35, Y(3.55))])
    if (ed["s"], ed["d"]) == ("rd", "r5"):
        ed.update(dp="t", via=[(X(S), Y(5.55)), (X(U) + 1.35, Y(5.55))])
    if (ed["s"], ed["d"]) == ("d2", "a2"):
        ed.update(dp="t", via=[(X(U) - 1.2, Y(10))])
    if (ed["s"], ed["d"]) == ("rd", "r3"):
        ed.update(via=[(X(U) + 1.0, Y(5)), (X(U) + 1.0, Y(4.6))], dp="b")

# ── 3.2.1.1.2.5 sandbox ──────────────────────────────────────────────────────────────────────────────────────
d = DIAGRAMS["3.2.1.1.2.5"]; X, Y = mk(d["lane_w"])
n = d["nodes"]
n["s3"]["row"] = 9.0
for k, r in {"a3": 10.2, "d2": 11.2, "s4": 12.3, "s5": 13.5, "a4": 13.5, "d3": 14.6, "m2": 15.6, "a5": 16.6, "f": 17.6}.items():
    n[k]["row"] = r
E = []
for ed in d["edges"]:
    k = (ed["s"], ed["d"])
    if k == ("s1", "a2"):
        ed.update(dp="t", via=[(X(1), Y(1.6)), (X(0), Y(1.6))])
    if k == ("m1", "s3"):
        ed.update(sp="b", dp="t", via=[(X(0), Y(8.5)), (X(1), Y(8.5))])
    if k == ("s3", "a3"):
        ed.update(via=[(X(1), Y(10.2))])
    if k == ("d2", "s4"):
        ed.update(gpos=(X(0) + 0.6, Y(11.2) - 0.2), via=[(X(1), Y(11.2))])
    if k == ("d3", "m0"):
        ed.update(gpos=(X(0) - 0.6, Y(14.6) - 0.2), via=[(X(0) - 3.05, Y(14.6)), (X(0) - 3.05, Y(3.4))])
    if k == ("d2", "m2"):
        ed.update(gpos=(X(0) - 0.6, Y(11.2) - 0.2), via=[(X(0) - 2.6, Y(11.2)), (X(0) - 2.6, Y(15.6))])
    E.append(ed)

# ── 3.2.1.1.2.7 dashboard high level ─────────────────────────────────────────────────────────────────────────
d = DIAGRAMS["3.2.1.1.2.7"]; X, Y = mk(d["lane_w"])
d["nodes"]["s4"]["row"] = 12.7; d["nodes"]["a3"]["row"] = 13.9; d["nodes"]["f"]["row"] = 14.9
for ed in d["edges"]:
    k = (ed["s"], ed["d"])
    if k == ("m2", "s4"):
        ed.update(sp="b", dp="t", via=[(X(0), Y(12.15)), (X(1), Y(12.15))])
    if k == ("s4", "a3"):
        ed.update(via=[(X(1), Y(13.9))])

# ── 3.2.1.1.2.11 mobile high level: rebuilt ──────────────────────────────────────────────────────────────────
LW = 6.6; X, Y = mk(LW)
DIAGRAMS["3.2.1.1.2.11"] = dict(title="SmartFlow NLEX Mobile App (High Level)", lane_w=LW,
  lanes=["Commuter / Driver", "Mobile Application", "Back End (SmartFlow NLEX Dashboard System; Supabase)"],
  nodes={
    "i": I(0, 0), "m0": M(0, 1), "a1": A(0, 2, "Enter email and password", w=2.4), "x1": A(2, 2, "Check the credentials (Supabase)", w=2.8),
    "d1": D(2, 3, "valid?"), "m1": M(0, 4), "a2": A(0, 5, "Enter the authenticator code (TOTP)", w=2.6),
    "x2": A(2, 5, "Verify the code (Supabase)", w=2.6), "d2": D(2, 6, "valid?"),
    "d3": D(1, 6.9, "attempts left?", lx=-0.55, lha="right"),
    "p0": A(1, 7.9, "Show an error and end the sign-in", dx=1.7, w=2.3), "ff": dict(t="flowfinal", lane=1, row=8.9, dx=1.7),
    "p1": A(1, 9.9, "Render the dashboard", w=2.2), "d4": D(0, 9.9, "which feature?", lx=-0.55, lha="right"),
    "u1": A(0, 11.2, "View the map", dx=-2.3, w=1.4), "u2": A(0, 11.2, "Ask the AI Assistant", dx=-0.75, w=1.4, wrap=12),
    "u3": A(0, 11.2, "View alerts", dx=0.8, w=1.4), "u4": A(0, 11.2, "View or post in the community", dx=2.35, w=1.5, h=0.85, wrap=13),
    "m3": M(0, 12.4),
    "x3": A(2, 12.4, "Supply live status, forecasts and alerts; store community posts (Supabase)", w=3.0, h=0.9, wrap=30),
    "p2": A(1, 13.6, "Render the result", w=2.2), "a9": A(0, 13.6, "Use the result to plan the trip", w=2.4), "f": F(0, 14.6)},
  edges=[e("i", "m0"), e("m0", "a1"), e("a1", "x1", sp="r", dp="l"), e("x1", "d1"),
    e("d1", "m0", "no", sp="l", dp="r", gpos=(X(2) - 0.6, Y(3) - 0.2), gha="right", via=[(X(0) + 2.4, Y(3)), (X(0) + 2.4, Y(1))]),
    e("d1", "m1", "yes", sp="b", dp="r", gpos=(X(2) + 0.08, Y(3) + 0.55), via=[(X(2), Y(4))]),
    e("m1", "a2"), e("a2", "x2", sp="r", dp="l"), e("x2", "d2"),
    e("d2", "d3", "no", sp="l", dp="t", gpos=(X(2) - 0.6, Y(6) - 0.2), gha="right", via=[(X(1), Y(6))]),
    e("d3", "m1", "yes: retry", sp="l", dp="l", gpos=(X(1) - 0.6, Y(6.9) - 0.22), gha="right", via=[(X(0) - 2.9, Y(6.9)), (X(0) - 2.9, Y(4))]),
    e("d3", "p0", "no", sp="r", dp="t", gpos=(X(1) + 0.6, Y(6.9) - 0.2), via=[(X(1) + 1.7, Y(6.9))]), e("p0", "ff"),
    e("d2", "p1", "yes", sp="b", dp="r", gpos=(X(2) + 0.08, Y(6) + 0.55), via=[(X(2), Y(9.9))]),
    e("p1", "d4", sp="l", dp="r"),
    e("d4", "u1", "map", sp="l", dp="t", gpos=(X(0) - 0.6, Y(9.9) - 0.2), gha="right"),
    e("d4", "u2", "assistant", sp="b", dp="t", gpos=(X(0) - 0.8, Y(9.9) + 0.55), gha="right", via=[(X(0), Y(10.55)), (X(0) - 0.75, Y(10.55))]),
    e("d4", "u3", "alerts", sp="b", dp="t", gpos=(X(0) + 0.12, Y(9.9) + 0.55), via=[(X(0), Y(10.55)), (X(0) + 0.8, Y(10.55))]),
    e("d4", "u4", "community", sp="r", dp="t", gpos=(X(0) + 0.6, Y(9.9) - 0.2), via=[(X(0) + 2.35, Y(9.9))]),
    e("u1", "m3", sp="b", dp="l", via=[(X(0) - 2.3, Y(12.4))]), e("u2", "m3", sp="b", dp="t", via=[(X(0) - 0.75, Y(11.95)), (X(0), Y(11.95))]),
    e("u3", "m3", sp="b", dp="t", via=[(X(0) + 0.8, Y(11.95)), (X(0), Y(11.95))]), e("u4", "m3", sp="b", dp="r", via=[(X(0) + 2.35, Y(12.4))]),
    e("m3", "x3", sp="b", dp="l", via=[(X(0), Y(12.95)), (X(1) + 2.6, Y(12.95)), (X(1) + 2.6, Y(12.4))]),
    e("x3", "p2", sp="b", dp="r", via=[(X(2), Y(13.6))]), e("p2", "a9", sp="l", dp="r"), e("a9", "f")])

# ── 3.2.1.1.2.3 split: Emissions | Map Comparison ────────────────────────────────────────────────────────────
LW = 7.0; X, Y = mk(LW)
em = dict(title="Emissions", lane_w=LW, lanes=["Operator (TCC Operator or Data Analyst)", "SmartFlow NLEX System"],
  nodes={"i": I(0, 0), "m0": M(0, 1), "a1": A(0, 2, "Open the Emissions tab and choose a view", w=2.8), "d1": D(1, 2, "which view?", lx=0.55),
    "s1": A(1, 3.6, "Descriptive: CO₂ from vehicle-km and per-class factors; trends by class, hour and weekday, pollutant shares, heavy-vehicle share, delay CO₂ from incident queues, air quality", dx=-2.2, w=2.2, h=2.2, wrap=21),
    "s2": A(1, 3.6, "Predictive: the champion corridor CO₂ forecast and the forecast fleet mix, with held-out accuracy", w=2.0, h=2.2, wrap=19),
    "s3": A(1, 3.6, "Prescriptive: faster clearance of lane blockages with its CO₂ reduction, a Class 3 time-window advisory, and where a Class 3 surcharge would apply", dx=2.2, w=2.1, h=2.2, wrap=20),
    "m1": M(1, 5.2), "s4": A(1, 6.2, "Render the charts, forecasts and recommendations", w=2.8),
    "a2": A(0, 6.2, "Review the results and decide on an action", w=2.8), "d2": D(0, 7.2, "another view?"), "f": F(0, 8.2)},
  edges=[e("i", "m0"), e("m0", "a1"), e("a1", "d1", sp="r", dp="l"),
    e("d1", "s1", "descriptive", sp="l", dp="t", gpos=(X(1) - 0.7, Y(2) - 0.2), gha="right"),
    e("d1", "s2", "predictive", gpos=(X(1) + 0.08, Y(2) + 0.55)),
    e("d1", "s3", "prescriptive", sp="r", dp="t", gpos=(X(1) + 0.7, Y(2) - 0.2)),
    e("s1", "m1", sp="b", dp="l"), e("s2", "m1"), e("s3", "m1", sp="b", dp="r"), e("m1", "s4"), e("s4", "a2", sp="l", dp="r"), e("a2", "d2"),
    e("d2", "m0", "yes", sp="l", dp="l", gpos=(X(0) - 0.6, Y(7.2) - 0.2), gha="right", via=[(X(0) - 2.4, Y(7.2)), (X(0) - 2.4, Y(1))]),
    e("d2", "f", "no")])
mp = dict(title="Map Comparison", lane_w=LW, lanes=["Operator (TCC Operator, Data Analyst, Incident Operator)", "SmartFlow NLEX System"],
  nodes={"i": I(0, 0), "m0": M(0, 1), "a1": A(0, 2, "Open Map Comparison and select an hour", w=2.8),
    "s1": A(1, 2, "Show the live Waze map beside the forecast map for that hour; draw maintenance in progress as a closure on both", w=3.4, h=0.95, wrap=34),
    "s2": A(1, 3.2, "Show the corridor strip and summary statistics, exit by exit", w=3.2),
    "a2": A(0, 3.2, "Compare live and forecast conditions", w=2.8), "d2": D(0, 4.2, "another hour?"), "f": F(0, 5.2)},
  edges=[e("i", "m0"), e("m0", "a1"), e("a1", "s1", sp="r", dp="l"), e("s1", "s2"), e("s2", "a2", sp="l", dp="r"), e("a2", "d2"),
    e("d2", "m0", "yes", sp="l", dp="l", gpos=(X(0) - 0.6, Y(4.2) - 0.2), gha="right", via=[(X(0) - 2.4, Y(4.2)), (X(0) - 2.4, Y(1))]),
    e("d2", "f", "no")])
PARTS["3.2.1.1.2.3"] = [em, mp]

# ── 3.2.1.1.2.4 split: Maintenance | Mobile App Control Centre ───────────────────────────────────────────────
LW = 6.0; X, Y = mk(LW)
mt = dict(title="Maintenance", lane_w=LW, lanes=["Operator", "SmartFlow NLEX System", "Mobile Application"],
  nodes={"i": I(0, 0), "a0": A(0, 1, "Open Maintenance", w=2.2), "d0": D(1, 1, "role?", lx=0.55),
    "v1": A(1, 2.2, "Show the schedule table, read-only", dx=1.5, w=2.4), "fv": dict(t="flowfinal", lane=1, row=3.2, dx=1.5),
    "m0": M(0, 2.2), "a1": A(0, 3.2, "Create or edit a schedule: stretch, carriageway and time", w=2.8, h=0.85),
    "s1": A(1, 3.2, "Check it against schedules on the same stretch, carriageway and time", dx=-0.6, w=2.8, h=0.85),
    "dc": D(1, 4.4, "conflict?", dx=-0.6), "a2": A(0, 4.4, "Review the warning", w=2.2), "dk": D(0, 5.4, "edit or keep?"),
    "mm": M(1, 6.4, -0.6), "s2": A(1, 7.4, "Store the schedule", dx=-0.6, w=2.4), "p1": A(2, 7.4, "Show the maintenance notice to commuters", w=2.6),
    "a3": A(0, 8.6, "Mark the work in progress (closure drawn on the maps), then done; or cancel it with a reason", w=3.0, h=0.95, wrap=29),
    "f": F(0, 9.7)},
  edges=[e("i", "a0"), e("a0", "d0", sp="r", dp="l"),
    e("d0", "v1", "Data Analyst or Incident Operator", sp="r", dp="t", gpos=(X(1) + 0.55, Y(1) - 0.22)), e("v1", "fv"),
    e("d0", "m0", "TCC Operator", sp="b", dp="r", gpos=(X(1) + 0.08, Y(1) + 0.55), via=[(X(1), Y(1.65)), (X(0) + 1.0, Y(1.65)), (X(0) + 1.0, Y(2.2))]),
    e("m0", "a1"), e("a1", "s1", sp="r", dp="l"), e("s1", "dc"),
    e("dc", "a2", "yes", sp="l", dp="r", gpos=(X(1) - 1.25, Y(4.4) - 0.2), gha="right"), e("a2", "dk"),
    e("dk", "m0", "edit", sp="l", dp="l", gpos=(X(0) - 0.6, Y(5.4) - 0.2), gha="right", via=[(X(0) - 2.5, Y(5.4)), (X(0) - 2.5, Y(2.2))]),
    e("dk", "mm", "keep", sp="b", dp="l", gpos=(X(0) + 0.08, Y(5.4) + 0.55), via=[(X(0), Y(6.4))]),
    e("dc", "mm", "no", gpos=(X(1) - 0.52, Y(4.4) + 0.55)), e("mm", "s2"), e("s2", "p1", sp="r", dp="l"),
    e("s2", "a3", sp="b", dp="r", via=[(X(1) - 0.6, Y(8.6))]), e("a3", "f")])
mc = dict(title="Mobile App Control Centre", lane_w=LW, lanes=["Operator", "SmartFlow NLEX System", "Mobile Application"],
  nodes={"i": I(0, 0), "a0": A(0, 1, "Open the Mobile App Control Centre", w=2.6), "d0": D(1, 1, "role?", lx=0.55),
    "v1": A(1, 2.2, "Show the phone preview and the published advisories, read-only", dx=1.5, w=2.6, h=0.85), "fv": dict(t="flowfinal", lane=1, row=3.3, dx=1.5),
    "m0": M(0, 2.2),
    "a1": A(0, 3.3, "Turn app features on or off; write advisories (up to 280 characters, a tone, publish; up to six)", w=3.0, h=1.0, wrap=29),
    "s1": A(1, 3.3, "Show the phone preview", dx=-0.8, w=2.2), "a2": A(0, 4.5, "Save and publish", w=2.2),
    "dv": D(1, 4.5, "valid?", dx=-0.8), "s2": A(1, 5.6, "Show the reason", dx=-2.0 + 0.4, w=1.9),
    "s3": A(1, 6.7, "Store the settings", dx=0.4, w=2.2), "p1": A(2, 6.7, "Show the changes on its next refresh", w=2.6), "f": F(0, 7.8)},
  edges=[e("i", "a0"), e("a0", "d0", sp="r", dp="l"),
    e("d0", "v1", "Data Analyst or Incident Operator", sp="r", dp="t", gpos=(X(1) + 0.55, Y(1) - 0.22)), e("v1", "fv"),
    e("d0", "m0", "TCC Operator", sp="b", dp="r", gpos=(X(1) + 0.08, Y(1) + 0.55), via=[(X(1), Y(1.65)), (X(0) + 1.0, Y(1.65)), (X(0) + 1.0, Y(2.2))]),
    e("m0", "a1"), e("a1", "s1", sp="r", dp="l"), e("s1", "a2", sp="b", dp="r", via=[(X(1) - 0.8, Y(3.95)), (X(0) + 1.6, Y(3.95)), (X(0) + 1.6, Y(4.5))]),
    e("a2", "dv", sp="b", dp="l", via=[(X(0), Y(5.0)), (X(1) - 2.3, Y(5.0)), (X(1) - 2.3, Y(4.5))]),
    e("dv", "s2", "no", sp="b", dp="t", gpos=(X(1) - 0.75, Y(4.5) + 0.55), via=[(X(1) - 0.8, Y(5.05)), (X(1) - 1.6, Y(5.05))]),
    e("s2", "m0", sp="l", dp="l", via=[(X(0) - 2.5, Y(5.6)), (X(0) - 2.5, Y(2.2))]),
    e("dv", "s3", "yes", sp="r", dp="t", gpos=(X(1) - 0.2, Y(4.5) - 0.2), via=[(X(1) + 0.4, Y(4.5))]),
    e("s3", "p1", sp="r", dp="l"), e("s3", "f", sp="b", dp="r", via=[(X(1) + 0.4, Y(7.8))])])
PARTS["3.2.1.1.2.4"] = [mt, mc]

# ── 3.2.1.1.2.6 split: Data Management | Audit Log ───────────────────────────────────────────────────────────
LW = 6.0; X, Y = mk(LW)
dm = dict(title="Data Management", lane_w=LW, lanes=["Operator", "SmartFlow NLEX System"],
  nodes={"i": I(0, 0), "a0": A(0, 1, "Open Data Management", w=2.4), "d0": D(1, 1, "role?", lx=0.55),
    "v1": A(1, 2.2, "Show the upload history and the weekly retraining history, read-only", dx=1.4, w=2.6, h=0.85),
    "fv": dict(t="flowfinal", lane=1, row=3.3, dx=1.4),
    "a1": A(0, 2.2, "Upload a file (CSV, TSV, JSON, XLSX or XLS); choose check-only or load", w=2.8, h=0.95, wrap=27),
    "s1": A(1, 3.3, "Classify the file from its headers: toll, accident or breakdown", dx=-0.9, w=2.8, h=0.85),
    "s2": A(1, 4.4, "Validate every record through the validation gates", dx=-0.9, w=2.8),
    "dc": D(1, 5.4, "check only?", dx=-0.9), "s3": A(1, 6.5, "Report what would load; save nothing", dx=-1.9, w=2.0),
    "s4": A(1, 6.5, "Load and publish the accepted records to the warehouse", dx=0.6, w=2.2, h=0.85), "m1": M(1, 7.6, -0.9),
    "a2": A(0, 7.6, "Review the result in the upload history", w=2.6), "du": D(0, 8.6, "undo a recent upload?"),
    "s5": A(1, 9.6, "Undo the upload", dx=-0.9, w=2.2), "m2": M(0, 10.6), "f": F(0, 11.6)},
  edges=[e("i", "a0"), e("a0", "d0", sp="r", dp="l"),
    e("d0", "v1", "TCC Operator or Incident Operator", sp="r", dp="t", gpos=(X(1) + 0.55, Y(1) - 0.22)), e("v1", "fv"),
    e("d0", "a1", "Data Analyst", sp="b", dp="r", gpos=(X(1) + 0.08, Y(1) + 0.55), via=[(X(1), Y(1.6)), (X(0) + 2.0, Y(1.6)), (X(0) + 2.0, Y(2.2))][:1] + [(X(1), Y(2.2))]),
    e("a1", "s1", sp="b", dp="l", via=[(X(0), Y(3.3))]), e("s1", "s2"), e("s2", "dc"),
    e("dc", "s3", "yes", sp="l", dp="t", gpos=(X(1) - 1.5, Y(5.4) - 0.2), gha="right"),
    e("dc", "s4", "no", sp="r", dp="t", gpos=(X(1) - 0.3, Y(5.4) - 0.2)),
    e("s3", "m1", sp="b", dp="l"), e("s4", "m1", sp="b", dp="r"), e("m1", "a2", sp="l", dp="r"), e("a2", "du"),
    e("du", "s5", "yes", sp="r", dp="l", gpos=(X(0) + 0.6, Y(8.6) - 0.2), via=[(X(0) + 2.3, Y(8.6)), (X(0) + 2.3, Y(9.6))]),
    e("du", "m2", "no"), e("s5", "m2", sp="b", dp="r", via=[(X(1) - 0.9, Y(10.6))]), e("m2", "f")])
al = dict(title="Audit Log", lane_w=LW, lanes=["Data Analyst", "SmartFlow NLEX System"],
  nodes={"i": I(1, 0), "s0": A(1, 1, "Record every user action and page view as a log", w=2.8),
    "a1": A(0, 2.2, "Open the Audit Log", w=2.2), "s1": A(1, 2.2, "Show activity summaries and the full log table", w=2.8),
    "m0": M(0, 3.3), "a2": A(0, 4.3, "Search and filter by category, severity and time", w=2.6),
    "d1": D(0, 5.3, "export?"), "s2": A(1, 6.3, "Export the filtered logs as a JSON file", w=2.8), "m1": M(0, 7.3), "f": F(0, 8.3)},
  edges=[e("i", "s0"), e("s0", "a1", sp="b", dp="t", via=[(X(1), Y(1.6)), (X(0), Y(1.6))]), e("a1", "s1", sp="r", dp="l"),
    e("s1", "m0", sp="b", dp="r", via=[(X(1), Y(3.3))]), e("m0", "a2"), e("a2", "d1"),
    e("d1", "s2", "yes", sp="r", dp="t", gpos=(X(0) + 0.6, Y(5.3) - 0.2), via=[(X(1), Y(5.3))]),
    e("d1", "m1", "no"), e("s2", "m1", sp="b", dp="r", via=[(X(1), Y(7.3))]), e("m1", "f")])
PARTS["3.2.1.1.2.6"] = [dm, al]

# ── 3.2.1.1.2.8 split: mobile sign-in | mobile dashboard ─────────────────────────────────────────────────────
LW = 5.8; X, Y = mk(LW); U, S = 0, 1
si = dict(title="Mobile App Sign-in", lane_w=LW, lanes=["Commuter / Driver", "Mobile Application (Supabase authentication)"],
  nodes={"i": I(U, 0, -1.2), "d0": D(U, 1, "forgot password?", dx=-1.2),
    "r1": A(U, 2, "Request a password reset", dx=1.35, w=2.1), "r2": A(S, 2, "Email a reset link"),
    "r3": A(U, 3, "Open the link and enter the authenticator code", dx=1.35, w=2.1, h=0.8, wrap=20),
    "r4": A(S, 3, "Verify the code"), "rd": D(S, 4, "valid?"),
    "r5": A(U, 5, "Enter a new password", dx=1.35, w=2.1), "r6": A(S, 5, "Save the new password"),
    "m0": M(U, 6, -1.2), "a1": A(U, 7, "Enter email and password", dx=-1.2, w=2.1), "s1": A(S, 7, "Check the credentials"),
    "d1": D(S, 8, "valid?"), "m1": M(U, 9, -1.2), "a2": A(U, 10, "Enter the authenticator code (TOTP)", dx=-1.2, w=2.1, h=0.8),
    "s2": A(S, 10, "Verify the code"), "d2": D(S, 11, "valid?"), "s3": A(S, 12, "Open the Dashboard tab"), "f": F(S, 13)},
  edges=[e("i", "d0"),
    e("d0", "r1", "yes", sp="r", dp="t", gpos=(X(U) - 0.6, Y(1) - 0.2)), e("d0", "m0", "no", gpos=(X(U) - 1.15, Y(1) + 0.6)),
    e("r1", "r2", sp="r", dp="l"), e("r2", "r3", sp="b", dp="t", via=[(X(S), Y(2.55)), (X(U) + 1.35, Y(2.55))]),
    e("r3", "r4", sp="r", dp="l"), e("r4", "rd"),
    e("rd", "r3", "no", sp="l", dp="b", gpos=(X(S) - 0.6, Y(4) - 0.2), gha="right", via=[(X(U) + 1.0, Y(4)), (X(U) + 1.0, Y(3.6))]),
    e("rd", "r5", "yes", sp="b", dp="t", gpos=(X(S) + 0.08, Y(4) + 0.55), via=[(X(S), Y(4.55)), (X(U) + 1.35, Y(4.55))]),
    e("r5", "r6", sp="r", dp="l"), e("r6", "m0", sp="b", dp="r", via=[(X(S), Y(6))]),
    e("m0", "a1"), e("a1", "s1", sp="r", dp="l"), e("s1", "d1"),
    e("d1", "m0", "no", sp="l", dp="l", gpos=(X(S) - 0.6, Y(8) - 0.2), gha="right", via=[(X(U) - 2.6, Y(8)), (X(U) - 2.6, Y(6))]),
    e("d1", "m1", "yes", sp="b", dp="r", gpos=(X(S) + 0.08, Y(8) + 0.55), via=[(X(S), Y(9))]),
    e("m1", "a2"), e("a2", "s2", sp="r", dp="l"), e("s2", "d2"),
    e("d2", "m1", "no", sp="l", dp="l", gpos=(X(S) - 0.6, Y(11) - 0.2), gha="right", via=[(X(U) - 2.4, Y(11)), (X(U) - 2.4, Y(9))]),
    e("d2", "s3", "yes"), e("s3", "f")])
LW = 6.0; X, Y = mk(LW)
db = dict(title="Mobile App Dashboard", lane_w=LW, lanes=["Commuter / Driver", "Mobile Application", "SmartFlow NLEX Dashboard System"],
  nodes={"i": I(0, 0), "m0": M(0, 1), "d1": D(0, 2, "which view?", lx=-0.55, lha="right"),
    "v1": A(0, 3.3, "Traffic Forecast: select a forecast hour", dx=-1.9, w=1.9, h=0.9, wrap=18),
    "v2": A(0, 3.3, "Events: open the event-triggered forecasts", dx=0.1, w=1.9, h=0.9, wrap=18),
    "v3": A(0, 3.3, "Hotspots: open the incident hotspots", dx=2.0, w=1.75, h=0.9, wrap=16),
    "mv": M(0, 4.5), "p1": A(1, 4.5, "Request the forecast view", w=2.4),
    "x1": A(2, 4.5, "Return the forecast: segment status by hour, arena event surge by exit, or exits ranked by the hotspot forecast", w=3.0, h=1.15, wrap=30),
    "p2": A(1, 5.9, "Render the view", w=2.2), "a2": A(0, 5.9, "Read the forecast and plan the trip", w=2.6),
    "d2": D(0, 6.9, "another view?"), "f": F(0, 7.9)},
  edges=[e("i", "m0"), e("m0", "d1"),
    e("d1", "v1", "traffic forecast", sp="l", dp="t", gpos=(X(0) - 0.6, Y(2) - 0.2), gha="right"),
    e("d1", "v2", "events", gpos=(X(0) + 0.15, Y(2) + 0.55), via=[(X(0), Y(2.6)), (X(0) + 0.1, Y(2.6))]),
    e("d1", "v3", "hotspots", sp="r", dp="t", gpos=(X(0) + 0.6, Y(2) - 0.2)),
    e("v1", "mv", sp="b", dp="l", via=[(X(0) - 1.9, Y(4.5))]), e("v2", "mv", sp="b", dp="t", via=[(X(0) + 0.1, Y(4.05)), (X(0), Y(4.05))]),
    e("v3", "mv", sp="b", dp="r", via=[(X(0) + 2.0, Y(4.5))]),
    e("mv", "p1", sp="b", dp="b", via=[(X(0), Y(5.0)), (X(1), Y(5.0))]),
    e("p1", "x1", sp="r", dp="l"), e("x1", "p2", sp="b", dp="r", via=[(X(2), Y(5.9))]), e("p2", "a2", sp="l", dp="r"), e("a2", "d2"),
    e("d2", "m0", "yes", sp="l", dp="l", gpos=(X(0) - 0.6, Y(6.9) - 0.2), gha="right", via=[(X(0) - 2.9, Y(6.9)), (X(0) - 2.9, Y(1))]),
    e("d2", "f", "no")])
PARTS["3.2.1.1.2.8"] = [si, db]

# ── 3.2.1.1.2.9 split: Corridor | Community ──────────────────────────────────────────────────────────────────
LW = 6.0; X, Y = mk(LW)
co = dict(title="Mobile App Corridor (Map)", lane_w=LW, lanes=["Commuter / Driver", "Mobile Application", "SmartFlow NLEX Dashboard System"],
  nodes={"i": I(0, 0), "a0": A(0, 1, "Open the Corridor tab", w=2.4), "d1": D(0, 2, "live or forecast?", lx=-0.55, lha="right"),
    "a1": A(0, 3.1, "Choose a forecast hour", dx=1.4, w=2.2), "m1": M(0, 4.1),
    "x1": A(2, 4.1, "Supply the live or forecast traffic by exit", w=2.8),
    "p1": A(1, 5.2, "Render a map of each exit's status", w=2.6), "a2": A(0, 5.2, "View the map", w=2.0), "f": F(0, 6.2)},
  edges=[e("i", "a0"), e("a0", "d1"), e("d1", "a1", "forecast", sp="r", dp="t", gpos=(X(0) + 0.6, Y(2) - 0.2)),
    e("d1", "m1", "live", gpos=(X(0) + 0.08, Y(2) + 0.55)), e("a1", "m1", sp="b", dp="r", via=[(X(0) + 1.4, Y(4.1))]),
    e("m1", "x1", sp="b", dp="l", via=[(X(0), Y(4.6)), (X(1) + 2.4, Y(4.6)), (X(1) + 2.4, Y(4.1))]),
    e("x1", "p1", sp="b", dp="r", via=[(X(2), Y(5.2))]), e("p1", "a2", sp="l", dp="r"), e("a2", "f")])
cm = dict(title="Mobile App Community", lane_w=LW, lanes=["Commuter / Driver", "Mobile Application (Supabase)"],
  nodes={"i": I(0, 0), "a0": A(0, 1, "Open the Community tab", w=2.4), "d1": D(0, 2, "view or post?", lx=-0.55, lha="right"),
    "p1": A(1, 2, "Show community updates and recent incidents", w=2.8),
    "a1": A(0, 3.2, "Write an update or an incident report, with optional photos", w=2.8, h=0.9, wrap=26),
    "p2": A(1, 3.2, "Store the post (Supabase) and add it to the feed", w=2.8), "m1": M(0, 4.4), "f": F(0, 5.4)},
  edges=[e("i", "a0"), e("a0", "d1"), e("d1", "p1", "view", sp="r", dp="l", gpos=(X(0) + 0.6, Y(2) - 0.2)),
    e("d1", "a1", "post", gpos=(X(0) + 0.08, Y(2) + 0.55)), e("a1", "p2", sp="r", dp="l"),
    e("p1", "m1", sp="r", dp="r", via=[(X(1) + 2.6, Y(2)), (X(1) + 2.6, Y(4.4))]),
    e("p2", "m1", sp="b", dp="r", via=[(X(1), Y(4.4))]), e("m1", "f")])
PARTS["3.2.1.1.2.9"] = [co, cm]

# ── 3.2.1.1.2.10 split: AI Assistant | Alerts ────────────────────────────────────────────────────────────────
LW = 5.6; X, Y = mk(LW)
ai = dict(title="Mobile App AI Assistant", lane_w=LW, lanes=["Commuter / Driver", "Mobile Application", "AI Assistant (Qwen via OpenRouter)", "SmartFlow NLEX Dashboard System"],
  nodes={"i": I(0, 0), "m0": M(0, 1), "a1": A(0, 2, "Ask about NLEX traffic in English, Tagalog or a mix", w=2.4, h=0.85),
    "p1": A(1, 2, "Send the question", w=2.2), "g0": D(2, 2, "about the NLEX corridor?", lx=-0.55, lha="right", ly=-0.5),
    "g1": A(2, 3.2, "Decline politely", dx=-1.3, w=1.9), "g2": A(2, 3.2, "Call the tools: corridor status, overview, exits", dx=1.2, w=2.2, h=0.85),
    "x1": A(3, 3.2, "Return the live corridor data", w=2.6), "g3": A(2, 4.4, "Phrase the answer in plain language", dx=1.2, w=2.2),
    "gm": M(2, 5.5), "p2": A(1, 5.5, "Show the answer", w=2.0), "a2": A(0, 5.5, "Read the answer", w=2.0),
    "d1": D(0, 6.5, "ask again?"), "f": F(0, 7.5)},
  edges=[e("i", "m0"), e("m0", "a1"), e("a1", "p1", sp="r", dp="l"), e("p1", "g0", sp="r", dp="l"),
    e("g0", "g1", "no", sp="b", dp="t", gpos=(X(2) - 0.7, Y(2) + 0.5), gha="right", via=[(X(2), Y(2.6)), (X(2) - 1.3, Y(2.6))]),
    e("g0", "g2", "yes", sp="r", dp="t", gpos=(X(2) + 0.6, Y(2) - 0.2), via=[(X(2) + 1.2, Y(2))]),
    e("g2", "x1", sp="r", dp="l"), e("x1", "g3", sp="b", dp="r", via=[(X(3), Y(4.4))]),
    e("g1", "gm", sp="b", dp="l", via=[(X(2) - 1.3, Y(5.5))]), e("g3", "gm", sp="b", dp="r", via=[(X(2) + 1.2, Y(5.5))]),
    e("gm", "p2", sp="l", dp="r"), e("p2", "a2", sp="l", dp="r"), e("a2", "d1"),
    e("d1", "m0", "yes", sp="l", dp="l", gpos=(X(0) - 0.6, Y(6.5) - 0.2), gha="right", via=[(X(0) - 2.4, Y(6.5)), (X(0) - 2.4, Y(1))]),
    e("d1", "f", "no")])
LW = 6.0; X, Y = mk(LW)
alr = dict(title="Mobile App Alerts", lane_w=LW, lanes=["Commuter / Driver", "Mobile Application"],
  nodes={"i": I(0, 0), "a1": A(0, 1, "Turn smart alerts on or off", w=2.4), "d1": D(1, 1, "alerts on?", lx=0.55),
    "p1": A(1, 2.2, "While the app is open, show new incident reports and operator advisories", w=2.8, h=0.95, wrap=26),
    "m1": M(1, 3.4), "a2": A(0, 3.4, "View alerts, advisories and maintenance notices in the Alerts tab", w=2.8, h=0.9, wrap=26), "f": F(0, 4.5)},
  edges=[e("i", "a1"), e("a1", "d1", sp="r", dp="l"), e("d1", "p1", "yes", gpos=(X(1) + 0.08, Y(1) + 0.55)),
    e("d1", "m1", "no", sp="r", dp="r", gpos=(X(1) + 0.6, Y(1) - 0.2), via=[(X(1) + 2.0, Y(1)), (X(1) + 2.0, Y(3.4))]),
    e("p1", "m1"), e("m1", "a2", sp="l", dp="r"), e("a2", "f")])
PARTS["3.2.1.1.2.10"] = [ai, alr]

if __name__ == "__main__":
    os.makedirs("out", exist_ok=True)
    keys = sys.argv[1:] or sorted(set(DIAGRAMS) | set(PARTS))
    for k in keys:
        if k in PARTS:
            files = []
            for j, p in enumerate(PARTS[k]):
                fn = f"out/_{k}_{j}.png"
                draw(p, fn)
                files.append(fn)
            stack(files, f"out/{k}.png")
        else:
            draw(DIAGRAMS[k], f"out/{k}.png")
        print("drew", k)
