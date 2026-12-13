"""UML activity-diagram specs for Chapter 3 (replacing the flowcharts and swimlane flowcharts)."""
import sys
from uml import draw, ROW, HEAD

OUT = "out"


def mk(LW):
    X = lambda l, dx=0: l * LW + LW / 2 + dx
    Y = lambda r: HEAD + 0.55 + r * ROW
    return X, Y


def A(l, r, label, dx=0, w=2.3, h=0.72, wrap=24):
    return dict(t="action", lane=l, row=r, dx=dx, label=label, w=w, h=h, wrap=wrap)


def D(l, r, label="", dx=0, **k):
    return dict(t="decision", lane=l, row=r, dx=dx, label=label, **k)


def M(l, r, dx=0):
    return dict(t="merge", lane=l, row=r, dx=dx)


def I(l, r, dx=0):
    return dict(t="initial", lane=l, row=r, dx=dx)


def F(l, r, dx=0):
    return dict(t="final", lane=l, row=r, dx=dx)


def e(s, d, g=None, **k):
    x = dict(s=s, d=d, **k)
    if g:
        x["g"] = g
    return x


DIAGRAMS = {}

# ── 3.2.1.1.1.1 Existing business process ─────────────────────────────────────────────────────────────────────
LW = 5.4; X, Y = mk(LW)
DIAGRAMS["3.2.1.1.1.1"] = dict(title="Existing NLEX Data-to-Insight Process", lane_w=LW,
  lanes=["Central IT (Data Engineering)", "Central Operations: Big Data Analytics Team", "Executive Leadership"],
  nodes={
    "i": I(0, 0), "a1": A(0, 1, "Ingest data from toll systems and lane alarms (Apache NiFi on Kubernetes)", w=3.0, wrap=30),
    "d1": D(0, 2, "source type?"), "a2": A(0, 3, "Connect to source databases", dx=-1.2, w=2.05, wrap=20),
    "a3": A(0, 3, "Receive file-based transfers", dx=1.2, w=2.05, wrap=20), "m1": M(0, 4),
    "a4": A(0, 5, "Land raw data in MinIO / Amazon S3", w=2.8), "a5": A(0, 6, "Validate raw data"), "d2": D(0, 7, "valid?"),
    "o1": dict(t="datastore", lane=0, row=8, label="Bronze layer (Databricks)", w=2.4, h=0.66),
    "a6": A(0, 9, "Cleanse and standardize data"),
    "o2": dict(t="datastore", lane=0, row=10, label="Silver layer (Databricks)", w=2.4, h=0.66),
    "b1": A(1, 10, "Apply business logic to curate datasets", w=2.6),
    "o3": dict(t="datastore", lane=1, row=11, label="Gold layer: traffic demand and road quality datasets", w=2.9, h=0.8, wrap=28),
    "b2": A(1, 12, "Build Power BI reports and spreadsheet models", w=2.6), "b3": A(1, 13, "Validate analytical output"),
    "d3": D(1, 14, "valid insight?"), "c1": A(2, 14, "Receive validated reports and insights", w=2.6),
    "c2": A(2, 15, "Make data-driven operational decisions", w=2.6), "f": F(2, 16)},
  edges=[e("i", "a1"), e("a1", "d1"),
    e("d1", "a2", "database", sp="l", dp="t", gpos=(X(0) - 0.95, Y(2) - 0.18), gha="right"),
    e("d1", "a3", "file", sp="r", dp="t", gpos=(X(0) + 0.95, Y(2) - 0.18)),
    e("a2", "m1", sp="b", dp="l"), e("a3", "m1", sp="b", dp="r"), e("m1", "a4"), e("a4", "a5"), e("a5", "d2"),
    e("d2", "o1", "yes"),
    e("d2", "a1", "no: re-ingest", sp="l", dp="l", gpos=(X(0) - 0.5, Y(7) - 0.22), gha="right", via=[(X(0) - 2.5, Y(7)), (X(0) - 2.5, Y(1))]),
    e("o1", "a6"), e("a6", "o2"), e("o2", "b1", sp="r", dp="l"), e("b1", "o3"), e("o3", "b2"), e("b2", "b3"), e("b3", "d3"),
    e("d3", "b2", "no: revise", sp="l", dp="l", gpos=(X(1) - 0.5, Y(14) - 0.22), gha="right", via=[(X(1) - 2.2, Y(14)), (X(1) - 2.2, Y(12))]),
    e("d3", "c1", "yes", sp="r", dp="l"), e("c1", "c2"), e("c2", "f")])

