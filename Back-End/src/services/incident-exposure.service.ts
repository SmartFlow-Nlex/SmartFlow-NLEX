import { db } from "../config/db.js";
import { KM_POST_ANCHORS, KM_POST_END, KM_POST_START, kmMeasured, kmPostSql, kmKeySql } from "../lib/km-post.js";
import { chiSquareIndependence, poissonExactCi, type ChiSquareResult } from "../lib/stats-exact.js";

/* ───────────────────────────────────────────────────────────────────────────
 * Crash exposure studies (panel revisions, December 2026).
 *
 * Two questions the panel asked of the accident record, answered with rates rather than counts:
 *
 *   C2  Why are crashes concentrated in the south and the north?  -> crashes per 100 million vehicle-km, by
 *       5-km stretch of the official km posts and by carriageway, with the crash-type, severity, location and
 *       time-of-day mix of each stretch and its ramps per km.
 *   C3  Does crowded or free-flowing ("maluwag") traffic go with more crashes?  -> crashes per 1,000 exit-hours,
 *       by the traffic state at the crash's nearest exit in the hour BEFORE it, with the type and severity mix.
 *
 * Both SQL texts are built here and nowhere else. The study folder
 * smartflow_scripts/4_studies_audits/panel_revisions_2026-12/ holds copies dumped from these builders
 * (dump_sql.mts), so the numbers in its RESULTS.md and the numbers on the dashboard come from the same query.
 * Neither takes a parameter: each fixes its own window from the data (the span both records cover).
 * ------------------------------------------------------------------------ */

/** The accident record's `type_of_event` values that get their own group; everything else is "Other". */
export const CRASH_TYPE_GROUPS = [
  { key: "rearEnd", label: "Rear end", match: ["Rear End"] },
  { key: "sideSwipe", label: "Side swipe", match: ["Side Swipe"] },
  { key: "multiple", label: "Multiple collision", match: ["Multiple Collision"] },
  { key: "selfAccident", label: "Self accident", match: ["Self Accident"] },
  { key: "plazaEquipment", label: "Hit toll plaza equipment", match: ["Hit Toll Plaza Equipment"] },
] as const;
export type CrashTypeKey = (typeof CRASH_TYPE_GROUPS)[number]["key"] | "other";
const CRASH_TYPE_KEYS: CrashTypeKey[] = [...CRASH_TYPE_GROUPS.map((g) => g.key), "other"];

/* Severity as the severity model derives it (train_incident_severity_models.py): any fatality -> Fatal,
   injuries only -> Injury, neither -> Property damage only. */
const SEVERITY_SQL = `CASE WHEN COALESCE(e.number_of_fatality, 0) > 0 THEN 'fatal'
                           WHEN COALESCE(e.number_of_injured, 0) > 0 THEN 'injury' ELSE 'pdo' END`;

const TYPE_SQL = `CASE ${CRASH_TYPE_GROUPS.map((g) => `WHEN e.type_of_event IN (${g.match.map((m) => `'${m}'`).join(", ")}) THEN '${g.key}'`).join(" ")} ELSE 'other' END`;

/* The congestion model's speed cuts (train_congestion_horizon.py SEVERE_KMH = 10, HEAVY_KMH = 20; Table 3.11.6.1),
   stated once for the SQL below and for the card. Night as the emissions advisory words it (21:00 to 06:00); the
   peak hours are the two commuter blocks, 06:00-09:59 and 16:00-19:59. */
const CONGESTED_BELOW_KMH = 10;
const SLOW_BELOW_KMH = 20;
const NIGHT_FROM_HOUR = 21;
const NIGHT_TO_HOUR = 6;
const isNightSql = (hourExpr: string) => `(${hourExpr} >= ${NIGHT_FROM_HOUR} OR ${hourExpr} < ${NIGHT_TO_HOUR})`;

/** Official exits as SQL VALUES (key, measured km): the km table every other backend query uses (lib/km-post.ts). */
function anchorsValues(): string {
  return `(VALUES ${KM_POST_ANCHORS.map(([k, m]) => `('${k}', ${m}::float8)`).join(", ")}) AS a(key, km)`;
}

/* The 5-km stretches of the Hotspots by Km Segment card (incident.service.ts): official posts Km 12-14, 15-19 ...
   85-87, so a stretch here is the same stretch there. Lengths are MEASURED km (kmMeasured), as everywhere a length
   or a rate per km is computed. Sections follow the lane count (lib/nlex-lanes.ts): 4 lanes a direction to about
   Km 32, 3 to San Fernando (Km 65), 2 beyond; the stretch edges at Km 30 and Km 65 are the nearest bin edges. */
export const SECTION_OF_BIN = (bin: number): "South" | "Middle" | "North" => (bin < 30 ? "South" : bin < 65 ? "Middle" : "North");
export const SECTION_LABEL: Record<"South" | "Middle" | "North", string> = {
  South: "South (Km 12–29)",
  Middle: "Middle (Km 30–64)",
  North: "North (Km 65–87)",
};

function binList(): { bin: number; lo: number; hi: number; section: string }[] {
  const out: { bin: number; lo: number; hi: number; section: string }[] = [];
  for (let bin = KM_POST_START; bin < KM_POST_END; bin = Math.floor(bin / 5) * 5 + 5) {
    const next = Math.min(Math.floor(bin / 5) * 5 + 5, KM_POST_END);
    out.push({ bin, lo: kmMeasured(bin), hi: kmMeasured(next), section: SECTION_OF_BIN(bin) });
  }
  return out;
}

function binsValues(): string {
  return `(VALUES ${binList()
    .map((b) => `(${b.bin}, ${b.lo.toFixed(4)}::float8, ${b.hi.toFixed(4)}::float8, '${b.section}')`)
    .join(", ")}) AS b(bin, lo_km, hi_km, section)`;
}

/** Post bin of a measured-km expression, exactly as the hotspot card bins it. */
const binOf = (measured: string) => `GREATEST(FLOOR(${kmPostSql(measured)} / 5) * 5, ${KM_POST_START})::int`;

/* The SCTEX/TPLEX/SFEX plazas whose trips reach NLEX at the SCTEX junction (sandbox-demand.service.ts VIA_SCTEX).
   A trip from them can only travel south on NLEX, so it joins the southbound carriageway there in full. */
const FEEDER_RE = String.raw`\((SCTEX|TPLEX)\)|^SFEX\y|^SCTEX$`;

