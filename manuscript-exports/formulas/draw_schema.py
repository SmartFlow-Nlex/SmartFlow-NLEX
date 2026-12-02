# Draws Figure 3.10.1 (Dimensional Model of the SmartFlow NLEX Warehouse) from the tables that exist in the
# warehouse (columns and types read from the database on 3 Dec 2026). Run: python draw_schema.py
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle

ROW = 0.30          # row height
W = 4.7             # box width
TYPE_X = 2.95       # where the "Data Type" column starts inside a box
FACT_HDR = "#dbe5f1"
DIM_HDR = "#ececec"

BOXES = {}


def box(ax, key, x, y_top, name, layer, rows, kind):
    """rows: (column, type, tag) with tag in {"PK", "FK", ""}. y_top is the top edge."""
    h = ROW * (len(rows) + 1)
    hdr = FACT_HDR if kind == "fact" else DIM_HDR
    ax.add_patch(Rectangle((x, y_top - h), W, h, fill=False, lw=1.1, ec="black", zorder=3))
    ax.add_patch(Rectangle((x, y_top - ROW), W, ROW, fc=hdr, ec="black", lw=1.1, zorder=3))
    ax.plot([x + TYPE_X, x + TYPE_X], [y_top, y_top - h], color="black", lw=0.8, zorder=3)
    ax.text(x + 0.08, y_top - ROW / 2, name, va="center", ha="left", fontsize=8.6, weight="bold", zorder=4)
    ax.text(x + TYPE_X + 0.08, y_top - ROW / 2, "Data Type", va="center", ha="left", fontsize=8.2, weight="bold", zorder=4)
    for i, (col, typ, tag) in enumerate(rows):
        yy = y_top - ROW * (i + 1.5)
        ax.plot([x, x + W], [y_top - ROW * (i + 1), y_top - ROW * (i + 1)], color="#bbbbbb", lw=0.4, zorder=2)
        label = f"{col} ({tag})" if tag else col
        ax.text(x + 0.08, yy, label, va="center", ha="left", fontsize=7.7,
                weight="bold" if tag else "normal", zorder=4)
        ax.text(x + TYPE_X + 0.08, yy, typ, va="center", ha="left", fontsize=7.7, zorder=4)
    ax.text(x + W, y_top + 0.06, layer, va="bottom", ha="right", fontsize=6.8, style="italic", color="#555555")
    BOXES[key] = dict(x=x, y=y_top - h, w=W, h=h)


def side(key, s, frac):
    b = BOXES[key]
    if s == "L":
        return (b["x"], b["y"] + b["h"] * frac)
    if s == "R":
        return (b["x"] + b["w"], b["y"] + b["h"] * frac)
    if s == "T":
        return (b["x"] + b["w"] * frac, b["y"] + b["h"])
    return (b["x"] + b["w"] * frac, b["y"])


def link(ax, a, b, chan_x, label, dashed=False, label_at="start"):
    """Orthogonal route a -> (chan_x, a.y) -> (chan_x, b.y) -> b, with a small bar at the dimension end."""
    (x1, y1), (x2, y2) = a, b
    ls = (0, (4, 3)) if dashed else "-"
    ax.plot([x1, chan_x, chan_x, x2], [y1, y1, y2, y2], color="#333333", lw=0.9, ls=ls, zorder=1)
    # "one" end marker at the dimension side
    d = 0.12 if x2 > chan_x else -0.12
    ax.plot([x2 - d, x2 - d], [y2 - 0.1, y2 + 0.1], color="#333333", lw=0.9, zorder=1)
    if label:
        lx = x1 + (0.08 if chan_x > x1 else -0.08)
        ax.text(lx, y1 + 0.05, label, fontsize=6.4, color="#1f3b63", ha="left" if chan_x > x1 else "right",
                va="bottom", zorder=5, bbox=dict(fc="white", ec="none", pad=0.4))


fig, ax = plt.subplots(figsize=(30, 17))
ax.set_xlim(0, 30)
ax.set_ylim(0, 17)
ax.axis("off")

XL_DIM, XL_FACT, XC, XR_FACT, XR_DIM = 0.2, 5.6, 12.4, 19.2, 25.0

# ── left facts (toll-based, gold) ──
box(ax, "traffic", XL_FACT, 16.4, "fact_traffic_hourly", "gold", [
    ("date", "date", ""), ("hour", "smallint", ""), ("exit_canonical", "text", ""), ("direction", "text", ""),
    ("role (entry/exit)", "text", ""), ("class_1, class_2, class_3", "numeric", ""), ("total", "numeric", "")], "fact")
box(ax, "vkm", XL_FACT, 13.6, "fact_vkm_hourly", "gold", [
    ("date", "date", ""), ("hour", "smallint", ""), ("exit_canonical", "text", ""), ("direction", "text", ""),
    ("vkm_1, vkm_2, vkm_3", "numeric", "")], "fact")