# ── 3.2.1.1.2.1 Dashboard login and overview ──────────────────────────────────────────────────────────────────
LW = 5.8; X, Y = mk(LW)
U, S = 0, 1
DIAGRAMS["3.2.1.1.2.1"] = dict(title="Dashboard Sign-in and Overview", lane_w=LW,
  lanes=["Operator (TCC Operator, Data Analyst, Incident Operator)", "SmartFlow NLEX System"],
  nodes={
    "i": I(U, 0, -1.2), "a0": A(U, 1, "Open the sign-in page", dx=-1.2, w=2.1), "d0": D(U, 2, "forgot password?", dx=-1.2),
    "r1": A(U, 3, "Request a password reset", dx=1.35, w=2.1), "r2": A(S, 3, "Email a reset link"),
    "r3": A(U, 4, "Open the link and enter the authenticator code", dx=1.35, w=2.1, h=0.8, wrap=20),
    "r4": A(S, 4, "Verify the code"), "rd": D(S, 5, "valid?"),
    "r5": A(U, 6, "Enter a new password", dx=1.35, w=2.1), "r6": A(S, 6, "Save the new password"),
    "m0": M(U, 7, -1.2), "a1": A(U, 8, "Enter email and password", dx=-1.2, w=2.1),
    "s1": A(S, 8, "Check the credentials"), "d1": D(S, 9, "valid?"), "d2": D(S, 10, "device trusted in the last 7 days?", lx=0.55),
    "a2": A(U, 11, "Enter the 6-digit authenticator code (TOTP)", dx=-1.2, w=2.1, h=0.8, wrap=20),
    "s2": A(S, 11, "Verify the code"), "d3": D(S, 12, "valid?"), "m2": M(S, 13),
    "s3": A(S, 14, "Read the account's role and apply role-based access", w=2.8, wrap=28),
    "s4": A(S, 15, "Show the Overview: live corridor status by exit (Waze), traffic KPIs and the modules the role may open", w=3.4, h=0.95, wrap=34),
    "a3": A(U, 16, "View the Overview and open a module", dx=-1.2, w=2.2), "f": F(U, 17, -1.2)},
  edges=[e("i", "a0"), e("a0", "d0"),
    e("d0", "r1", "yes", sp="r", dp="t", gpos=(X(U) - 0.6, Y(2) - 0.2)),
    e("d0", "m0", "no", gpos=(X(U) - 1.15, Y(2) + 0.6)),
    e("r1", "r2", sp="r", dp="l"), e("r2", "r3", sp="b", dp="r", via=[(X(S), Y(3.55)), (X(U) + 2.65, Y(3.55)), (X(U) + 2.65, Y(4))]),
    e("r3", "r4", sp="r", dp="l"), e("r4", "rd"),
    e("rd", "r3", "no", sp="l", dp="b", gpos=(X(S) - 0.6, Y(5) - 0.2), gha="right", via=[(X(U) + 1.35, Y(5))]),
    e("rd", "r5", "yes", sp="b", dp="r", gpos=(X(S) + 0.08, Y(5) + 0.55), via=[(X(S), Y(5.6)), (X(U) + 2.65, Y(5.6)), (X(U) + 2.65, Y(6))]),
    e("r5", "r6", sp="r", dp="l"),
    e("r6", "m0", sp="b", dp="r", via=[(X(S), Y(7))]),
    e("m0", "a1"), e("a1", "s1", sp="r", dp="l"), e("s1", "d1"),
    e("d1", "m0", "no", sp="l", dp="l", gpos=(X(S) - 0.6, Y(9) - 0.2), gha="right", via=[(X(U) - 2.6, Y(9)), (X(U) - 2.6, Y(7))]),
    e("d1", "d2", "yes"),
    e("d2", "a2", "no", sp="l", dp="r", gpos=(X(S) - 0.6, Y(10) - 0.2), gha="right", via=[(X(U) + 0.2, Y(10)), (X(U) + 0.2, Y(11))]),
    e("d2", "m2", "yes", sp="r", dp="r", gpos=(X(S) + 0.6, Y(10) - 0.2), via=[(X(S) + 2.4, Y(10)), (X(S) + 2.4, Y(13))]),
    e("a2", "s2", sp="r", dp="l"), e("s2", "d3"),
    e("d3", "a2", "no", sp="l", dp="b", gpos=(X(S) - 0.6, Y(12) - 0.2), gha="right", via=[(X(U) - 1.2, Y(12))]),
    e("d3", "m2", "yes"), e("m2", "s3"), e("s3", "s4"),
    e("s4", "a3", sp="b", dp="t", via=[(X(S), Y(15.55)), (X(U) - 1.2, Y(15.55))]), e("a3", "f")])

# ── 3.2.1.1.2.2 Traffic and Incident ──────────────────────────────────────────────────────────────────────────
LW = 7.0; X, Y = mk(LW)
DIAGRAMS["3.2.1.1.2.2"] = dict(title="Traffic and Incident Analytics", lane_w=LW,
  lanes=["Operator (TCC Operator, Data Analyst, Incident Operator)", "SmartFlow NLEX System"],
  nodes={
    "i": I(0, 0), "a1": A(0, 1, "Open the Traffic or Incidents tab", w=2.6), "m0": M(0, 2), "a2": A(0, 3, "Choose a view"),
    "d1": D(1, 3, "which view?", lx=0.55),
    "s1": A(1, 4.5, "Descriptive: compute historical patterns from the warehouse (volume trends, plazas, hour-by-weekday, jam speed, holiday and event impact, hotspots, causes, wet vs dry, clearance) with an insight per chart", dx=-2.2, w=2.2, h=2.3, wrap=21),
    "s2": A(1, 4.5, "Predictive: read the champion forecasts (daily and 48-hour volume, congestion by exit, event surge, incidents, hotspots, response time) with held-out accuracy and a narrative", dx=0, w=2.0, h=2.3, wrap=19),
    "s3": A(1, 4.5, "Prescriptive: compute recommendations from the forecasts (staffing priority, congestion response, event ranking, patrol placement and alert hours, clearance escalation)", dx=2.2, w=2.1, h=2.3, wrap=20),
    "m1": M(1, 6), "s4": A(1, 7, "Render the charts, forecasts and recommendations", w=2.8),
    "a3": A(0, 7, "Review the results and decide on an action", w=2.6), "d2": D(0, 8, "another view?"), "f": F(0, 9)},
  edges=[e("i", "a1"), e("a1", "m0"), e("m0", "a2"), e("a2", "d1", sp="r", dp="l"),
    e("d1", "s1", "descriptive", sp="l", dp="t", gpos=(X(1) - 0.7, Y(3) - 0.2), gha="right"),
    e("d1", "s2", "predictive", gpos=(X(1) + 0.08, Y(3) + 0.55)),
    e("d1", "s3", "prescriptive", sp="r", dp="t", gpos=(X(1) + 0.7, Y(3) - 0.2)),
    e("s1", "m1", sp="b", dp="l"), e("s2", "m1"), e("s3", "m1", sp="b", dp="r"), e("m1", "s4"),
    e("s4", "a3", sp="l", dp="r"), e("a3", "d2"),
    e("d2", "m0", "yes", sp="l", dp="l", gpos=(X(0) - 0.6, Y(8) - 0.2), gha="right", via=[(X(0) - 2.3, Y(8)), (X(0) - 2.3, Y(2))]),
    e("d2", "f", "no")])