/* ───────────────────────────────────────────────────────────────────────────
 * C2. Mainline vehicle-km by stretch and carriageway, from the toll record.
 *
 * The conservation count of sandbox-demand.service.ts, carried to every point of the corridor:
 *
 *     NB flow past x = SUM(joins at km <= x) - SUM(leaves at km <= x)
 *     SB flow past x = SUM(joins at km >= x) - SUM(leaves at km >= x)
 *
 * with joins and leaves defined as getPlazaFlows defines them:
 *   - joins: paid entries (open system) where a plaza takes payment on entry that day and direction; otherwise
 *     ticketed starts (gold.fact_traffic_hourly_origin; closed system). "No Ticket" trips have no known start and
 *     are left out. SCTEX/TPLEX/SFEX starts join southbound at the SCTEX junction.
 *   - leaves: paid exits (closed system). Open-system exits are free and never recorded; they are estimated by the
 *     round trip (as many leave at a plaza heading one way as join there heading the other), as estimateOpenExits
 *     does, and so are northbound trips that carry on into SCTEX/TPLEX (as many as join southbound from them).
 *   - the Bocaue Barrier's exit fares are traffic passing straight through, not cars leaving, and are not leaves.
 *   - rows recorded with no direction, or as 'NB/SB', count half to each direction.
 * Southbound is pinned to the one place the whole carriageway is counted, the Bocaue Barrier, exactly as the
 * sandbox does it (Front-End-Dashboard facilityLayout.ts southboundFromBarrier): every southbound car leaving the
 * closed system pays its fare there. South of the barrier: its count, plus joins since, less leaves since. North
 * of it: the closed system's starts less its paid exits, summed from the north end, with the starts scaled by one
 * factor so the sum arrives at the barrier with its count (the ticket record alone falls well short of it).
 * Northbound has no such count and is the plain running sum from Balintawak.
 * Each figure is the WHOLE window's total, so the flow on a stretch is vehicles over the window, and times its
 * measured length gives vehicle-km. A negative running sum (the record not closing) is held at 0 and reported.
 * ------------------------------------------------------------------------ */
function flowCtes(): string {
  const key = (col: string) => kmKeySql(col);
  return `
  win AS (
    SELECT GREATEST(a.lo, t.lo) AS lo, LEAST(a.hi, t.hi) AS hi
      FROM (SELECT min(event_start_date)::date AS lo, max(event_start_date)::date AS hi FROM silver.nlex_accident_events_clean) a,
           (SELECT min(date) AS lo, max(date) AS hi FROM gold.fact_traffic_hourly WHERE total IS NOT NULL) t
  ),
  dirs AS (SELECT * FROM (VALUES ('NB'), ('SB')) AS v(d)),
  anchors AS (SELECT * FROM ${anchorsValues()}),
  paid0 AS (
    SELECT f.date, ${key("f.exit_canonical")} AS key, f.direction, f.role, f.toll_system, SUM(f.total)::float8 AS trips
      FROM gold.fact_traffic_hourly f, win
     WHERE f.total IS NOT NULL AND f.date BETWEEN win.lo AND win.hi
     GROUP BY 1, 2, 3, 4, 5
  ),
  open_plaza AS (
    SELECT DISTINCT key FROM paid0 WHERE role = 'Entry' AND toll_system = 'OS' AND key <> 'bocauebarrier'
  ),
  paid AS (
    SELECT p.date, p.key, dd.d,
           SUM(CASE WHEN p.role = 'Entry' THEN p.trips * (CASE WHEN p.direction = dd.d THEN 1.0 ELSE 0.5 END) ELSE 0 END) AS paid_in,
           SUM(CASE WHEN p.role = 'Exit' AND p.key <> 'bocauebarrier'
                    THEN p.trips * (CASE WHEN p.direction = dd.d THEN 1.0 ELSE 0.5 END) ELSE 0 END) AS paid_out
      FROM paid0 p
      JOIN dirs dd ON p.direction = dd.d OR p.direction IS NULL OR p.direction = 'NB/SB'
     GROUP BY 1, 2, 3
  ),
  tick0 AS (
    SELECT o.date, o.entry_canonical AS name, o.direction, SUM(o.total)::float8 AS trips
      FROM gold.fact_traffic_hourly_origin o, win
     WHERE o.total IS NOT NULL AND o.date BETWEEN win.lo AND win.hi AND o.entry_canonical !~* '^no ticket$'
     GROUP BY 1, 2, 3
  ),
  tick AS (
    SELECT t.date,
           CASE WHEN t.name ~* '${FEEDER_RE}' THEN 'sctex' ELSE ${key("t.name")} END AS key,
           dd.d,
           SUM(t.trips * (CASE WHEN t.name ~* '${FEEDER_RE}' THEN (CASE WHEN dd.d = 'SB' THEN 1.0 ELSE 0 END)
                               WHEN t.direction = dd.d THEN 1.0
                               WHEN t.direction IS NULL OR t.direction = 'NB/SB' THEN 0.5
                               ELSE 0 END)) AS tick_in
      FROM tick0 t CROSS JOIN dirs dd
     GROUP BY 1, 2, 3
  ),
  plaza_day AS (
    SELECT x.date, x.key, dd.d
      FROM (SELECT date, key FROM paid UNION SELECT date, key FROM tick) x CROSS JOIN dirs dd
  ),
  ons AS (
    SELECT k.date, k.key, k.d,
           COALESCE(p.paid_out, 0) AS paid_out,
           CASE WHEN COALESCE(p.paid_in, 0) > 0 THEN p.paid_in ELSE COALESCE(t.tick_in, 0) END AS on_v,
           (COALESCE(p.paid_in, 0) > 0) AS on_paid
      FROM plaza_day k
      LEFT JOIN paid p ON p.date = k.date AND p.key = k.key AND p.d = k.d
      LEFT JOIN tick t ON t.date = k.date AND t.key = k.key AND t.d = k.d
  ),
  moves AS (
    SELECT a.key, a.d,
           SUM(a.on_v) AS on_v,
           SUM(CASE WHEN a.on_paid THEN a.on_v ELSE 0 END) AS on_paid_v,
           SUM(a.paid_out) AS off_paid_v,
           SUM(CASE WHEN a.paid_out > 0 THEN 0
                    WHEN a.key IN (SELECT key FROM open_plaza) OR (a.key = 'sctex' AND a.d = 'NB') THEN COALESCE(b.on_v, 0)
                    ELSE 0 END) AS off_est_v
      FROM ons a
      LEFT JOIN ons b ON b.date = a.date AND b.key = a.key AND b.d <> a.d
     GROUP BY 1, 2
  ),
  bar AS (
    SELECT (SELECT COALESCE(SUM(trips), 0) FROM paid0 WHERE key = 'bocauebarrier' AND role = 'Exit' AND direction = 'SB') AS b,
           (SELECT km FROM anchors WHERE key = 'bocauebarrier') AS km
  ),
  sb_north AS (
    SELECT COALESCE(SUM(m.on_v), 0) AS starts, COALESCE(SUM(m.off_paid_v + m.off_est_v), 0) AS leaves
      FROM moves m JOIN anchors an ON an.key = m.key, bar
     WHERE m.d = 'SB' AND an.km > bar.km
  ),
  scale AS (
    SELECT CASE WHEN bar.b > 0 AND sb_north.starts > 0 THEN (bar.b + sb_north.leaves) / sb_north.starts ELSE 1.0 END AS s,
           bar.b AS barrier_count
      FROM bar, sb_north
  ),
  pos AS (
    SELECT m.d, an.km,
           SUM(m.on_v - m.off_paid_v - m.off_est_v) AS net_raw,
           SUM((CASE WHEN m.d = 'SB' AND an.km > bar.km THEN scale.s ELSE 1.0 END) * m.on_v - m.off_paid_v - m.off_est_v) AS net
      FROM moves m JOIN anchors an ON an.key = m.key, bar, scale
     GROUP BY 1, 2
  ),
  pieces AS (
    SELECT km AS lo, lead(km) OVER (ORDER BY km) AS hi FROM (SELECT DISTINCT km FROM anchors) x
  ),
  flow AS (
    SELECT dd.d, pc.lo, pc.hi,
           CASE WHEN dd.d = 'NB' THEN (SELECT COALESCE(SUM(net), 0) FROM pos WHERE pos.d = 'NB' AND pos.km <= pc.lo)
                WHEN bar.b <= 0 THEN (SELECT COALESCE(SUM(net_raw), 0) FROM pos WHERE pos.d = 'SB' AND pos.km >= pc.hi)
                WHEN pc.lo >= bar.km THEN (SELECT COALESCE(SUM(net), 0) FROM pos WHERE pos.d = 'SB' AND pos.km >= pc.hi)
                ELSE bar.b + (SELECT COALESCE(SUM(net), 0) FROM pos WHERE pos.d = 'SB' AND pos.km >= pc.hi AND pos.km <= bar.km) END AS veh,
           CASE WHEN dd.d = 'NB' THEN (SELECT COALESCE(SUM(net_raw), 0) FROM pos WHERE pos.d = 'NB' AND pos.km <= pc.lo)
                ELSE (SELECT COALESCE(SUM(net_raw), 0) FROM pos WHERE pos.d = 'SB' AND pos.km >= pc.hi) END AS veh_unanchored
      FROM pieces pc CROSS JOIN dirs dd, bar
     WHERE pc.hi IS NOT NULL
  )`;
}