box(ax, "emis", XL_FACT, 11.3, "fact_emissions_hourly", "gold", [
    ("date", "date", ""), ("hour", "smallint", ""), ("exit_canonical", "text", ""), ("direction", "text", ""),
    ("class_1, class_2, class_3", "numeric", ""), ("vkm_1, vkm_2, vkm_3", "numeric", ""),
    ("co2_tonnes", "double", ""), ("co_kg, no2_kg, pm25_kg", "double", "")], "fact")
box(ax, "weather", XL_FACT, 7.9, "hourly_weather", "public", [
    ("id", "uuid", "PK"), ("location_name", "varchar", ""), ("timestamp_utc", "timestamptz", ""),
    ("temperature, rainfall", "numeric", ""), ("wind_speed, humidity", "numeric", ""),
    ("is_imputed", "boolean", ""), ("validation_status", "varchar", "")], "fact")

# ── right facts (Waze and incident events, silver) ──
box(ax, "jams", XR_FACT, 16.4, "fact_waze_jams", "silver", [
    ("jam_id", "varchar", "PK"), ("location_id", "integer", "FK"), ("nlex_exit_id", "integer", "FK"),
    ("date_day", "date", ""), ("hour_of_day", "integer", ""), ("level", "integer", ""),
    ("speed_kmh, delay_seconds", "numeric", ""), ("length_meters", "integer", ""), ("geom", "geometry", "")], "fact")
box(ax, "inclog", XR_FACT, 12.9, "fact_incident_log", "silver", [
    ("incident_log_id", "varchar", "PK"), ("location_id", "integer", "FK"), ("incident_type_id", "integer", "FK"),
    ("nlex_exit_id", "integer", "FK"), ("date_day", "date", ""), ("hour_of_day", "integer", ""),
    ("alert_type, subtype", "varchar", ""), ("mttc_minutes", "numeric", ""), ("geom", "geometry", "")], "fact")
box(ax, "acc", XR_FACT, 9.4, "nlex_accident_events_clean", "silver", [
    ("event_number", "integer", ""), ("event_start_date", "timestamp", ""), ("direction", "text", ""),
    ("km_value", "numeric", ""), ("type_of_event, main_cause", "text", ""),
    ("number_of_injured, _fatality", "integer", ""), ("blockage_cleared, site_cleared", "timestamp", ""),
    ("clearance_min", "numeric", "")], "fact")
box(ax, "brk", XR_FACT, 6.0, "nlex_breakdown_events_clean", "silver", [
    ("event_number", "integer", ""), ("event_encoded_date", "timestamp", ""), ("direction", "text", ""),
    ("km_value", "numeric", ""), ("vehicle_class, main_cause", "text", ""),
    ("deployment_count", "integer", ""), ("deployments", "jsonb", "")], "fact")

# ── centre dimensions ──
box(ax, "holiday", XC, 16.4, "dim_holiday", "public", [
    ("date_day", "date", ""), ("holiday_name", "text", ""), ("holiday_type", "text", ""), ("is_holiday", "boolean", "")], "dim")
box(ax, "time", XC, 13.9, "dim_time", "public", [
    ("time_id", "bigint", "PK"), ("timestamp_pht", "timestamp", ""), ("hour_of_day", "integer", ""),
    ("day_of_week, day_name", "integer, varchar", ""), ("month, quarter, year", "integer", ""),
    ("is_weekend", "boolean", ""), ("is_holiday, holiday_name", "boolean, varchar", "")], "dim")
box(ax, "exit", XC, 6.1, "nlex_exits_clean (exits)", "silver", [
    ("exit_id", "integer", ""), ("exit_name", "text", ""), ("latitude, longitude", "double", ""),
    ("nb_entry, nb_exit", "boolean", ""), ("sb_entry, sb_exit", "boolean", "")], "dim")

# ── outer dimensions ──
box(ax, "factors", XL_DIM, 11.3, "nlex_emission_factors", "silver", [
    ("vehicle_class", "integer", ""), ("class_label", "text", ""), ("co2_g_per_km", "double", ""),
    ("co2_low / co2_high_g_per_km", "double", ""), ("no2_g_per_km, pm25_g_per_km", "double", ""),
    ("source", "text", "")], "dim")
box(ax, "loc", XR_DIM, 14.0, "dim_location (19 segments)", "silver", [
    ("location_id", "integer", "PK"), ("segment_name", "varchar", ""), ("start_node, end_node", "varchar", ""),
    ("segment_order", "integer", ""), ("length_meters", "numeric", ""), ("geom", "geometry", "")], "dim")
box(ax, "itype", XR_DIM, 8.2, "dim_incident_type", "silver", [
    ("incident_type_id", "integer", "PK"), ("category", "varchar", ""), ("severity_level", "varchar", ""),
    ("report_source", "varchar", "")], "dim")