# ── 3.2.1.1.2.3 Emission and Map Comparison ───────────────────────────────────────────────────────────────────
LW = 7.0; X, Y = mk(LW)
DIAGRAMS["3.2.1.1.2.3"] = dict(title="Emissions and Map Comparison", lane_w=LW,
  lanes=["Operator", "SmartFlow NLEX System"],
  nodes={
    "i": I(0, 0), "d0": D(0, 1, "which feature?"),
    "e1": A(0, 2.2, "Open the Emissions tab and choose a view", dx=-1.6, w=2.6),
    "d1": D(1, 2.2, "which view?", lx=0.55),
    "s1": A(1, 3.8, "Descriptive: CO₂ from vehicle-km and per-class factors; trends by class, hour and weekday, pollutant shares, heavy-vehicle share, delay CO₂ from incident queues, air quality", dx=-2.2, w=2.2, h=2.2, wrap=21),
    "s2": A(1, 3.8, "Predictive: the champion corridor CO₂ forecast and the forecast fleet mix, with held-out accuracy", dx=0, w=2.0, h=2.2, wrap=19),
    "s3": A(1, 3.8, "Prescriptive: faster clearance of lane blockages with its CO₂ reduction, a Class 3 time-window advisory, and where a Class 3 surcharge would apply", dx=2.2, w=2.1, h=2.2, wrap=20),
    "m1": M(1, 5.3),
    "c1": A(0, 2.2, "Open Map Comparison and select an hour", dx=1.6, w=2.6),
    "c2": A(1, 6.4, "Show the live Waze map beside the forecast map; draw maintenance in progress as a closure on both", w=3.4, h=0.9, wrap=34),
    "c3": A(1, 7.5, "Show the corridor strip and summary statistics by exit", w=3.0),
    "m2": M(0, 8.6), "a9": A(0, 9.6, "Review and decide on an action", w=2.6), "f": F(0, 10.6)},
  edges=[e("i", "d0"),
    e("d0", "e1", "Emissions (TCC Operator or Data Analyst)", sp="l", dp="t", gpos=(X(0) - 0.55, Y(1) - 0.22), gha="right"),
    e("d0", "c1", "Map Comparison", sp="r", dp="t", gpos=(X(0) + 0.55, Y(1) - 0.22)),
    e("e1", "d1", sp="r", dp="l", via=[(X(0) + 0.05, Y(2.2)), (X(0) + 0.05, Y(2.75)), (X(1) - 1.6, Y(2.75)), (X(1) - 1.6, Y(2.2))]),
    e("d1", "s1", "descriptive", sp="l", dp="t", gpos=(X(1) - 0.7, Y(2.2) - 0.2), gha="right"),
    e("d1", "s2", "predictive", gpos=(X(1) + 0.08, Y(2.2) + 0.55)),
    e("d1", "s3", "prescriptive", sp="r", dp="t", gpos=(X(1) + 0.7, Y(2.2) - 0.2)),
    e("s1", "m1", sp="b", dp="l"), e("s2", "m1"), e("s3", "m1", sp="b", dp="r"),
    e("c1", "c2", sp="b", dp="l", via=[(X(0) + 1.6, Y(6.4))]), e("c2", "c3"),
    e("m1", "m2", sp="l", dp="r", via=[(X(0) + 0.6, Y(5.3)), (X(0) + 0.6, Y(8.6))]),
    e("c3", "m2", sp="b", dp="b", via=[(X(1), Y(8.25)), (X(0) + 1.0, Y(8.25)), (X(0) + 1.0, Y(9.0)), (X(0), Y(9.0))]),
    e("m2", "a9"), e("a9", "f")])

# ── 3.2.1.1.2.4 Maintenance and Mobile Control Centre ─────────────────────────────────────────────────────────
LW = 6.4; X, Y = mk(LW)
DIAGRAMS["3.2.1.1.2.4"] = dict(title="Maintenance and Mobile App Control Centre", lane_w=LW,
  lanes=["Operator", "SmartFlow NLEX System", "Mobile Application"],
  nodes={
    "i": I(0, 0), "a0": A(0, 1, "Open Maintenance or the Mobile App Control Centre", w=3.0), "d0": D(1, 1, "role?"),
    "v1": A(1, 2.2, "Show the schedule, the phone preview and published advisories, read-only", dx=1.6, w=2.6, h=0.85),
    "fv": dict(t="flowfinal", lane=1, row=3.4, dx=1.6),
    "d1": D(0, 2.2, "which feature?", dx=-0.2),
    "m1": A(0, 3.4, "Create or edit a schedule: stretch, carriageway, time", dx=-1.6, w=2.6),
    "s1": A(1, 3.4, "Check against schedules on the same stretch, carriageway and time", dx=-1.4, w=2.6, h=0.85),
    "dc": D(1, 4.6, "conflict?", dx=-1.4), "m2": A(0, 4.6, "Review the warning", dx=-1.6, w=2.2),
    "dk": D(0, 5.6, "edit or keep?", dx=-1.6), "mm": M(1, 6.6, -1.4),
    "s2": A(1, 7.6, "Store the schedule and publish it", dx=-1.4, w=2.6), "p1": A(2, 7.6, "Show the maintenance notice to commuters", w=2.6),
    "m3": A(0, 8.8, "Mark in progress (closure drawn on the maps), then done; or cancel with a reason", dx=-1.6, w=2.8, h=0.95, wrap=27),
    "c1": A(0, 3.4, "Turn app features on or off; write advisories (≤ 280 characters, tone, publish; up to six)", dx=1.7, w=2.6, h=1.05, wrap=25),
    "c2": A(1, 4.6, "Show the phone preview", dx=1.6, w=2.2), "c3": A(0, 5.6, "Save and publish", dx=1.7, w=2.2),
    "dv": D(1, 6.6, "valid?", dx=1.6), "c4": A(1, 7.6, "Show the reason", dx=1.9, w=1.9),
    "c5": A(1, 8.8, "Store the settings", dx=1.6, w=2.2), "p2": A(2, 8.8, "Show the changes on the next refresh", w=2.6),
    "mf": M(0, 10.0), "f": F(0, 11.0)},
  edges=[e("i", "a0"), e("a0", "d0", sp="r", dp="l"),
    e("d0", "v1", "Data Analyst or Incident Operator", sp="r", dp="t", gpos=(X(1) + 0.55, Y(1) - 0.22)), e("v1", "fv"),
    e("d0", "d1", "TCC Operator", sp="b", dp="r", gpos=(X(1) + 0.08, Y(1) + 0.55), via=[(X(1), Y(2.2))]),
    e("d1", "m1", "Maintenance", sp="l", dp="t", gpos=(X(0) - 0.8, Y(2.2) - 0.22), gha="right"),
    e("d1", "c1", "Mobile Control Centre", sp="b", dp="t", gpos=(X(0) + 0.3, Y(2.2) + 0.5), via=[(X(0) - 0.2, Y(2.75)), (X(0) + 1.7, Y(2.75))]),
    e("m1", "s1", sp="r", dp="l"), e("s1", "dc"),
    e("dc", "m2", "yes", sp="l", dp="r", gpos=(X(1) - 2.05, Y(4.6) - 0.2), gha="right"), e("m2", "dk"),
    e("dk", "m1", "edit", sp="l", dp="l", gpos=(X(0) - 2.0, Y(5.6) - 0.2), gha="right", via=[(X(0) - 3.05, Y(5.6)), (X(0) - 3.05, Y(3.4))]),
    e("dk", "mm", "keep", sp="b", dp="l", gpos=(X(0) - 1.55, Y(5.6) + 0.55), via=[(X(0) - 1.6, Y(6.6))]),
    e("dc", "mm", "no", gpos=(X(1) - 1.35, Y(4.6) + 0.55)), e("mm", "s2"), e("s2", "p1", sp="r", dp="l"),
    e("s2", "m3", sp="b", dp="r", via=[(X(1) - 1.4, Y(8.8))]),
    e("c1", "c2", sp="r", dp="t", via=[(X(1) + 1.6, Y(3.4))]), e("c2", "c3", sp="l", dp="t", via=[(X(0) + 1.7, Y(4.6))]),
    e("c3", "dv", sp="r", dp="t", via=[(X(1) + 1.6, Y(5.6))]),
    e("dv", "c4", "no", sp="r", dp="t", gpos=(X(1) + 2.15, Y(6.6) - 0.2), via=[(X(1) + 1.9, Y(6.6))]),
    e("c4", "c1", sp="r", dp="r", via=[(X(1) + 3.05, Y(7.6)), (X(1) + 3.05, Y(4.0)), (X(0) + 3.05, Y(4.0)), (X(0) + 3.05, Y(3.4))]),
    e("dv", "c5", "yes", sp="b", dp="t", gpos=(X(1) + 1.25, Y(6.6) + 0.55), via=[(X(1) + 1.6, Y(7.15)), (X(1) + 0.6, Y(7.15)), (X(1) + 0.6, Y(8.3)), (X(1) + 1.6, Y(8.3))]),
    e("c5", "p2", sp="r", dp="l"),
    e("m3", "mf", sp="b", dp="l", via=[(X(0) - 1.6, Y(10.0))]),
    e("c5", "mf", sp="b", dp="r", via=[(X(1) + 1.6, Y(10.0))]), e("mf", "f")])