/** An aggregate for the final SELECT: a stretch row sums its own values; section and corridor rows sum usable stretches only.
    `cast` wraps the sum, with @ standing for it. */
const tot = (col: string, cast: string) =>
  `CASE WHEN GROUPING(bin) = 0 THEN ${cast.replace("@", `SUM(${col})`)} ELSE ${cast.replace("@", `COALESCE(SUM(${col}) FILTER (WHERE usable), 0)`)} END`;

/** One row per (level, stretch or section, direction): crashes, their mix, exposure and ramps. */
export function exposureRatesSql(): string {
  const measured = "(e.corridor_km + 12)";
  return `-- C2 crash exposure rates. Built by Back-End/src/services/incident-exposure.service.ts exposureRatesSql().
WITH ${flowCtes()},
  bins AS (SELECT * FROM ${binsValues()}),
  seg AS (
    SELECT b.bin, f.d,
           SUM(GREATEST(f.veh, 0) * GREATEST(0, LEAST(f.hi, b.hi_km) - GREATEST(f.lo, b.lo_km))) AS vkm,
           MIN(f.veh) AS min_flow
      FROM bins b JOIN flow f ON f.lo < b.hi_km AND f.hi > b.lo_km
     GROUP BY 1, 2
  ),
  ramps AS (
    SELECT b.bin, dd.d,
           SUM(CASE WHEN an.key = 'bocauebarrier' THEN 0
                    WHEN dd.d = 'NB' THEN COALESCE(r.nb_entry::int, 0) + COALESCE(r.nb_exit::int, 0)
                    ELSE COALESCE(r.sb_entry::int, 0) + COALESCE(r.sb_exit::int, 0) END) AS ramps,
           COUNT(*) FILTER (WHERE an.key <> 'bocauebarrier') AS interchanges,
           COUNT(*) FILTER (WHERE an.key = 'bocauebarrier') AS toll_barriers
      FROM bins b
      JOIN anchors an ON an.km >= b.lo_km AND (an.km < b.hi_km OR (b.bin = ${Math.floor(KM_POST_END / 5) * 5} AND an.km <= b.hi_km))
      CROSS JOIN dirs dd
      LEFT JOIN silver.nlex_exit_reference r ON ${kmKeySql("r.exit_name")} = an.key
     GROUP BY 1, 2
  ),
  acc AS (
    SELECT ${binOf(measured)} AS bin, e.direction AS d,
           ${TYPE_SQL} AS ctype, ${SEVERITY_SQL} AS sev,
           CASE WHEN e.location ILIKE 'carriageway' THEN 'carriageway' WHEN e.location ILIKE 'toll plaza' THEN 'tollPlaza'
                WHEN e.location ILIKE 'interchange' THEN 'interchange' ELSE 'other' END AS loc,
           EXTRACT(hour FROM e.event_start_date)::int AS hr
      FROM silver.nlex_accident_events_clean e, win
     WHERE e.event_start_date::date BETWEEN win.lo AND win.hi
       AND e.direction IN ('NB', 'SB')
       AND e.corridor_km IS NOT NULL
       AND ${kmPostSql(measured)} >= ${KM_POST_START}
  ),
  crash AS (
    SELECT bin, d, COUNT(*) AS crashes,
           ${CRASH_TYPE_KEYS.map((k) => `COUNT(*) FILTER (WHERE ctype = '${k}') AS type_${k.toLowerCase()}`).join(",\n           ")},
           COUNT(*) FILTER (WHERE sev = 'pdo') AS sev_pdo,
           COUNT(*) FILTER (WHERE sev = 'injury') AS sev_injury,
           COUNT(*) FILTER (WHERE sev = 'fatal') AS sev_fatal,
           COUNT(*) FILTER (WHERE loc = 'carriageway') AS loc_carriageway,
           COUNT(*) FILTER (WHERE loc = 'tollPlaza') AS loc_toll_plaza,
           COUNT(*) FILTER (WHERE loc = 'interchange') AS loc_interchange,
           COUNT(*) FILTER (WHERE loc = 'other') AS loc_other,
           COUNT(*) FILTER (WHERE ${isNightSql("hr")}) AS night,
           COUNT(*) FILTER (WHERE hr BETWEEN 6 AND 9 OR hr BETWEEN 16 AND 19) AS peak
      FROM acc GROUP BY 1, 2
  ),
  base AS (
    SELECT b.bin, b.section, dd.d, (b.hi_km - b.lo_km) AS length_km,
           COALESCE(s.vkm, 0) AS vkm, s.min_flow,
           COALESCE(r.ramps, 0) AS ramps, COALESCE(r.interchanges, 0) AS interchanges, COALESCE(r.toll_barriers, 0) AS toll_barriers,
           COALESCE(c.crashes, 0) AS crashes,
           ${CRASH_TYPE_KEYS.map((k) => `COALESCE(c.type_${k.toLowerCase()}, 0) AS type_${k.toLowerCase()}`).join(", ")},
           COALESCE(c.sev_pdo, 0) AS sev_pdo, COALESCE(c.sev_injury, 0) AS sev_injury, COALESCE(c.sev_fatal, 0) AS sev_fatal,
           COALESCE(c.loc_carriageway, 0) AS loc_carriageway, COALESCE(c.loc_toll_plaza, 0) AS loc_toll_plaza,
           COALESCE(c.loc_interchange, 0) AS loc_interchange, COALESCE(c.loc_other, 0) AS loc_other,
           COALESCE(c.night, 0) AS night, COALESCE(c.peak, 0) AS peak
      FROM bins b CROSS JOIN dirs dd
      LEFT JOIN seg s ON s.bin = b.bin AND s.d = dd.d
      LEFT JOIN ramps r ON r.bin = b.bin AND r.d = dd.d
      LEFT JOIN crash c ON c.bin = b.bin AND c.d = dd.d
  ),
  both_dirs AS (
    SELECT bin, section, d, length_km, vkm, min_flow, ramps, interchanges, toll_barriers, crashes,
           ${CRASH_TYPE_KEYS.map((k) => `type_${k.toLowerCase()}`).join(", ")},
           sev_pdo, sev_injury, sev_fatal, loc_carriageway, loc_toll_plaza, loc_interchange, loc_other, night, peak
      FROM base
    UNION ALL
    SELECT bin, section, 'Both', MAX(length_km), SUM(vkm), MIN(min_flow), SUM(ramps), MAX(interchanges), MAX(toll_barriers), SUM(crashes),
           ${CRASH_TYPE_KEYS.map((k) => `SUM(type_${k.toLowerCase()})`).join(", ")},
           SUM(sev_pdo), SUM(sev_injury), SUM(sev_fatal), SUM(loc_carriageway), SUM(loc_toll_plaza), SUM(loc_interchange), SUM(loc_other),
           SUM(night), SUM(peak)
      FROM base GROUP BY bin, section
  ),
  /* A stretch is usable only where the running flow stayed positive in BOTH directions. Past the SCTEX junction
     it does not (northbound trips into SCTEX/TPLEX are unrecorded and the Sta. Ines rows carry no direction), so
     that stretch keeps its crashes on its own row but is left out of the section and corridor totals, crashes and
     vehicle-km alike, so every total is a rate over the same road. */
  rated AS (
    SELECT bd.*, (MIN(min_flow) OVER (PARTITION BY bin) > 0) AS usable FROM both_dirs bd
  )
SELECT CASE WHEN GROUPING(bin) = 0 THEN 'bin' WHEN GROUPING(section) = 0 THEN 'section' ELSE 'corridor' END AS level,
       bin, section, d AS direction,
       (SELECT lo FROM win)::text AS window_from, (SELECT hi FROM win)::text AS window_to,
       bool_and(usable) AS exposure_usable,
       ${tot("length_km", "ROUND(@::numeric, 3)::float8")} AS length_km,
       ${tot("vkm", "ROUND(@::numeric, 0)::float8")} AS vehicle_km,
       ROUND(MIN(min_flow)::numeric, 0)::float8 AS min_flow_vehicles,
       ${tot("ramps", "@::int")} AS ramps, ${tot("interchanges", "@::int")} AS interchanges, ${tot("toll_barriers", "@::int")} AS toll_barriers,
       ${tot("crashes", "@::int")} AS crashes,
       ${CRASH_TYPE_KEYS.map((k) => `${tot(`type_${k.toLowerCase()}`, "@::int")} AS type_${k.toLowerCase()}`).join(", ")},
       ${tot("sev_pdo", "@::int")} AS sev_pdo, ${tot("sev_injury", "@::int")} AS sev_injury, ${tot("sev_fatal", "@::int")} AS sev_fatal,
       ${tot("loc_carriageway", "@::int")} AS loc_carriageway, ${tot("loc_toll_plaza", "@::int")} AS loc_toll_plaza,
       ${tot("loc_interchange", "@::int")} AS loc_interchange, ${tot("loc_other", "@::int")} AS loc_other,
       ${tot("night", "@::int")} AS night, ${tot("peak", "@::int")} AS peak,
       COUNT(*) FILTER (WHERE NOT usable)::int AS stretches_left_out,
       SUM(crashes) FILTER (WHERE NOT usable)::int AS crashes_left_out
  FROM rated
 GROUP BY GROUPING SETS ((bin, section, d), (section, d), (d))
 ORDER BY CASE WHEN GROUPING(bin) = 0 THEN 0 WHEN GROUPING(section) = 0 THEN 1 ELSE 2 END, bin, section, d`;
}