# ── links to dim_time (left facts on its left side, right facts on its right side) ──
link(ax, side("traffic", "R", 0.80), side("time", "L", 0.85), 11.9, "date, hour")
link(ax, side("vkm", "R", 0.80), side("time", "L", 0.65), 11.7, "date, hour")
link(ax, side("emis", "R", 0.86), side("time", "L", 0.45), 11.5, "date, hour")
link(ax, side("weather", "R", 0.75), side("time", "L", 0.25), 11.3, "timestamp_utc")
link(ax, side("jams", "L", 0.60), side("time", "R", 0.85), 18.9, "date_day, hour_of_day")
link(ax, side("inclog", "L", 0.55), side("time", "R", 0.65), 18.7, "date_day, hour_of_day")
link(ax, side("acc", "L", 0.85), side("time", "R", 0.45), 18.5, "event_start_date")
link(ax, side("brk", "L", 0.80), side("time", "R", 0.25), 18.3, "event_encoded_date")
# holiday -> time
ax.plot([XC + W / 2, XC + W / 2], [BOXES["holiday"]["y"], BOXES["time"]["y"] + BOXES["time"]["h"]],
        color="#333333", lw=0.9, ls=(0, (4, 3)), zorder=1)
ax.plot([XC + W / 2 - 0.1, XC + W / 2 + 0.1], [BOXES["time"]["y"] + BOXES["time"]["h"] + 0.12] * 2, color="#333333", lw=0.9)
ax.text(XC + W / 2 + 0.08, BOXES["holiday"]["y"] - 0.25, "date_day", fontsize=6.4, color="#1f3b63", va="center")

# ── links to the exit dimension ──
link(ax, side("traffic", "R", 0.40), side("exit", "L", 0.85), 11.05, "exit_canonical = exit_name", dashed=True)
link(ax, side("vkm", "R", 0.40), side("exit", "L", 0.70), 10.85, "exit_canonical = exit_name", dashed=True)
link(ax, side("emis", "R", 0.55), side("exit", "L", 0.55), 10.65, "exit_canonical = exit_name", dashed=True)
link(ax, side("weather", "R", 0.40), side("exit", "L", 0.35), 10.45, "location_name", dashed=True)
link(ax, side("jams", "L", 0.20), side("exit", "R", 0.80), 17.9, "nlex_exit_id = exit_id")
link(ax, side("inclog", "L", 0.20), side("exit", "R", 0.55), 17.6, "nlex_exit_id = exit_id")

# ── other links ──
link(ax, side("emis", "L", 0.45), side("factors", "R", 0.75), 5.25, "class (1-3)", dashed=True)
link(ax, side("jams", "R", 0.82), side("loc", "L", 0.85), 24.7, "location_id")
link(ax, side("inclog", "R", 0.82), side("loc", "L", 0.65), 24.55, "location_id")
link(ax, side("inclog", "R", 0.62), side("itype", "L", 0.80), 24.4, "incident_type_id")
link(ax, side("acc", "R", 0.55), side("loc", "L", 0.40), 24.25, "km_value (by km)", dashed=True)
link(ax, side("brk", "R", 0.55), side("loc", "L", 0.22), 24.1, "km_value (by km)", dashed=True)

# ── legend ──
lx, ly = 0.4, 3.0
ax.add_patch(Rectangle((lx, ly - 1.75), 5.2, 2.05, fill=False, ec="black", lw=0.8))
ax.text(lx + 0.12, ly + 0.08, "Legend", fontsize=8.5, weight="bold", va="center")
ax.add_patch(Rectangle((lx + 0.15, ly - 0.42), 0.5, 0.22, fc=FACT_HDR, ec="black", lw=0.7))
ax.text(lx + 0.8, ly - 0.31, "Fact table", fontsize=7.6, va="center")
ax.add_patch(Rectangle((lx + 2.6, ly - 0.42), 0.5, 0.22, fc=DIM_HDR, ec="black", lw=0.7))
ax.text(lx + 3.25, ly - 0.31, "Dimension table", fontsize=7.6, va="center")
ax.plot([lx + 0.15, lx + 0.65], [ly - 0.78, ly - 0.78], color="#333333", lw=0.9)
ax.text(lx + 0.8, ly - 0.78, "Link by key column", fontsize=7.6, va="center")
ax.plot([lx + 0.15, lx + 0.65], [ly - 1.12, ly - 1.12], color="#333333", lw=0.9, ls=(0, (4, 3)))
ax.text(lx + 0.8, ly - 1.12, "Link by name, class or kilometre position", fontsize=7.6, va="center")
ax.text(lx + 0.15, ly - 1.48, "Links are logical; the warehouse does not enforce them with foreign keys.",
        fontsize=6.9, va="center", style="italic")

fig.savefig("Figure_3-10-1_Dimensional_Model_v2.png", dpi=220, bbox_inches="tight", pad_inches=0.15, facecolor="white")
print("saved")