# ── 3.2.1.1.2.5 Agent-Based Simulation Sandbox (with response strategies) ─────────────────────────────────────
LW = 6.4; X, Y = mk(LW)
DIAGRAMS["3.2.1.1.2.5"] = dict(title="Agent-Based Simulation Sandbox", lane_w=LW,
  lanes=["Operator (TCC Operator, Data Analyst, Incident Operator)", "SmartFlow NLEX System", "AI Model (GLM)"],
  nodes={
    "i": I(0, 0), "a1": A(0, 1, "Open the Simulation Sandbox tab", w=2.6),
    "s1": A(1, 1, "Open the sandbox with a live simulation running", w=2.8),
    "a2": A(0, 2.2, "Set up the road: a km stretch and inflow, or a forecast day or an event day", w=3.0, h=0.9, wrap=30),
    "s2": A(1, 2.2, "Load the recorded traffic, forecasts and incident records; build the agent-based simulation", w=3.0, h=0.9, wrap=30),
    "m0": M(0, 3.4), "d1": D(0, 4.3, "how to test a change?", lx=0.55),
    "b1": A(0, 5.7, "Add interventions: close lanes, set a speed limit, borrow a lane, shut booths", dx=-1.95, w=2.0, h=1.15, wrap=19),
    "b2": A(0, 5.7, "Add a real-incident scenario: breakdown, collision, overturn, flood, roadworks, rain", dx=0.15, w=2.0, h=1.15, wrap=19),
    "b3": A(0, 5.7, "Type a command in English, Filipino or Taglish", dx=2.2, w=1.75, h=1.15, wrap=17),
    "g1": A(2, 5.7, "Turn the command into proposed changes", w=2.6),
    "b4": A(0, 7.0, "Review the proposed changes and apply", dx=2.2, w=1.75, h=0.9, wrap=17),
    "m1": M(0, 8.0),
    "s3": A(1, 8.0, "Run the vehicles; measure speed, flow, queue, crossing time and CO₂; show the live recommendation", w=3.2, h=0.95, wrap=32),
    "a3": A(0, 9.2, "Read the results and the recommendation", w=2.6), "d2": D(0, 10.2, "evaluate response strategies?", lx=0.55),
    "s4": A(1, 11.3, "Run every response that applies (and the operator's own setup) against doing nothing: 5 runs each, same seeds", w=3.2, h=1.0, wrap=32),
    "s5": A(1, 12.5, "Rank the strategies by throughput and delay; show the recommended response and its 95% range", w=3.2, h=0.95, wrap=32),
    "a4": A(0, 12.5, "Decide: apply the recommended response, keep the own setup, or test again", w=2.9, h=0.9, wrap=28),
    "d3": D(0, 13.6, "test again?"), "m2": M(0, 14.6),
    "a5": A(0, 15.6, "Compare with the baseline, replay the incident, or export the run (CSV)", w=3.0, h=0.9, wrap=30),
    "f": F(0, 16.6)},
  edges=[e("i", "a1"), e("a1", "s1", sp="r", dp="l"), e("s1", "a2", sp="b", dp="r", via=[(X(1), Y(1.6)), (X(0) + 2.9, Y(1.6)), (X(0) + 2.9, Y(2.2))]),
    e("a2", "s2", sp="r", dp="l"), e("s2", "m0", sp="b", dp="r", via=[(X(1), Y(3.4))]), e("m0", "d1"),
    e("d1", "b1", "intervention", sp="l", dp="t", gpos=(X(0) - 0.6, Y(4.3) - 0.2), gha="right"),
    e("d1", "b2", "scenario", gpos=(X(0) + 0.08, Y(4.3) + 0.55), via=[(X(0), Y(4.85)), (X(0) + 0.15, Y(4.85))]),
    e("d1", "b3", "command", sp="r", dp="t", gpos=(X(0) + 0.6, Y(4.3) - 0.2)),
    e("b3", "g1", sp="r", dp="l"), e("g1", "b4", sp="b", dp="r", via=[(X(2), Y(7.0))]),
    e("b1", "m1", sp="b", dp="l", via=[(X(0) - 1.95, Y(8.0))]), e("b2", "m1", sp="b", dp="t", via=[(X(0) + 0.15, Y(7.6)), (X(0), Y(7.6))]),
    e("b4", "m1", sp="b", dp="r", via=[(X(0) + 2.2, Y(8.0))]),
    e("m1", "s3", sp="r", dp="l"), e("s3", "a3", sp="b", dp="r", via=[(X(1), Y(9.2))]), e("a3", "d2"),
    e("d2", "s4", "yes", sp="r", dp="t", gpos=(X(0) + 0.6, Y(10.2) - 0.2), via=[(X(1), Y(10.2))]), e("s4", "s5"),
    e("s5", "a4", sp="l", dp="r"), e("a4", "d3"),
    e("d3", "m0", "yes", sp="l", dp="l", gpos=(X(0) - 0.6, Y(13.6) - 0.2), gha="right", via=[(X(0) - 3.05, Y(13.6)), (X(0) - 3.05, Y(3.4))]),
    e("d3", "m2", "no"), e("d2", "m2", "no", sp="l", dp="l", gpos=(X(0) - 0.6, Y(10.2) - 0.2), gha="right", via=[(X(0) - 2.6, Y(10.2)), (X(0) - 2.6, Y(14.6))]),
    e("m2", "a5"), e("a5", "f")])