/** What the accident record holds over the same window, and how many records each rule set aside. */
export function exposureCoverageSql(): string {
  const measured = "(e.corridor_km + 12)";
  return `-- C2 coverage of the accident record. Built by Back-End/src/services/incident-exposure.service.ts exposureCoverageSql().
WITH win AS (
    SELECT GREATEST(a.lo, t.lo) AS lo, LEAST(a.hi, t.hi) AS hi
      FROM (SELECT min(event_start_date)::date AS lo, max(event_start_date)::date AS hi FROM silver.nlex_accident_events_clean) a,
           (SELECT min(date) AS lo, max(date) AS hi FROM gold.fact_traffic_hourly WHERE total IS NOT NULL) t
  )
SELECT (SELECT lo FROM win)::text AS window_from, (SELECT hi FROM win)::text AS window_to,
       COUNT(*)::int AS accidents_in_window,
       COUNT(*) FILTER (WHERE e.direction IS NULL OR btrim(e.direction) = '')::int AS no_direction,
       COUNT(*) FILTER (WHERE e.direction IN ('EB', 'WB'))::int AS harbor_link_eb_wb,
       COUNT(*) FILTER (WHERE e.direction IS NOT NULL AND e.direction NOT IN ('NB', 'SB', 'EB', 'WB') AND btrim(e.direction) <> '')::int AS other_direction_label,
       COUNT(*) FILTER (WHERE e.direction IN ('NB', 'SB') AND e.corridor_km IS NULL)::int AS mainline_no_km,
       COUNT(*) FILTER (WHERE e.direction IN ('NB', 'SB') AND e.corridor_km IS NOT NULL AND ${kmPostSql(measured)} < ${KM_POST_START})::int AS mainline_south_of_km12,
       COUNT(*) FILTER (WHERE e.direction IN ('NB', 'SB') AND e.corridor_km IS NOT NULL AND ${kmPostSql(measured)} >= ${KM_POST_START})::int AS mainline_used,
       COUNT(*) FILTER (WHERE e.direction = 'NB' AND e.corridor_km IS NOT NULL AND ${kmPostSql(measured)} >= ${KM_POST_START})::int AS used_nb,
       COUNT(*) FILTER (WHERE e.direction = 'SB' AND e.corridor_km IS NOT NULL AND ${kmPostSql(measured)} >= ${KM_POST_START})::int AS used_sb,
       (SELECT COUNT(*) FROM silver.nlex_accident_events_clean)::int AS accidents_all_time
  FROM silver.nlex_accident_events_clean e, win
 WHERE e.event_start_date::date BETWEEN win.lo AND win.hi`;
}

/** Study-only diagnostics: the flow on every piece of road between exits, and each plaza's joins and leaves. */
export function exposureFlowCheckSql(): string {
  return `-- C2 flow diagnostics. Built by Back-End/src/services/incident-exposure.service.ts exposureFlowCheckSql().
WITH ${flowCtes()}
SELECT 'piece' AS kind, f.d AS direction, f.lo AS km_from, f.hi AS km_to, NULL::text AS plaza,
       ROUND(f.veh::numeric, 0)::float8 AS vehicles,
       ROUND(f.veh_unanchored::numeric, 0)::float8 AS vehicles_unanchored,
       NULL::float8 AS joins, NULL::float8 AS joins_paid,
       NULL::float8 AS leaves_paid, NULL::float8 AS leaves_estimated,
       ROUND((f.veh / NULLIF((SELECT hi - lo + 1 FROM win), 0))::numeric, 0)::float8 AS vehicles_per_day,
       NULL::float8 AS sb_start_scale, NULL::float8 AS barrier_sb_count,
       (SELECT lo FROM win)::text AS window_from, (SELECT hi FROM win)::text AS window_to
  FROM flow f
UNION ALL
SELECT 'plaza', m.d, an.km, NULL, m.key,
       NULL, NULL, ROUND(m.on_v::numeric, 0)::float8, ROUND(m.on_paid_v::numeric, 0)::float8,
       ROUND(m.off_paid_v::numeric, 0)::float8, ROUND(m.off_est_v::numeric, 0)::float8, NULL, NULL, NULL,
       (SELECT lo FROM win)::text, (SELECT hi FROM win)::text
  FROM moves m LEFT JOIN anchors an ON an.key = m.key
UNION ALL
SELECT 'scale', 'SB', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
       ROUND(s::numeric, 4)::float8, ROUND(barrier_count::numeric, 0)::float8,
       (SELECT lo FROM win)::text, (SELECT hi FROM win)::text
  FROM scale
 ORDER BY 1, 2, 3`;
}

/* ───────────────────────────────────────────────────────────────────────────
 * C3. Crashes by the traffic state in the hour before them.
 *
 * Traffic state per exit-hour is the congestion model's own label (train_congestion_horizon.py, history branch):
 * the length-weighted speed of the on-corridor Waze jams assigned to the exit in that hour,
 *     Congested < 10 km/h, Slow 10-20 km/h, Free-flow >= 20 km/h or no jam at all
 * (SEVERE_KMH = 10, HEAVY_KMH = 20; Table 3.11.6.1). Only days on which the export collected anything are used;
 * a day nobody was watching is not free flow. The history carries no carriageway, so the state is the exit's,
 * for both directions together.
 *
 * Each accident on the mainline (NB/SB, Km 12 onward) inside the Waze window is placed at its nearest exit by
 * measured km (as train_incident_spatial_models.py places incidents) and given the state of that exit in the
 * clock hour BEFORE the one it happened in, so a queue the crash itself caused is not counted against it.
 * Exposure is every exit-hour of the collected days, by its state: each such hour is followed by exactly one
 * hour in which a crash could be attributed to it. Rate = crashes per 1,000 exit-hours.
 * ------------------------------------------------------------------------ */