# ── 3.2.1.1.2.6 Data Management and Audit Log ─────────────────────────────────────────────────────────────────
LW = 6.0; X, Y = mk(LW)
DIAGRAMS["3.2.1.1.2.6"] = dict(title="Data Management and Audit Log", lane_w=LW,
  lanes=["Data Analyst", "TCC Operator and Incident Operator", "SmartFlow NLEX System"],
  nodes={
    "i": I(0, 0), "d0": D(0, 1, "which feature?"),
    "u1": A(0, 2.2, "Upload a file (CSV, TSV, JSON, XLSX or XLS)", dx=-1.2, w=2.4),
    "s1": A(2, 2.2, "Classify the file from its headers: toll, accident or breakdown", w=2.8, h=0.85),
    "s2": A(2, 3.4, "Validate every record through the validation gates", w=2.8),
    "dc": D(2, 4.5, "check only?"), "s3": A(2, 5.6, "Report what would load; save nothing", dx=-1.5, w=2.3),
    "s4": A(2, 5.6, "Load and publish the accepted records to the warehouse", dx=1.4, w=2.4, h=0.85),
    "m1": M(2, 6.8), "u2": A(0, 6.8, "Review the upload history", dx=-1.2, w=2.3), "du": D(0, 7.8, "undo a recent upload?", dx=-1.2),
    "s5": A(2, 8.8, "Undo the upload", w=2.2), "m2": M(0, 9.8, -1.2),
    "v0": A(1, 2.2, "Open Data Management", w=2.4), "v1": A(2, 7.8, "Show the upload and weekly retraining history (read-only)", dx=-0.4, w=0.01, h=0.01),
    "v2": A(1, 3.4, "View the upload and weekly retraining history (read-only)", w=2.6, h=0.85),
    "fv": dict(t="flowfinal", lane=1, row=4.5),
    "l1": A(0, 2.2, "Open the Audit Log", dx=1.5, w=2.0),
    "l2": A(2, 0.9, "Record every action and page view as a log", dx=1.6, w=2.4, h=0.8, wrap=22),
    "l3": A(0, 3.4, "Search and filter by category, severity and time; export as JSON", dx=1.5, w=2.3, h=1.05, wrap=21),
    "f": F(0, 10.8)},
  edges=[e("i", "d0"),
    e("d0", "u1", "Data Management", sp="l", dp="t", gpos=(X(0) - 0.6, Y(1) - 0.22), gha="right"),
    e("d0", "l1", "Audit Log", sp="r", dp="t", gpos=(X(0) + 0.6, Y(1) - 0.22)),
    e("u1", "s1", sp="b", dp="l", via=[(X(0) - 1.2, Y(2.75)), (X(2) - 1.9, Y(2.75)), (X(2) - 1.9, Y(2.2))]),
    e("s1", "s2"), e("s2", "dc"),
    e("dc", "s3", "yes", sp="l", dp="t", gpos=(X(2) - 0.6, Y(4.5) - 0.2), gha="right"),
    e("dc", "s4", "no", sp="r", dp="t", gpos=(X(2) + 0.6, Y(4.5) - 0.2)),
    e("s3", "m1", sp="b", dp="l"), e("s4", "m1", sp="b", dp="r"),
    e("m1", "u2", sp="b", dp="b", via=[(X(2), Y(7.25)), (X(0) - 1.2, Y(7.25))]),
    e("u2", "du", sp="b", dp="t", via=[(X(0) - 1.2, Y(7.2))]),
    e("du", "s5", "yes", sp="r", dp="l", gpos=(X(0) - 0.6, Y(7.8) - 0.22), via=[(X(0) + 0.5, Y(7.8)), (X(0) + 0.5, Y(8.8))]),
    e("du", "m2", "no", gpos=(X(0) - 1.15, Y(7.8) + 0.55)), e("s5", "m2", sp="b", dp="r", via=[(X(2), Y(9.8))]),
    e("v0", "v2"), e("v2", "fv"),
    e("l1", "l3"), e("l2", "l1", sp="l", dp="r", via=[(X(1) + 1.5, Y(0.9)), (X(1) + 1.5, Y(1.6)), (X(0) + 2.9, Y(1.6)), (X(0) + 2.9, Y(2.2))]),
    e("l3", "m2", sp="b", dp="r", via=[(X(0) + 1.5, Y(9.8))]), e("m2", "f")])
# A TCC or Incident Operator enters at "Open Data Management" (their own initial node).
DIAGRAMS["3.2.1.1.2.6"]["nodes"]["i2"] = I(1, 1)
DIAGRAMS["3.2.1.1.2.6"]["edges"].append(e("i2", "v0"))
del DIAGRAMS["3.2.1.1.2.6"]["nodes"]["v1"]

# ── 3.2.1.1.2.7 Dashboard high level ──────────────────────────────────────────────────────────────────────────
LW = 7.4; X, Y = mk(LW)
DIAGRAMS["3.2.1.1.2.7"] = dict(title="SmartFlow NLEX Dashboard (High Level)", lane_w=LW,
  lanes=["Operator", "SmartFlow NLEX System"],
  nodes={
    "i": I(0, 0), "m0": M(0, 1), "a1": A(0, 2, "Enter email and password", w=2.4), "s1": A(1, 2, "Check the credentials"),
    "d1": D(1, 3, "valid?"), "m1": M(0, 4), "a2": A(0, 5, "Enter the 6-digit authenticator code (TOTP)", w=2.8),
    "s2": A(1, 5, "Verify the code"), "d2": D(1, 6, "valid?"),
    "s3": A(1, 7, "Read the account's role and load the matching dashboard (role-based access)", w=3.2, h=0.9, wrap=32),
    "d3": D(0, 8.2, "role?"),
    "r1": A(0, 9.9, "Incident Operator: Overview, Traffic, Incidents, Map Comparison, Sandbox; view Maintenance, Mobile Control, Data Management", dx=-2.4, w=2.25, h=1.9, wrap=21),
    "r2": A(0, 9.9, "Data Analyst: all of these plus Emissions and the Audit Log; upload and undo data; view Maintenance and Mobile Control", dx=0, w=2.25, h=1.9, wrap=21),
    "r3": A(0, 9.9, "TCC Operator: all of these plus Emissions; edit maintenance and the Mobile Control Centre; view Data Management", dx=2.4, w=2.25, h=1.9, wrap=21),
    "m2": M(0, 11.6),
    "s4": A(1, 11.6, "Process the warehouse data (ETL and data mart) through the analytics layer and render the results", w=3.4, h=0.95, wrap=34),
    "a3": A(0, 12.8, "Review the analytics and decide on an action", w=2.8), "f": F(0, 13.8)},
  edges=[e("i", "m0"), e("m0", "a1"), e("a1", "s1", sp="r", dp="l"), e("s1", "d1"),
    e("d1", "m0", "no", sp="l", dp="r", gpos=(X(1) - 0.6, Y(3) - 0.2), gha="right", via=[(X(0) + 2.0, Y(3)), (X(0) + 2.0, Y(1))]),
    e("d1", "m1", "yes", sp="b", dp="r", gpos=(X(1) + 0.08, Y(3) + 0.55), via=[(X(1), Y(4))]),
    e("m1", "a2"), e("a2", "s2", sp="r", dp="l"), e("s2", "d2"),
    e("d2", "m1", "no: retry", sp="l", dp="l", gpos=(X(1) - 0.6, Y(6) - 0.2), gha="right", via=[(X(0) - 2.6, Y(6)), (X(0) - 2.6, Y(4))]),
    e("d2", "s3", "yes"), e("s3", "d3", sp="b", dp="r", via=[(X(1), Y(8.2))]),
    e("d3", "r1", "Incident Operator", sp="l", dp="t", gpos=(X(0) - 0.6, Y(8.2) - 0.22), gha="right"),
    e("d3", "r2", "Data Analyst", gpos=(X(0) + 0.08, Y(8.2) + 0.55)),
    e("d3", "r3", "TCC Operator", sp="r", dp="t", gpos=(X(0) + 0.6, Y(8.2) - 0.22)),
    e("r1", "m2", sp="b", dp="l", via=[(X(0) - 2.4, Y(11.6))]), e("r2", "m2"), e("r3", "m2", sp="b", dp="r", via=[(X(0) + 2.4, Y(11.6))]),
    e("m2", "s4", sp="r", dp="l", via=[(X(0) + 3.4, Y(11.6)), (X(0) + 3.4, Y(11.6))]),
    e("s4", "a3", sp="b", dp="r", via=[(X(1), Y(12.8))]), e("a3", "f")])