export function trafficStateSql(): string {
  const measured = "(e.corridor_km + 12)";
  return `-- C3 crashes by prior-hour traffic state. Built by Back-End/src/services/incident-exposure.service.ts trafficStateSql().
WITH anchors AS (SELECT * FROM ${anchorsValues()}),
  ex AS (
    SELECT x.id AS exit_id, x.exit_name, an.km
      FROM bronze.nlex_exits x JOIN anchors an ON an.key = ${kmKeySql("x.exit_name")}
  ),
  collected AS (SELECT DISTINCT date_day FROM silver.waze_jam_hourly_exit),
  wwin AS (SELECT min(date_day) AS lo, max(date_day) AS hi, COUNT(*) AS days FROM collected),
  cell AS (
    SELECT h.date_day, h.hour_of_day::int AS hr, h.nlex_exit_id AS exit_id,
           SUM(h.speed_kmh_wavg * h.length_m_avg * h.jam_snapshots) / NULLIF(SUM(h.length_m_avg * h.jam_snapshots), 0) AS spd
      FROM silver.waze_jam_hourly_exit h
     WHERE h.speed_kmh_wavg IS NOT NULL AND h.on_corridor
     GROUP BY 1, 2, 3
  ),
  state AS (
    SELECT (c.date_day + make_interval(hours => g.hr)) AS ts, ex.exit_id, g.hr,
           CASE WHEN cl.spd IS NULL THEN 'noJam' WHEN cl.spd < ${CONGESTED_BELOW_KMH} THEN 'congested' WHEN cl.spd < ${SLOW_BELOW_KMH} THEN 'slow' ELSE 'freeJam' END AS st
      FROM collected c
      CROSS JOIN generate_series(0, 23) AS g(hr)
      CROSS JOIN ex
      LEFT JOIN cell cl ON cl.exit_id = ex.exit_id AND cl.date_day = c.date_day AND cl.hr = g.hr
  ),
  expo AS (
    SELECT st, CASE WHEN ${isNightSql("((hr + 1) % 24)")} THEN 'night' ELSE 'day' END AS period, COUNT(*) AS hours
      FROM state GROUP BY 1, 2
  ),
  acc AS (
    SELECT e.event_start_date AS t, e.direction AS d,
           ${TYPE_SQL} AS ctype, ${SEVERITY_SQL} AS sev,
           (SELECT ex.exit_id FROM ex ORDER BY abs(ex.km - ${measured}), ex.km LIMIT 1) AS exit_id
      FROM silver.nlex_accident_events_clean e, wwin
     WHERE e.direction IN ('NB', 'SB')
       AND e.corridor_km IS NOT NULL
       AND ${kmPostSql(measured)} >= ${KM_POST_START}
       AND e.event_start_date >= wwin.lo::timestamp + interval '1 hour'
       AND e.event_start_date < (wwin.hi + 1)::timestamp + interval '1 hour'
  ),
  hit AS (
    SELECT a.*, s.st,
           CASE WHEN ${isNightSql("EXTRACT(hour FROM a.t)")} THEN 'night' ELSE 'day' END AS period
      FROM acc a
      LEFT JOIN state s ON s.exit_id = a.exit_id AND s.ts = date_trunc('hour', a.t) - interval '1 hour'
  ),
  crash AS (
    SELECT st, period, COUNT(*) AS crashes,
           COUNT(*) FILTER (WHERE d = 'NB') AS nb, COUNT(*) FILTER (WHERE d = 'SB') AS sb,
           ${CRASH_TYPE_KEYS.map((k) => `COUNT(*) FILTER (WHERE ctype = '${k}') AS type_${k.toLowerCase()}`).join(",\n           ")},
           COUNT(*) FILTER (WHERE sev = 'pdo') AS sev_pdo,
           COUNT(*) FILTER (WHERE sev = 'injury') AS sev_injury,
           COUNT(*) FILTER (WHERE sev = 'fatal') AS sev_fatal
      FROM hit WHERE st IS NOT NULL GROUP BY 1, 2
  ),
  grid AS (
    SELECT s.st, p.period FROM (VALUES ('congested'), ('slow'), ('freeJam'), ('noJam')) AS s(st)
    CROSS JOIN (VALUES ('day'), ('night')) AS p(period)
  )
SELECT g.st AS state, g.period,
       (SELECT lo FROM wwin)::text AS window_from, (SELECT hi FROM wwin)::text AS window_to,
       (SELECT days FROM wwin)::int AS collected_days,
       (SELECT COUNT(*) FROM ex)::int AS exits,
       COALESCE(x.hours, 0)::bigint AS exposure_hours,
       COALESCE(c.crashes, 0)::int AS crashes,
       COALESCE(c.nb, 0)::int AS nb, COALESCE(c.sb, 0)::int AS sb,
       ${CRASH_TYPE_KEYS.map((k) => `COALESCE(c.type_${k.toLowerCase()}, 0)::int AS type_${k.toLowerCase()}`).join(", ")},
       COALESCE(c.sev_pdo, 0)::int AS sev_pdo, COALESCE(c.sev_injury, 0)::int AS sev_injury, COALESCE(c.sev_fatal, 0)::int AS sev_fatal,
       (SELECT COUNT(*) FROM acc)::int AS accidents_in_window,
       (SELECT COUNT(*) FROM hit WHERE st IS NULL)::int AS accidents_prior_hour_uncollected
  FROM grid g
  LEFT JOIN expo x ON x.st = g.st AND x.period = g.period
  LEFT JOIN crash c ON c.st = g.st AND c.period = g.period
 ORDER BY CASE g.st WHEN 'congested' THEN 0 WHEN 'slow' THEN 1 WHEN 'freeJam' THEN 2 ELSE 3 END, g.period`;
}

/* ───────────────────────────────────────────────────────────────────────────
 * Response shapes.
 * ------------------------------------------------------------------------ */

export type Direction = "NB" | "SB" | "Both";
type Mix = Record<string, number>;

export type ExposureRow = {
  level: "bin" | "section" | "corridor";
  /** Official km post the stretch starts at (12, 15, 20 ... 85); null on section and corridor rows. */
  bin: number | null;
  /** Official posts the stretch covers, e.g. "Km 15–19". */
  label: string;
  section: "South" | "Middle" | "North" | null;
  direction: Direction;
  lengthKm: number;
  vehicleKm: number;
  /** Lowest running flow on the stretch before clamping; negative means the toll record did not close there. */
  minFlowVehicles: number | null;
  /** False on a stretch where the running flow went negative in either direction: its vehicle-km is not usable
      and it has no rate. Section and corridor rows leave such stretches out (crashes and vehicle-km alike). */
  exposureReliable: boolean;
  /** Section and corridor rows: stretches, and their crashes, left out of this total for that reason. */
  leftOut: { stretches: number; crashes: number } | null;
  crashes: number;
  ratePer100mVkm: number | null;
  ci95: [number, number] | null;
  rampsPerKm: number | null;
  ramps: number;
  interchanges: number;
  tollBarriers: number;
  types: Record<CrashTypeKey, number>;
  severity: { pdo: number; injury: number; fatal: number };
  location: { carriageway: number; tollPlaza: number; interchange: number; other: number };
  night: number;
  peak: number;
};

export type ExposureRatesResult = {
  window: { from: string; to: string; days: number };
  coverage: {
    accidentsInWindow: number;
    noDirection: number;
    harborLinkEbWb: number;
    otherDirectionLabel: number;
    mainlineNoKm: number;
    mainlineSouthOfKm12: number;
    used: number;
    usedNb: number;
    usedSb: number;
  };
  rows: ExposureRow[];
  typeLabels: Record<CrashTypeKey, string>;
  method: string;
  limits: string[];
  source: string;
};

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const numOrNull = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

function binLabel(bin: number): string {
  const end = Math.min(Math.floor(bin / 5) * 5 + 4, KM_POST_END);
  return `Km ${bin}–${end}`;
}

const TYPE_LABELS = Object.fromEntries([
  ...CRASH_TYPE_GROUPS.map((g) => [g.key, g.label]),
  ["other", "Other types"],
]) as Record<CrashTypeKey, string>;

function rateCi(k: number, exposure: number, per: number): { rate: number | null; ci: [number, number] | null } {
  if (!(exposure > 0)) return { rate: null, ci: null };
  const [lo, hi] = poissonExactCi(k);
  const scale = per / exposure;
  return { rate: k * scale, ci: [lo * scale, hi * scale] };
}

function mixOf(r: Record<string, unknown>, prefix: string, keys: readonly string[]): Mix {
  return Object.fromEntries(keys.map((k) => [k, num(r[`${prefix}${k.toLowerCase()}`])]));
}

/** The stretch, section and corridor rates, with their exact 95% intervals. Throws on a database error. */
export async function getExposureRatesFromDb(): Promise<ExposureRatesResult | null> {
  if (!db) return null;
  const [rates, cov] = await Promise.all([db.query(exposureRatesSql()), db.query(exposureCoverageSql())]);
  if (rates.rows.length === 0 || cov.rows.length === 0) return null;
  const c = cov.rows[0] as Record<string, unknown>;
  const from = String(c.window_from);
  const to = String(c.window_to);
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;

  const rows: ExposureRow[] = (rates.rows as Record<string, unknown>[]).map((r) => {
    const level = String(r.level) as ExposureRow["level"];
    const bin = numOrNull(r.bin);
    const section = (r.section == null ? null : String(r.section)) as ExposureRow["section"];
    const crashes = num(r.crashes);
    const vkm = num(r.vehicle_km);
    const lengthKm = num(r.length_km);
    const ramps = num(r.ramps);
    const exposureReliable = r.exposure_usable === true && vkm > 0;
    const { rate, ci } = exposureReliable || level !== "bin" ? rateCi(crashes, vkm, 1e8) : { rate: null, ci: null };
    return {
      level,
      bin,
      label: level === "bin" && bin != null ? binLabel(bin) : level === "section" && section ? SECTION_LABEL[section] : "Whole corridor (Km 12–87)",
      section,
      direction: String(r.direction) as Direction,
      lengthKm,
      vehicleKm: vkm,
      minFlowVehicles: numOrNull(r.min_flow_vehicles),
      exposureReliable: level === "bin" ? exposureReliable : vkm > 0,
      leftOut: level === "bin" ? null : { stretches: num(r.stretches_left_out), crashes: num(r.crashes_left_out) },
      crashes,
      ratePer100mVkm: rate,
      ci95: ci,
      rampsPerKm: lengthKm > 0 ? ramps / lengthKm : null,
      ramps,
      interchanges: num(r.interchanges),
      tollBarriers: num(r.toll_barriers),
      types: mixOf(r, "type_", CRASH_TYPE_KEYS) as Record<CrashTypeKey, number>,
      severity: { pdo: num(r.sev_pdo), injury: num(r.sev_injury), fatal: num(r.sev_fatal) },
      location: {
        carriageway: num(r.loc_carriageway),
        tollPlaza: num(r.loc_toll_plaza),
        interchange: num(r.loc_interchange),
        other: num(r.loc_other),
      },
      night: num(r.night),
      peak: num(r.peak),
    };
  });

  return {
    window: { from, to, days },
    coverage: {
      accidentsInWindow: num(c.accidents_in_window),
      noDirection: num(c.no_direction),
      harborLinkEbWb: num(c.harbor_link_eb_wb),
      otherDirectionLabel: num(c.other_direction_label),
      mainlineNoKm: num(c.mainline_no_km),
      mainlineSouthOfKm12: num(c.mainline_south_of_km12),
      used: num(c.mainline_used),
      usedNb: num(c.used_nb),
      usedSb: num(c.used_sb),
    },
    rows,
    typeLabels: TYPE_LABELS,
    method:
      "Crashes are the client's accident records on the NLEX mainline (northbound and southbound, Km 12 onward), binned on the official km posts as on the Hotspots card. " +
      "Vehicle-km is each stretch's measured length times the vehicles that drove it over the same window, worked out from the toll record by a conservation count: " +
      "along a carriageway, the vehicles past a point are all who joined before it less all who left before it. Joins are paid open-system entries and ticketed closed-system starts; " +
      "leaves are paid closed-system exits. Open-system exits are free and unrecorded, so they are estimated by the round trip (as many leave at a plaza one way as join it the other way). " +
      "Southbound is pinned to the Bocaue Barrier, where the whole carriageway pays: the ticketed starts north of it are scaled so the flow arrives there with the barrier's count, as the Scenario Sandbox does. " +
      "A stretch where the running count goes below zero in either direction (the record does not close there) gets no rate and is left out of the section and corridor totals, crashes and vehicle-km alike. " +
      "Rate = crashes per 100 million vehicle-km; the 95% interval is the exact Poisson interval of the crash count, with exposure taken as known.",
    limits: [
      "Open-system exits (Balintawak to Bocaue) and northbound trips into SCTEX/TPLEX are estimated by the round trip, not counted.",
      "Toll rows with no direction, or recorded as 'NB/SB', are split half to each direction.",
      "Closed-system trips with no ticket ('No Ticket') have no known start and are left out of the joins.",
      "Southbound north of the barrier rests on scaling the ticket record up to the barrier count; the northbound vs southbound gap is less certain than the section-to-section one.",
      "Each plaza's joins and leaves are placed at its interchange km, not at its ramps.",
      "The interval covers the randomness of the crash count only, not error in the vehicle-km estimate.",
    ],
    source:
      "silver.nlex_accident_events_clean; gold.fact_traffic_hourly and gold.fact_traffic_hourly_origin (vehicle-km); silver.nlex_exit_reference (ramps)",
  };
}

export type TrafficStateKey = "congested" | "slow" | "freeFlow";
/** Free-flow split in two: hours with a Waze jam moving at 20 km/h or faster, and hours with no jam at all. */
export type FreeFlowPartKey = "freeFlowJam" | "freeFlowNoJam";
export type TrafficStateRow = {
  state: TrafficStateKey | FreeFlowPartKey;
  /** Set on the two free-flow parts: the state they make up together. */
  parent: "freeFlow" | null;
  label: string;
  /** Speed band of the state, as the congestion model cuts it. */
  band: string;
  period: "all" | "day" | "night";
  exposureHours: number;
  crashes: number;
  ratePer1000Hours: number | null;
  ci95: [number, number] | null;
  nb: number;
  sb: number;
  types: Record<CrashTypeKey, number>;
  severity: { pdo: number; injury: number; fatal: number };
};