# ── 3.2.1.1.2.8 Mobile login and dashboard ────────────────────────────────────────────────────────────────────
LW = 6.0; X, Y = mk(LW)
DIAGRAMS["3.2.1.1.2.8"] = dict(title="Mobile App Sign-in and Dashboard", lane_w=LW,
  lanes=["Commuter / Driver", "Mobile Application (Supabase authentication)", "SmartFlow NLEX Dashboard System"],
  nodes={
    "i": I(0, 0, -1.2), "d0": D(0, 1, "forgot password?", dx=-1.2),
    "r1": A(0, 2, "Request a password reset", dx=1.4, w=2.2), "r2": A(1, 2, "Email a reset link"),
    "r3": A(0, 3, "Open the link and enter the authenticator code", dx=1.4, w=2.2, h=0.85, wrap=20),
    "rd": D(1, 3, "valid?"), "r5": A(0, 4, "Enter a new password", dx=1.4, w=2.2), "r6": A(1, 4, "Save the new password"),
    "m0": M(0, 5, -1.2), "a1": A(0, 6, "Enter email and password", dx=-1.2, w=2.2), "d1": D(1, 6, "valid?"),
    "a2": A(0, 7, "Enter the authenticator code (TOTP)", dx=-1.2, w=2.2, h=0.8), "d2": D(1, 7, "valid?"),
    "s1": A(1, 8.1, "Open the Dashboard tab with the corridor's live status", w=2.8),
    "d3": D(0, 9.1, "which view?", dx=-0.2),
    "v1": A(0, 10.5, "Traffic Forecast: select a forecast hour", dx=-1.9, w=1.9, h=0.9, wrap=18),
    "v2": A(0, 10.5, "Events: open the event-triggered forecasts", dx=0.1, w=1.9, h=0.9, wrap=18),
    "v3": A(0, 10.5, "Hotspots: open the incident hotspots", dx=2.1, w=1.7, h=0.9, wrap=16),
    "x1": A(2, 10.5, "Predicted status of the segment (peak-hour and congestion forecast)", dx=0, w=3.0, h=0.85, wrap=30),
    "x2": A(2, 11.6, "Upcoming arena events with the expected surge at each exit", w=3.0, h=0.85, wrap=30),
    "x3": A(2, 12.7, "Exits ranked highest by the location-based hotspot forecast", w=3.0, h=0.85, wrap=30),
    "m1": M(1, 13.8), "s2": A(1, 14.8, "Render the forecast view"), "a9": A(0, 14.8, "Read the forecast and plan the trip", w=2.4),
    "f": F(0, 15.8)},
  edges=[e("i", "d0"),
    e("d0", "r1", "yes", sp="r", dp="t", gpos=(X(0) - 0.6, Y(1) - 0.2)), e("d0", "m0", "no", gpos=(X(0) - 1.15, Y(1) + 0.6)),
    e("r1", "r2", sp="r", dp="l"), e("r2", "r3", sp="b", dp="r", via=[(X(1), Y(2.55)), (X(0) + 2.75, Y(2.55)), (X(0) + 2.75, Y(3))]),
    e("r3", "rd", sp="r", dp="l"),
    e("rd", "r5", "yes", sp="b", dp="r", gpos=(X(1) + 0.08, Y(3) + 0.55), via=[(X(1), Y(3.6)), (X(0) + 2.75, Y(3.6)), (X(0) + 2.75, Y(4))]),
    e("rd", "r3", "no", sp="t", dp="t", gpos=(X(1) + 0.08, Y(3) - 0.55), via=[(X(1), Y(2.55) + 0.0), (X(0) + 1.4, Y(2.55))]),
    e("r5", "r6", sp="r", dp="l"), e("r6", "m0", sp="b", dp="r", via=[(X(1), Y(5))]),
    e("m0", "a1"), e("a1", "d1", sp="r", dp="l"),
    e("d1", "m0", "no", sp="t", dp="r", gpos=(X(1) + 0.08, Y(6) - 0.6), via=[(X(1), Y(5.45)), (X(0) + 0.3, Y(5.45)), (X(0) + 0.3, Y(5))]),
    e("d1", "a2", "yes", sp="b", dp="r", gpos=(X(1) + 0.08, Y(6) + 0.55), via=[(X(1), Y(6.55)), (X(0) + 0.6, Y(6.55)), (X(0) + 0.6, Y(7))]),
    e("a2", "d2", sp="b", dp="l", via=[(X(0) - 1.2, Y(7.55)), (X(1) - 0.9, Y(7.55)), (X(1) - 0.9, Y(7))]),
    e("d2", "a2", "no", sp="t", dp="r", gpos=(X(1) + 0.08, Y(7) - 0.6), via=[(X(1), Y(6.75)), (X(0) + 0.0, Y(6.75)), (X(0) + 0.0, Y(7))]),
    e("d2", "s1", "yes", gpos=(X(1) + 0.08, Y(7) + 0.55)), e("s1", "d3", sp="b", dp="r", via=[(X(1), Y(9.1))]),
    e("d3", "v1", "Traffic Forecast", sp="l", dp="t", gpos=(X(0) - 0.6, Y(9.1) - 0.22), gha="right"),
    e("d3", "v2", "Events", gpos=(X(0) - 0.12, Y(9.1) + 0.55), via=[(X(0) - 0.2, Y(9.75)), (X(0) + 0.1, Y(9.75))]),
    e("d3", "v3", "Hotspots", sp="r", dp="t", gpos=(X(0) + 0.6, Y(9.1) - 0.22)),
    e("v1", "x1", sp="b", dp="l", via=[(X(0) - 1.9, Y(11.1)), (X(1) - 2.5, Y(11.1)), (X(1) - 2.5, Y(10.5)), (X(2) - 1.5, Y(10.5))][:4] + [(X(2) - 1.6, Y(10.5))]),
    e("v2", "x2", sp="b", dp="l", via=[(X(0) + 0.1, Y(11.6))]),
    e("v3", "x3", sp="b", dp="l", via=[(X(0) + 2.1, Y(12.7))]),
    e("x1", "m1", sp="r", dp="r", via=[(X(2) + 2.1, Y(10.5)), (X(2) + 2.1, Y(13.8))]),
    e("x2", "m1", sp="r", dp="r", via=[(X(2) + 2.1, Y(11.6))]), e("x3", "m1", sp="r", dp="r", via=[(X(2) + 2.1, Y(12.7))]),
    e("m1", "s2"), e("s2", "a9", sp="l", dp="r"), e("a9", "f")])

# ── 3.2.1.1.2.9 Mobile corridor and community ─────────────────────────────────────────────────────────────────
LW = 6.0; X, Y = mk(LW)
DIAGRAMS["3.2.1.1.2.9"] = dict(title="Mobile App Corridor and Community", lane_w=LW,
  lanes=["Commuter / Driver", "Mobile Application (Supabase)", "SmartFlow NLEX Dashboard System"],
  nodes={
    "i": I(0, 0), "d0": D(0, 1, "which tab?"),
    "c1": A(0, 2.2, "Open the Corridor tab", dx=-1.4, w=2.2), "dm": D(0, 3.2, "live or forecast?", dx=-1.4),
    "c2": A(0, 4.3, "Choose a forecast hour", dx=-1.4, w=2.2), "mm": M(0, 5.3, -1.4),
    "x1": A(2, 5.3, "Supply the live or forecast traffic by exit", w=2.8),
    "a1": A(1, 6.4, "Render the map of each exit's status", w=2.6), "c3": A(0, 6.4, "View the map", dx=-1.4, w=2.0),
    "k1": A(0, 2.2, "Open the Community tab", dx=1.5, w=2.2), "dk": D(0, 3.2, "view or post?", dx=1.5),
    "k2": A(1, 3.2, "Show community updates and recent incidents", dx=0, w=2.8),
    "k3": A(0, 4.3, "Write an update or an incident report, with optional photos", dx=1.5, w=2.3, h=1.0, wrap=21),
    "k4": A(1, 4.3, "Store the post (Supabase)", w=2.4),
    "mf": M(0, 7.6), "f": F(0, 8.6)},
  edges=[e("i", "d0"),
    e("d0", "c1", "Corridor", sp="l", dp="t", gpos=(X(0) - 0.6, Y(1) - 0.2), gha="right"),
    e("d0", "k1", "Community", sp="r", dp="t", gpos=(X(0) + 0.6, Y(1) - 0.2)),
    e("c1", "dm"), e("dm", "c2", "forecast", gpos=(X(0) - 1.35, Y(3.2) + 0.55)),
    e("dm", "mm", "live", sp="l", dp="l", gpos=(X(0) - 2.05, Y(3.2) - 0.2), gha="right", via=[(X(0) - 2.75, Y(3.2)), (X(0) - 2.75, Y(5.3))]),
    e("c2", "mm"), e("mm", "x1", sp="r", dp="l"), e("x1", "a1", sp="b", dp="r", via=[(X(2), Y(6.4))]), e("a1", "c3", sp="l", dp="r"),
    e("k1", "dk"), e("dk", "k2", "view", sp="r", dp="l", gpos=(X(0) + 2.1, Y(3.2) - 0.2)),
    e("dk", "k3", "post", gpos=(X(0) + 1.55, Y(3.2) + 0.55)), e("k3", "k4", sp="r", dp="l"),
    e("c3", "mf", sp="b", dp="l", via=[(X(0) - 1.4, Y(7.6))]),
    e("k2", "mf", sp="b", dp="r", via=[(X(1), Y(3.75)), (X(1) + 2.3, Y(3.75)), (X(1) + 2.3, Y(7.6))]),
    e("k4", "mf", sp="b", dp="r", via=[(X(1), Y(7.6))]), e("mf", "f")])

# ── 3.2.1.1.2.10 Mobile AI assistant and alerts ───────────────────────────────────────────────────────────────
LW = 5.6; X, Y = mk(LW)
DIAGRAMS["3.2.1.1.2.10"] = dict(title="Mobile App AI Assistant and Alerts", lane_w=LW,
  lanes=["Commuter / Driver", "Mobile Application", "AI Assistant (Qwen via OpenRouter)", "SmartFlow NLEX Dashboard System"],
  nodes={
    "i": I(0, 0), "d0": D(0, 1, "which feature?"),
    "q1": A(0, 2.2, "Ask about NLEX traffic in English, Tagalog or a mix", dx=-1.2, w=2.2, h=0.85),
    "g0": D(2, 2.2, "about the NLEX corridor?", lx=0.55),
    "g1": A(2, 3.4, "Decline politely", dx=-1.4, w=1.9), "g2": A(2, 3.4, "Call the tools: corridor status, overview, exits", dx=1.2, w=2.2, h=0.85),
    "x1": A(3, 3.4, "Return the live corridor data", w=2.6), "g3": A(2, 4.6, "Phrase the answer in plain language", dx=1.2, w=2.2),
    "gm": M(2, 5.7), "p1": A(1, 5.7, "Show the answer", w=2.0), "q2": A(0, 5.7, "Read the answer", dx=-1.2, w=2.0),
    "n1": A(0, 2.2, "Turn smart alerts on or off", dx=1.4, w=2.0), "dn": D(1, 2.2, "alerts on?"),
    "p2": A(1, 3.4, "While the app is open, show new incident reports and operator advisories", w=2.6, h=1.0, wrap=24),
    "nm": M(1, 4.6), "n2": A(0, 4.6, "View alerts, advisories and maintenance notices in the Alerts tab", dx=1.4, w=2.2, h=1.0, wrap=21),
    "mf": M(0, 6.9), "f": F(0, 7.9)},
  edges=[e("i", "d0"),
    e("d0", "q1", "AI Assistant", sp="l", dp="t", gpos=(X(0) - 0.6, Y(1) - 0.2), gha="right"),
    e("d0", "n1", "Alerts", sp="r", dp="t", gpos=(X(0) + 0.6, Y(1) - 0.2)),
    e("q1", "g0", sp="b", dp="l", via=[(X(0) - 1.2, Y(2.75)), (X(2) - 1.4, Y(2.75)), (X(2) - 1.4, Y(2.2))]),
    e("g0", "g1", "no", sp="l", dp="t", gpos=(X(2) - 0.6, Y(2.2) - 0.2), gha="right", via=[(X(2) - 1.4, Y(2.2))]),
    e("g0", "g2", "yes", sp="r", dp="t", gpos=(X(2) + 0.6, Y(2.2) - 0.2)),
    e("g2", "x1", sp="r", dp="l"), e("x1", "g3", sp="b", dp="r", via=[(X(3), Y(4.6))]),
    e("g1", "gm", sp="b", dp="l", via=[(X(2) - 1.4, Y(5.7))]), e("g3", "gm", sp="b", dp="r", via=[(X(2) + 1.2, Y(5.7))]),
    e("gm", "p1", sp="l", dp="r"), e("p1", "q2", sp="l", dp="r"),
    e("n1", "dn", sp="r", dp="l"), e("dn", "p2", "yes"), e("p2", "nm"),
    e("dn", "nm", "no", sp="r", dp="r", gpos=(X(1) + 0.6, Y(2.2) - 0.2), via=[(X(1) + 1.6, Y(2.2)), (X(1) + 1.6, Y(4.6))]),
    e("nm", "n2", sp="l", dp="r"),
    e("q2", "mf", sp="b", dp="l", via=[(X(0) - 1.2, Y(6.9))]), e("n2", "mf", sp="b", dp="r", via=[(X(0) + 1.4, Y(6.9))]), e("mf", "f")])