export type TrafficStateResult = {
  window: { from: string; to: string; collectedDays: number; exits: number };
  coverage: { accidentsInWindow: number; priorHourUncollected: number; used: number };
  /** Per period: the three states, then the two free-flow parts (parent = "freeFlow"). */
  rows: TrafficStateRow[];
  /** Chi-square tests of the type and severity mix across the three states, per period. */
  tests: Record<"all" | "day" | "night", { types: ChiSquareResult | null; severity: ChiSquareResult | null }>;
  typeLabels: Record<CrashTypeKey, string>;
  thresholds: { congestedBelowKmh: number; slowBelowKmh: number; nightFromHour: number; nightToHour: number };
  method: string;
  limits: string[];
  source: string;
};

const STATE_META: Record<TrafficStateKey | FreeFlowPartKey, { label: string; band: string }> = {
  congested: { label: "Congested", band: `under ${CONGESTED_BELOW_KMH} km/h` },
  slow: { label: "Slow", band: `${CONGESTED_BELOW_KMH}–${SLOW_BELOW_KMH} km/h` },
  freeFlow: { label: "Free-flow", band: `${SLOW_BELOW_KMH} km/h or faster, or no jam` },
  freeFlowJam: { label: "Free-flow: moving jam", band: `a jam at ${SLOW_BELOW_KMH} km/h or faster` },
  freeFlowNoJam: { label: "Free-flow: no jam", band: "no jam reported" },
};

type RawStateRow = {
  st: "congested" | "slow" | "freeJam" | "noJam";
  period: "day" | "night";
  hours: number;
  crashes: number;
  nb: number;
  sb: number;
  types: Record<CrashTypeKey, number>;
  sev: { pdo: number; injury: number; fatal: number };
};

/** Crash rates by prior-hour traffic state, overall and by day and night, with the mix tests. Throws on a DB error. */
export async function getTrafficStateFromDb(): Promise<TrafficStateResult | null> {
  if (!db) return null;
  const res = await db.query(trafficStateSql());
  if (res.rows.length === 0) return null;
  const first = res.rows[0] as Record<string, unknown>;
  const raw: RawStateRow[] = (res.rows as Record<string, unknown>[]).map((r) => ({
    st: String(r.state) as RawStateRow["st"],
    period: String(r.period) as RawStateRow["period"],
    hours: num(r.exposure_hours),
    crashes: num(r.crashes),
    nb: num(r.nb),
    sb: num(r.sb),
    types: mixOf(r, "type_", CRASH_TYPE_KEYS) as Record<CrashTypeKey, number>,
    sev: { pdo: num(r.sev_pdo), injury: num(r.sev_injury), fatal: num(r.sev_fatal) },
  }));

  const members: Record<TrafficStateKey | FreeFlowPartKey, RawStateRow["st"][]> = {
    congested: ["congested"],
    slow: ["slow"],
    freeFlow: ["freeJam", "noJam"],
    freeFlowJam: ["freeJam"],
    freeFlowNoJam: ["noJam"],
  };
  const rows: TrafficStateRow[] = [];
  const tests = {} as TrafficStateResult["tests"];
  for (const period of ["all", "day", "night"] as const) {
    const inPeriod = raw.filter((r) => period === "all" || r.period === period);
    const build = (state: TrafficStateKey | FreeFlowPartKey): TrafficStateRow => {
      const part = inPeriod.filter((r) => members[state].includes(r.st));
      const sum = (f: (r: RawStateRow) => number) => part.reduce((s, r) => s + f(r), 0);
      const exposureHours = sum((r) => r.hours);
      const crashes = sum((r) => r.crashes);
      const { rate, ci } = rateCi(crashes, exposureHours, 1000);
      return {
        state,
        parent: state === "freeFlowJam" || state === "freeFlowNoJam" ? "freeFlow" : null,
        label: STATE_META[state].label,
        band: STATE_META[state].band,
        period,
        exposureHours,
        crashes,
        ratePer1000Hours: rate,
        ci95: ci,
        nb: sum((r) => r.nb),
        sb: sum((r) => r.sb),
        types: Object.fromEntries(CRASH_TYPE_KEYS.map((k) => [k, sum((r) => r.types[k])])) as Record<CrashTypeKey, number>,
        severity: { pdo: sum((r) => r.sev.pdo), injury: sum((r) => r.sev.injury), fatal: sum((r) => r.sev.fatal) },
      };
    };
    const main = (["congested", "slow", "freeFlow"] as const).map(build);
    rows.push(...main, build("freeFlowJam"), build("freeFlowNoJam"));
    tests[period] = {
      types: chiSquareIndependence(main.map((r) => CRASH_TYPE_KEYS.map((k) => r.types[k]))),
      severity: chiSquareIndependence(main.map((r) => [r.severity.pdo, r.severity.injury, r.severity.fatal])),
    };
  }

  const accidentsInWindow = num(first.accidents_in_window);
  const priorHourUncollected = num(first.accidents_prior_hour_uncollected);
  return {
    window: {
      from: String(first.window_from),
      to: String(first.window_to),
      collectedDays: num(first.collected_days),
      exits: num(first.exits),
    },
    coverage: { accidentsInWindow, priorHourUncollected, used: accidentsInWindow - priorHourUncollected },
    rows,
    tests,
    typeLabels: TYPE_LABELS,
    thresholds: { congestedBelowKmh: CONGESTED_BELOW_KMH, slowBelowKmh: SLOW_BELOW_KMH, nightFromHour: NIGHT_FROM_HOUR, nightToHour: NIGHT_TO_HOUR },
    method:
      "Each mainline accident (northbound or southbound, Km 12 onward) in the Waze history window is placed at its nearest exit and given that exit's traffic state in the clock hour before it, " +
      "so a queue the crash itself caused is not counted. The state is the congestion model's: the length-weighted speed of the on-expressway Waze jams at the exit that hour, " +
      "Congested under 10 km/h, Slow 10–20 km/h, Free-flow 20 km/h or faster or no jam. Exposure is every exit-hour of the days Waze collected, by its state. " +
      "Rate = crashes per 1,000 exit-hours; the 95% interval is the exact Poisson interval of the count. This is an association, not proof that the traffic state caused the crashes.",
    limits: [
      "The Waze history has no carriageway, so a state belongs to the exit for both directions together.",
      "Free-flow includes hours with no jam report, which are most night hours; Day and Night views compare like hours.",
      "Congested hours are busier hours: a higher rate per exit-hour can reflect more vehicles, not only the state.",
      "Days Waze did not collect are left out of the exposure, and so are crashes whose previous hour fell on one.",
    ],
    source: "silver.nlex_accident_events_clean; silver.waze_jam_hourly_exit (on-corridor rows); bronze.nlex_exits",
  };
}