# ── 3.2.1.1.2.11 Mobile high level ────────────────────────────────────────────────────────────────────────────
LW = 6.6; X, Y = mk(LW)
DIAGRAMS["3.2.1.1.2.11"] = dict(title="SmartFlow NLEX Mobile App (High Level)", lane_w=LW,
  lanes=["Commuter / Driver", "Mobile Application", "Back End (SmartFlow NLEX Dashboard System; Supabase)"],
  nodes={
    "i": I(0, 0), "m0": M(0, 1), "a1": A(0, 2, "Enter email and password", w=2.4), "x1": A(2, 2, "Check the credentials (Supabase)", w=2.8),
    "d1": D(2, 3, "valid?"), "m1": M(0, 4), "a2": A(0, 5, "Enter the authenticator code (TOTP)", w=2.6),
    "x2": A(2, 5, "Verify the code (Supabase)", w=2.6), "d2": D(2, 6, "valid?"), "d3": D(1, 6, "attempts left?"),
    "p0": A(1, 7.1, "Show an error and end the sign-in", dx=1.3, w=2.3), "ff": dict(t="flowfinal", lane=1, row=8.1, dx=1.3),
    "p1": A(1, 7.1, "Render the dashboard", dx=-1.4, w=2.2), "d4": D(0, 8.3, "which feature?"),
    "u1": A(0, 9.6, "View the map", dx=-2.3, w=1.4), "u2": A(0, 9.6, "Ask the AI Assistant", dx=-0.75, w=1.4, wrap=12),
    "u3": A(0, 9.6, "View alerts", dx=0.8, w=1.4), "u4": A(0, 9.6, "View or post in the community", dx=2.35, w=1.5, h=0.85, wrap=13),
    "x3": A(2, 10.9, "Supply live status, forecasts and alerts; store community posts (Supabase)", w=3.0, h=0.9, wrap=30),
    "p2": A(1, 10.9, "Render the result", w=2.2), "m2": M(0, 12.0), "f": F(0, 13.0)},
  edges=[e("i", "m0"), e("m0", "a1"), e("a1", "x1", sp="r", dp="l"), e("x1", "d1"),
    e("d1", "m0", "no", sp="l", dp="r", gpos=(X(2) - 0.6, Y(3) - 0.2), gha="right", via=[(X(0) + 2.4, Y(3)), (X(0) + 2.4, Y(1))]),
    e("d1", "m1", "yes", sp="b", dp="r", gpos=(X(2) + 0.08, Y(3) + 0.55), via=[(X(2), Y(4))]),
    e("m1", "a2"), e("a2", "x2", sp="r", dp="l"), e("x2", "d2"),
    e("d2", "d3", "no", sp="l", dp="r", gpos=(X(2) - 0.6, Y(6) - 0.2), gha="right"),
    e("d3", "m1", "yes: retry", sp="t", dp="l", gpos=(X(1) + 0.08, Y(6) - 0.6), via=[(X(1), Y(4.5)), (X(0) - 2.8, Y(4.5)), (X(0) - 2.8, Y(4))]),
    e("d3", "p0", "no", sp="r", dp="t", gpos=(X(1) + 0.6, Y(6) - 0.2), via=[(X(1) + 1.3, Y(6))]), e("p0", "ff"),
    e("d2", "p1", "yes", sp="b", dp="t", gpos=(X(2) + 0.08, Y(6) + 0.55), via=[(X(2), Y(6.6)), (X(1) - 1.4, Y(6.6))]),
    e("p1", "d4", sp="b", dp="r", via=[(X(1) - 1.4, Y(8.3))]),
    e("d4", "u1", "map", sp="l", dp="t", gpos=(X(0) - 0.6, Y(8.3) - 0.2), gha="right"),
    e("d4", "u2", "assistant", sp="b", dp="t", gpos=(X(0) - 0.7, Y(8.3) + 0.55), gha="right", via=[(X(0), Y(8.95)), (X(0) - 0.75, Y(8.95))]),
    e("d4", "u3", "alerts", sp="b", dp="t", gpos=(X(0) + 0.15, Y(8.3) + 0.55), via=[(X(0), Y(8.95)), (X(0) + 0.8, Y(8.95))]),
    e("d4", "u4", "community", sp="r", dp="t", gpos=(X(0) + 0.6, Y(8.3) - 0.2)),
    e("u1", "x3", sp="b", dp="l", via=[(X(0) - 2.3, Y(10.4)), (X(2) - 1.9, Y(10.4)), (X(2) - 1.9, Y(10.9))]),
    e("u2", "x3", sp="b", dp="l", via=[(X(0) - 0.75, Y(10.4))]), e("u3", "x3", sp="b", dp="l", via=[(X(0) + 0.8, Y(10.4))]),
    e("u4", "x3", sp="b", dp="l", via=[(X(0) + 2.35, Y(10.4))]),
    e("x3", "p2", sp="l", dp="r"), e("p2", "m2", sp="b", dp="r", via=[(X(1), Y(12.0))]), e("m2", "f")])

if __name__ == "__main__":
    only = sys.argv[1:] or list(DIAGRAMS)
    for k in only:
        draw(DIAGRAMS[k], f"{OUT}/{k}.png")
        print("drew", k)
