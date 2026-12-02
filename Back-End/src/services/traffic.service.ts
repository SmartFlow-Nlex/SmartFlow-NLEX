import { db } from "../config/db.js";
import { exitKmValuesSql, kmKeySql } from "../lib/km-post.js";
import { forecastTable } from "./forecast-source.js";
import { FACT_HOURLY_JAMS_LOCAL } from "../utils/waze-jams-local.js";
import { buildArtistCanon, standardizeEventTitle, type ArtistCanon } from "../utils/event-names.js";
import { jamProfileAvailable, jamProfileSql, volumeProfileSql } from "./jam-profile.js";

// Hourly columns of nlex_traffic_volume (h00..h23)
const HOUR_COLS = Array.from({ length: 24 }, (_, i) => `h${String(i).padStart(2, "0")}`);
const DAY_TOTAL = HOUR_COLS.join(" + ");
const HOUR_ARRAY = `ARRAY[${HOUR_COLS.join(", ")}]`;

export type AnalyticsRange = "3" | "12" | "all";

export type AnalyticsFilters = {
  months: AnalyticsRange;
  from?: string; // YYYY-MM-DD; with `to`, overrides months
  to?: string;
  plazas?: string[];
  direction?: "NB" | "SB";
  vehicleClass?: "Class 1" | "Class 2" | "Class 3";
  weather?: "all" | "dry" | "wet";
};

type CacheEntry = { at: number; data: unknown };

/* One spelling per event name, built from every title in the event list (utils/event-names.ts). Rebuilt every ten
   minutes, so newly scraped events are standardized against the whole list without a restart. */
let eventCanon: { at: number; canon: ArtistCanon } | null = null;
async function getEventCanon(): Promise<ArtistCanon> {
  if (eventCanon && Date.now() - eventCanon.at < 10 * 60 * 1000) return eventCanon.canon;
  const { rows } = await db!.query(`SELECT DISTINCT btrim(title) AS t FROM philippine_arena_events WHERE title IS NOT NULL`);
  eventCanon = { at: Date.now(), canon: buildArtistCanon(rows.map((r) => r.t as string)) };
  return eventCanon.canon;
}

/* The Philippine Arena's own exit, and the other exits people take to and from it (all within about 3 km). */
const ARENA_VENUE = "CDV/PH Arena";
const ARENA_EXITS = [ARENA_VENUE, "Bocaue Interchange", "Tambubong", "Marilao"];
const ARENA_EXITS_SQL = ARENA_EXITS.map((x) => `'${x}'`).join(", ");
const ARENA_ALT_VIEWS_SQL = [...ARENA_EXITS.slice(1), "All arena exits"].map((x) => `('${x}')`).join(", ");
const analyticsCache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 10 * 60 * 1000;

export async function getTrafficAnalyticsFromDb(filters: AnalyticsFilters) {
  if (!db) return null;

  const cacheKey = JSON.stringify(filters);
  const cached = analyticsCache.get(cacheKey);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.data;

  try {
    const bounds = await db.query(
      `SELECT min(date)::text AS lo, max(date)::text AS hi,
              (SELECT max(date_day)::text FROM ${FACT_HOURLY_JAMS_LOCAL} fhj) AS jam_hi
         FROM nlex_traffic_volume`
    );
    const minDate: string = bounds.rows[0].lo;
    const maxDate: string = bounds.rows[0].hi;
    /* The Waze jam reports behind the congestion index and the jam-speed chart stop earlier than the toll
       record (2026-04-18 against 2026-06-30). Returned so the page can say so when a range runs past it,
       rather than averaging only the part of the range that has jams as if it were all of it. */
    const jamTo: string | null = bounds.rows[0].jam_hi ?? null;

    let lo: string;
    let hi: string;
    if (filters.from && filters.to) {
      // Custom range (swap if reversed, clamp to available data)
      const [f, t] = filters.from <= filters.to ? [filters.from, filters.to] : [filters.to, filters.from];
      lo = f < minDate ? minDate : f;
      hi = t > maxDate ? maxDate : t;
    } else {
      // Every month range ENDS at the last day of data, on every module (the user, 2026-10-15): "3 mo" is the
      // last 3 months, "12 mo" the last 12, "All" the whole record. 12 months back from the last day, counting
      // both ends, is 365 days, hence the + 1 day.
      hi = maxDate;
      lo =
        filters.months === "all"
          ? minDate
          : (
              await db.query(`SELECT GREATEST(($1::date + interval '1 day' - ($2 || ' months')::interval)::date, $3::date)::text AS lo`, [
                hi,
                filters.months,
                minDate,
              ])
            ).rows[0].lo;
    }

    // Hourly detail is heavy and noisy beyond ~2 weeks; only ship it for short spans
    const spanDays = Math.round((Date.parse(hi) - Date.parse(lo)) / 86_400_000);
    const includeHourly = spanDays <= 14;

    // Shared volume filter. 'Total' rows aggregate classes 1-3; a class filter
    // swaps to that class's rows. $1=lo $2=hi $3=class, optional $4/$5.
    const params: unknown[] = [lo, hi, filters.vehicleClass ?? "Total"];
    let volumeWhere = `type = 'Entries' AND vehicle_class = $3 AND date BETWEEN $1 AND $2`;
    if (filters.direction) {
      params.push(filters.direction);
      volumeWhere += ` AND direction = $${params.length}`;
    }
    if (filters.plazas && filters.plazas.length > 0) {
      params.push(filters.plazas);
      volumeWhere += ` AND toll_plaza = ANY($${params.length})`;
    }
    // Same filter without the date bounds (for full-history baselines)
    const volumeWhereNoDate = volumeWhere.replace(` AND date BETWEEN $1 AND $2`, "");

    // Optional weather filter: keep only hours classified wet/dry by expressway-avg
    // rainfall > 0.3 mm — the same rule as the incident dashboard. Volume queries
    // switch to per-hour rows joined to the weather grid. Calendar analyses
    // (events, holidays) compare whole days against baselines and stay unfiltered.
    const wet = filters.weather && filters.weather !== "all" ? filters.weather === "wet" : null;
    const wparams = wet === null ? params : [...params, wet];
    const W = params.length + 1; // $ index of the wet flag in wparams
    // Spans the previous period too so the KPI comparison stays weather-filtered
    const TWX_CTE = `
      wx AS (
        SELECT ((timestamp_utc AT TIME ZONE 'UTC') + interval '8 hours')::date AS d,
               EXTRACT(hour FROM timestamp_utc + interval '8 hours')::int AS h,
               AVG(rainfall) > 0.3 AS wet
        FROM hourly_weather
        WHERE ((timestamp_utc AT TIME ZONE 'UTC') + interval '8 hours')::date BETWEEN $1::date - ($2::date - $1::date + 1) AND $2
        GROUP BY 1, 2
      )`;
    const HV_CTE = `
      hv AS (
        SELECT t.date, t.toll_plaza, t.direction, u.hr - 1 AS hour, u.v
        FROM nlex_traffic_volume t,
             LATERAL unnest(${HOUR_ARRAY}) WITH ORDINALITY AS u(v, hr)
        WHERE ${volumeWhere}
      ),
      hvw AS (
        SELECT hv.* FROM hv JOIN wx w ON w.d = hv.date AND w.h = hv.hour WHERE w.wet = $${W}
      )`;
    // nb + sb + bothdir = the day, as on the Emissions tab: bothdir is the plazas the record does not split by
    // direction (NLEX Harbor Link, Balagtas, Angeles, Mexico, Sta. Ines: direction NULL or 'NB/SB'). Without it the
    // trend summed NB and SB only and ran ~23% under the Total Volume KPI, which counts every row (23 Oct 2026).
    const NOT_SPLIT = `direction IS NULL OR direction NOT IN ('NB', 'SB')`;
    const NB_SB_HOURLY = `COALESCE(SUM(v) FILTER (WHERE direction = 'NB'), 0)::bigint AS nb,
                          COALESCE(SUM(v) FILTER (WHERE direction = 'SB'), 0)::bigint AS sb,
                          COALESCE(SUM(v) FILTER (WHERE ${NOT_SPLIT}), 0)::bigint AS bothdir`;

    const NB_SB = `COALESCE(SUM(${DAY_TOTAL}) FILTER (WHERE direction = 'NB'), 0)::bigint AS nb,
                   COALESCE(SUM(${DAY_TOTAL}) FILTER (WHERE direction = 'SB'), 0)::bigint AS sb,
                   COALESCE(SUM(${DAY_TOTAL}) FILTER (WHERE ${NOT_SPLIT}), 0)::bigint AS bothdir`;

    const [daily, hourly, byPlaza, hourDow, speedByHour, eventImpact, holidayImpact, holidayYearly, kpi, plazaList, plazaHour] =
      await Promise.all([
        // Daily NB/SB volume
        wet === null
          ? db.query(
              `SELECT date::text AS d, ${NB_SB}
               FROM nlex_traffic_volume WHERE ${volumeWhere}
               GROUP BY 1 ORDER BY 1`,
              params
            )
          : db.query(
              /* hours = how many of the day's 24 hours were wet (or dry) and are in its total (2 Dec 2026, user: show that
                 the Wet trend is only a few hours of each day). Without it a day of one rainy hour and a day of rain from
                 dawn to dusk looked alike, and the totals read as whole days. */
              `WITH ${TWX_CTE}, ${HV_CTE}
               SELECT date::text AS d, ${NB_SB_HOURLY}, COUNT(DISTINCT hour)::int AS hours
               FROM hvw GROUP BY 1 ORDER BY 1`,
              wparams
            ),
        // Hourly NB/SB volume — only for short ranges (payload size)
        includeHourly
          ? wet === null
            ? db.query(
                `SELECT t.date::text AS d, u.hr - 1 AS hour,
                        COALESCE(SUM(u.v) FILTER (WHERE t.direction = 'NB'), 0)::bigint AS nb,
                        COALESCE(SUM(u.v) FILTER (WHERE t.direction = 'SB'), 0)::bigint AS sb,
                        COALESCE(SUM(u.v) FILTER (WHERE t.direction IS NULL OR t.direction NOT IN ('NB', 'SB')), 0)::bigint AS bothdir
                 FROM nlex_traffic_volume t,
                      LATERAL unnest(${HOUR_ARRAY}) WITH ORDINALITY AS u(v, hr)
                 WHERE ${volumeWhere}
                 GROUP BY 1, 2 ORDER BY 1, 2`,
                params
              )
            : db.query(
                `WITH ${TWX_CTE}, ${HV_CTE}
                 SELECT date::text AS d, hour, ${NB_SB_HOURLY}
                 FROM hvw GROUP BY 1, 2 ORDER BY 1, 2`,
                wparams
              )
          : Promise.resolve(null),
        // Volume per plaza — full ranked list (client derives top 10 + Others)
        wet === null
          ? db.query(
              `SELECT toll_plaza AS plaza, SUM(${DAY_TOTAL})::bigint AS v
               FROM nlex_traffic_volume WHERE ${volumeWhere}
               GROUP BY 1 ORDER BY 2 DESC`,
              params
            )
          : db.query(
              `WITH ${TWX_CTE}, ${HV_CTE}
               SELECT toll_plaza AS plaza, SUM(v)::bigint AS v
               FROM hvw GROUP BY 1 ORDER BY 2 DESC`,
              wparams
            ),
        // Average volume per hour-of-day x day-of-week (0=Sun)
        wet === null
          ? db.query(
              `WITH hourly AS (
                 SELECT t.date, u.hr - 1 AS hour, SUM(u.v) AS v
                 FROM nlex_traffic_volume t,
                      LATERAL unnest(${HOUR_ARRAY}) WITH ORDINALITY AS u(v, hr)
                 WHERE ${volumeWhere}
                 GROUP BY 1, 2
               )
               SELECT EXTRACT(dow FROM date)::int AS dow, hour::int, ROUND(AVG(v))::int AS v
               FROM hourly GROUP BY 1, 2 ORDER BY 1, 2`,
              params
            )
          : db.query(
              `WITH ${TWX_CTE}, ${HV_CTE},
               hourly AS (SELECT date, hour, SUM(v) AS v FROM hvw GROUP BY 1, 2)
               SELECT EXTRACT(dow FROM date)::int AS dow, hour::int, ROUND(AVG(v))::int AS v
               FROM hourly GROUP BY 1, 2 ORDER BY 1, 2`,
              wparams
            ),
        // Congestion: avg speed & jam level per hour (Waze jams; date filter only —
        // jam records do not join to plazas/classes)
        wet === null
          ? db.query(
              `SELECT hour_of_day AS hour,
                      ROUND(AVG(avg_speed_kmh)::numeric, 1)::float AS speed,
                      ROUND(AVG(avg_jam_level)::numeric, 2)::float AS jam_level
               FROM ${FACT_HOURLY_JAMS_LOCAL} fhj
               WHERE date_day BETWEEN $1 AND $2
               GROUP BY 1 ORDER BY 1`,
              [lo, hi]
            )
          : db.query(
              `WITH ${TWX_CTE}
               SELECT j.hour_of_day AS hour,
                      ROUND(AVG(j.avg_speed_kmh)::numeric, 1)::float AS speed,
                      ROUND(AVG(j.avg_jam_level)::numeric, 2)::float AS jam_level
               FROM ${FACT_HOURLY_JAMS_LOCAL} j JOIN wx w ON w.d = j.date_day AND w.h = j.hour_of_day
               WHERE j.date_day BETWEEN $1 AND $2 AND w.wet = $3
               GROUP BY 1 ORDER BY 1`,
              [lo, hi, wet]
            ),
        // Arena/venue events: event-day volume at the serving plaza vs a clean
        // same-weekday baseline drawn from the +/-45 days around it.
        //
        // Baseline hygiene — a day only counts toward the baseline if it is
        // neither another event day nor a holiday. Leaving holidays in was
        // skewing the baseline for any event near Christmas or Holy Week.
        //
        // Multi-event days are folded into ONE row rather than picked between.
        // The traffic on 20 Jan 2024 was produced by Coldplay AND SEVENTEEN AND
        // NCT 127 together; attributing it to one of them is wrong. (The old
        // DISTINCT ON also ranked by `attendance`, which is TEXT — so it sorted
        // "9,000" above "54,589" and often kept the smaller event.)
        //
        // Which plaza — measured at the venue's OWN interchange. The events
        // table points at CDV/PH Arena (the Philippine Arena's exit) and bronze
        // now carries a volume series for it, so no proxy is needed. This
        // previously fell back to Bocaue, 2.4 km away, because the public
        // matview had no CDV series.
        //
        // Reads the nlex_traffic_volume serving matview like every other
        // descriptive query. It briefly read bronze directly, while the matview
        // was stale and its source held duplicate rows; both are fixed, so the
        // layering is intact again.
        //
        // Also note the volume series (type = 'Entries') keeps each trip at the
        // plaza where it PAID, so a plaza's count can be vehicles leaving NLEX
        // there or joining it: at CDV/PH Arena northbound vehicles leaving and
        // southbound vehicles joining, at Bocaue Interchange, Tambubong and Dau
        // vehicles leaving, at Marilao vehicles joining (17 Nov 2026).
        //
        // Events falling on a holiday are flagged, since their deviation is
        // really a holiday effect.
        //
        // Other exits people use for the Philippine Arena (4 Nov 2026, user request): each arena event is also
        // measured at Bocaue Interchange, Tambubong and Marilao, and at all four arena exits together, with the
        // same baseline rules. Each row says which view it belongs to (`view`): "venue" is the event's own exit.
        // Bocaue Barrier is left out on purpose: it is the mainline barrier, so its counts are through traffic.
        //
        // Weather (8 Nov 2026, user): with Wet or Dry chosen, only events on a rainy (or dry) DAY are shown, each
        // against baseline days of the same day-weather, so rain and the event effect are not mixed. A rainy day
        // is the meteorological "rain day": at least 1.0 mm of corridor rain over the Manila day (the weather points
        // averaged each hour, summed over the day). Whole days, not the hourly Wet rule the volume views use: this is
        // a whole-day comparison. Holidays stay unfiltered: too few fall on rainy days (about 5 of 21) to say anything.
        // Binds: $1 = vehicle class, $2 = rainy day (only when Wet or Dry is chosen).
        db.query(
          `WITH dayw AS (
             SELECT d, SUM(r) >= 1.0 AS wet FROM (
               SELECT ((timestamp_utc AT TIME ZONE 'UTC') + interval '8 hours')::date AS d, timestamp_utc, AVG(rainfall) AS r
               FROM hourly_weather GROUP BY 1, 2) x
             GROUP BY d
           ), pv0 AS (
             SELECT t.toll_plaza, t.date, SUM(${DAY_TOTAL})::bigint AS v
             FROM nlex_traffic_volume t
             -- The page's Class filter applies here too (5 Nov 2026); 'Total' when no class is picked.
             WHERE t.type = 'Entries' AND t.vehicle_class = $1
             GROUP BY 1, 2
           ), pv AS (
             SELECT * FROM pv0
             UNION ALL
             SELECT 'All arena exits', date, SUM(v)::bigint
             FROM pv0 WHERE toll_plaza IN (${ARENA_EXITS_SQL})
             GROUP BY date HAVING COUNT(*) = ${ARENA_EXITS.length}
           ), clean AS (
             SELECT p.* FROM pv p
             -- Verified show nights only (silver.arena_events_verified, 12 Nov 2026): the scraped list held many dates
             -- that were not shows, which wrongly left ordinary days out of the baseline.
             WHERE NOT EXISTS (SELECT 1 FROM silver.arena_events_verified x WHERE x.show_date = p.date AND x.status = 'held')
               AND NOT EXISTS (SELECT 1 FROM ph_holidays h WHERE h.date_day = p.date)
               ${wet === null ? "" : "AND EXISTS (SELECT 1 FROM dayw w WHERE w.d = p.date AND w.wet = $2)"}
           ), ev_rows AS (
             -- Case-only duplicates exist in the source ("SEVENTEEN - BE THE
             -- SUN World Tour" vs "Seventeen - Be The Sun World Tour" on
             -- 2022-12-17), so titles are de-duplicated case-insensitively and
             -- one spelling is kept as the representative.
             -- One row per VERIFIED show night (12 Nov 2026), measured at the venue's own exit: CDV/PH Arena for the
             -- Philippine Arena and Philippine Sports Stadium, Dau for Clark Global City. Attendance is the sourced
             -- figure (a run total split by the verifier is not applied here: the first number is shown as reported).
             SELECT e.show_date AS start_date, x.exit_name AS plaza,
                    MIN(x.exit_name) AS venue_exit,
                    MIN(COALESCE(NULLIF(e.event_title, ''), e.act)) AS title,
                    MAX(e.reported_attendance)::bigint AS attendance
             FROM silver.arena_events_verified e
             JOIN nlex_exits x ON x.exit_name = CASE WHEN e.venue = 'Clark Global City' THEN 'Dau' ELSE 'CDV/PH Arena' END
             WHERE e.status = 'held' AND e.venue IN ('Philippine Arena', 'Philippine Sports Stadium', 'Clark Global City')
             GROUP BY e.show_date, x.exit_name, lower(btrim(COALESCE(NULLIF(e.event_title, ''), e.act)))
           ), ev AS (
             SELECT e.start_date,
                    e.plaza,
                    MIN(e.venue_exit) AS venue_exit,
                    string_agg(e.title, ' + ' ORDER BY e.title) AS title,
                    COUNT(*)::int AS event_count,
                    -- attendance is free text ("54,589", "10,886 / 10,886",
                    -- "100,000 - 150,000 (Festival Total)"); the first number is
                    -- taken, which is the lower bound for a range.
                    MAX(e.attendance) AS attendance,
                    bool_or(EXISTS (SELECT 1 FROM ph_holidays h WHERE h.date_day = e.start_date)) AS on_holiday
             FROM ev_rows e
             GROUP BY 1, 2
           ), targets AS (
             SELECT e.*, 'venue'::text AS view, e.plaza AS measure FROM ev e
             UNION ALL
             SELECT e.*, m.measure, m.measure
             FROM ev e
             CROSS JOIN (VALUES ${ARENA_ALT_VIEWS_SQL}) m(measure)
             WHERE e.plaza = '${ARENA_VENUE}'
           )
           SELECT e.title AS label, e.start_date::text AS date, e.measure AS plaza, e.venue_exit, e.view,
                  e.event_count, e.attendance, e.on_holiday,
                  p.v::bigint AS day_volume,
                  ROUND(b.bv)::bigint AS baseline,
                  b.bn::int AS baseline_n,
                  ROUND(((p.v - b.bv) / b.bv * 100)::numeric, 1)::float AS deviation_pct
           FROM targets e
           JOIN pv p ON p.date = e.start_date AND p.toll_plaza = e.measure
           ${wet === null ? "" : "JOIN dayw w ON w.d = e.start_date AND w.wet = $2"}
           CROSS JOIN LATERAL (
             SELECT AVG(cb.v) AS bv, COUNT(*) AS bn
             FROM clean cb
             WHERE cb.toll_plaza = e.measure
               AND EXTRACT(dow FROM cb.date) = EXTRACT(dow FROM e.start_date)
               AND cb.date BETWEEN e.start_date - 45 AND e.start_date + 45
           ) b
           -- Drop occurrences whose baseline rests on too few days to mean
           -- anything; the previous query allowed a sample of zero.
           WHERE b.bn >= 4 AND b.bv > 0
           ORDER BY e.start_date DESC LIMIT 1200`,
          wet === null ? [filters.vehicleClass ?? "Total"] : [filters.vehicleClass ?? "Total", wet],
        ),
        // Holidays vs same-weekday non-holiday baseline (obeys plaza/direction/class filters)
        db.query(
          `WITH daily AS (
             SELECT date, SUM(${DAY_TOTAL})::bigint AS v
             FROM nlex_traffic_volume
             -- full history for stable baselines; $1/$2 referenced to satisfy the bind
             WHERE ${volumeWhereNoDate} AND $1::date IS NOT NULL AND $2::date IS NOT NULL
             GROUP BY 1
           ), clean AS (
             -- Days eligible as baseline: neither a holiday nor an event day.
             SELECT d.* FROM daily d
             WHERE NOT EXISTS (SELECT 1 FROM ph_holidays p WHERE p.date_day = d.date)
               AND NOT EXISTS (SELECT 1 FROM silver.arena_events_verified e WHERE e.show_date = d.date AND e.status = 'held')
           ), occ AS (
             -- One row per holiday occurrence, each compared against a LOCAL
             -- baseline: same weekday, within +/-45 days of that occurrence.
             --
             -- This replaces a single baseline averaged over all history, which
             -- silently mixed the 2020-2021 pandemic period into every
             -- comparison. Under that global baseline the average holiday
             -- deviation swung from -27% (2020) to +42% (2025) — an artefact of
             -- lockdown traffic levels, not of the holidays. With a local
             -- baseline each year lands in a consistent +10% to +19% band,
             -- because a 2020 holiday is now measured against 2020 normal days.
             SELECT h.holiday_name, h.holiday_type, d.date, d.v, b.bv, b.bn
             FROM daily d
             JOIN ph_holidays h ON h.date_day = d.date
             CROSS JOIN LATERAL (
               SELECT AVG(cb.v) AS bv, COUNT(*) AS bn
               FROM clean cb
               WHERE EXTRACT(dow FROM cb.date) = EXTRACT(dow FROM d.date)
                 AND cb.date BETWEEN d.date - 45 AND d.date + 45
             ) b
             WHERE b.bn >= 4 AND b.bv > 0
           )
           SELECT holiday_name AS label,
                  MAX(holiday_type) AS holiday_type,
                  ROUND(AVG((v - bv) / bv * 100)::numeric, 1)::float AS deviation_pct,
                  COUNT(*)::int AS occurrences,
                  MIN(bn)::int AS min_baseline_n,
                  ROUND(AVG(bv))::bigint AS avg_baseline,
                  ROUND(AVG(v))::bigint AS avg_volume
           FROM occ GROUP BY 1 ORDER BY 3 DESC`,
          params
        ),
        // Per-year holiday deviation (popup drill-down)
        db.query(
          `WITH daily AS (
             SELECT date, SUM(${DAY_TOTAL})::bigint AS v
             FROM nlex_traffic_volume
             WHERE ${volumeWhereNoDate} AND $1::date IS NOT NULL AND $2::date IS NOT NULL
             GROUP BY 1
           ), clean AS (
             SELECT d.* FROM daily d
             WHERE NOT EXISTS (SELECT 1 FROM ph_holidays p WHERE p.date_day = d.date)
               AND NOT EXISTS (SELECT 1 FROM silver.arena_events_verified e WHERE e.show_date = d.date AND e.status = 'held')
           )
           -- Same local-baseline rule as the summary above, kept identical so
           -- the drill-down always reconciles with the headline figure.
           SELECT h.holiday_name AS label,
                  EXTRACT(year FROM d.date)::int AS year,
                  ROUND(AVG((d.v - b.bv) / b.bv * 100)::numeric, 1)::float AS pct,
                  ROUND(AVG(d.v))::int AS volume
           FROM daily d
           JOIN ph_holidays h ON h.date_day = d.date
           CROSS JOIN LATERAL (
             SELECT AVG(cb.v) AS bv, COUNT(*) AS bn
             FROM clean cb
             WHERE EXTRACT(dow FROM cb.date) = EXTRACT(dow FROM d.date)
               AND cb.date BETWEEN d.date - 45 AND d.date + 45
           ) b
           WHERE b.bn >= 4 AND b.bv > 0
           GROUP BY 1, 2 ORDER BY 1, 2`,
          params
        ),
        // KPI: current vs previous period volume + congestion index (avg jam level)
        wet === null
          ? db.query(
              `WITH cur AS (
                 SELECT COALESCE(SUM(${DAY_TOTAL}), 0)::bigint AS total, COUNT(DISTINCT date)::int AS days
                 FROM nlex_traffic_volume WHERE ${volumeWhere}
               ), prev AS (
                 SELECT COALESCE(SUM(${DAY_TOTAL}), 0)::bigint AS total, COUNT(DISTINCT date)::int AS days
                 FROM nlex_traffic_volume
                 WHERE ${volumeWhereNoDate}
                   AND date >= $1::date - ($2::date - $1::date + 1) AND date < $1::date
               ), jam_cur AS (
                 SELECT ROUND(AVG(avg_jam_level)::numeric, 2)::float AS jam FROM ${FACT_HOURLY_JAMS_LOCAL} fhj
                 WHERE date_day BETWEEN $1 AND $2
               ), jam_prev AS (
                 SELECT ROUND(AVG(avg_jam_level)::numeric, 2)::float AS jam FROM ${FACT_HOURLY_JAMS_LOCAL} fhj
                 WHERE date_day >= $1::date - ($2::date - $1::date + 1) AND date_day < $1::date
               )
               SELECT cur.total AS cur_total, cur.days AS cur_days,
                      prev.total AS prev_total, prev.days AS prev_days,
                      jam_cur.jam AS cur_jam, jam_prev.jam AS prev_jam
               FROM cur, prev, jam_cur, jam_prev`,
              params
            )
          : db.query(
              `WITH ${TWX_CTE}, ${HV_CTE},
               hvprev AS (
                 SELECT t.date, u.hr - 1 AS hour, u.v
                 FROM nlex_traffic_volume t,
                      LATERAL unnest(${HOUR_ARRAY}) WITH ORDINALITY AS u(v, hr)
                 WHERE ${volumeWhereNoDate}
                   AND t.date >= $1::date - ($2::date - $1::date + 1) AND t.date < $1::date
               ),
               hvprevw AS (
                 SELECT hvprev.* FROM hvprev JOIN wx w ON w.d = hvprev.date AND w.h = hvprev.hour WHERE w.wet = $${W}
               ),
               -- hours = the wet (or dry) hours behind each total. A day with one wet hour counted as a whole day, so
               -- per day, "vs previous period" mostly measured how many wet hours each period had (17 Nov 2026).
               cur AS (SELECT COALESCE(SUM(v), 0)::bigint AS total, COUNT(DISTINCT date)::int AS days,
                              COUNT(DISTINCT (date, hour))::int AS hours FROM hvw),
               prev AS (SELECT COALESCE(SUM(v), 0)::bigint AS total, COUNT(DISTINCT date)::int AS days,
                               COUNT(DISTINCT (date, hour))::int AS hours FROM hvprevw),
               jam_cur AS (
                 SELECT ROUND(AVG(j.avg_jam_level)::numeric, 2)::float AS jam
                 FROM ${FACT_HOURLY_JAMS_LOCAL} j JOIN wx w ON w.d = j.date_day AND w.h = j.hour_of_day
                 WHERE j.date_day BETWEEN $1 AND $2 AND w.wet = $${W}
               ), jam_prev AS (
                 SELECT ROUND(AVG(j.avg_jam_level)::numeric, 2)::float AS jam
                 FROM ${FACT_HOURLY_JAMS_LOCAL} j JOIN wx w ON w.d = j.date_day AND w.h = j.hour_of_day
                 WHERE j.date_day >= $1::date - ($2::date - $1::date + 1) AND j.date_day < $1::date AND w.wet = $${W}
               )
               SELECT cur.total AS cur_total, cur.days AS cur_days, cur.hours AS cur_hours,
                      prev.total AS prev_total, prev.days AS prev_days, prev.hours AS prev_hours,
                      jam_cur.jam AS cur_jam, jam_prev.jam AS prev_jam
               FROM cur, prev, jam_cur, jam_prev`,
              wparams
            ),
        // All plaza names for the filter control
        db.query(`SELECT DISTINCT toll_plaza AS plaza FROM nlex_traffic_volume ORDER BY 1`),
        // Average volume per plaza x hour-of-day, for the Prescriptive tab's
        // per-plaza booth plan. hourDow above is corridor-wide; a plaza's own
        // peak hour and peak share differ from the corridor's, and staffing
        // is decided per plaza.
        wet === null
          ? db.query(
              `WITH hourly AS (
                 SELECT t.date, t.toll_plaza AS plaza, u.hr - 1 AS hour, SUM(u.v) AS v
                 FROM nlex_traffic_volume t,
                      LATERAL unnest(${HOUR_ARRAY}) WITH ORDINALITY AS u(v, hr)
                 WHERE ${volumeWhere}
                 GROUP BY 1, 2, 3
               )
               SELECT plaza, hour::int, ROUND(AVG(v))::int AS v
               FROM hourly GROUP BY 1, 2 ORDER BY 1, 2`,
              params
            )
          : db.query(
              `WITH ${TWX_CTE}, ${HV_CTE},
               hourly AS (SELECT date, toll_plaza AS plaza, hour, SUM(v) AS v FROM hvw GROUP BY 1, 2, 3)
               SELECT plaza, hour::int, ROUND(AVG(v))::int AS v
               FROM hourly GROUP BY 1, 2 ORDER BY 1, 2`,
              wparams
            ),
      ]);

    // SCTEX's bar for Volume by Plaza (see byPlaza below).
    const sctexBar: { plaza: string; v: number }[] = [];
    {
      const cls = String(params[2] ?? "Total");
      const col = cls === "Class 1" ? "class_1" : cls === "Class 2" ? "class_2" : cls === "Class 3" ? "class_3" : "total";
      const wantsSctex = !(filters.plazas && filters.plazas.length > 0 && !filters.plazas.includes("SCTEX"));
      const southbound = !filters.direction || filters.direction === "SB";
      if (wantsSctex && southbound) {
        // Mabiga only: the toll plaza at Mabalacat that is NLEX's connection to SCTEX (the project owner's rule).
        const via = "SCTEX";
        const r = wet === null
          ? await db.query(
              `SELECT COALESCE(SUM(${col}), 0)::bigint AS v FROM gold.fact_traffic_hourly_origin
                WHERE date BETWEEN $1 AND $2 AND entry_canonical = $3`,
              [lo, hi, via],
            )
          : await db.query(
              `WITH wx AS (
                 SELECT ((timestamp_utc AT TIME ZONE 'UTC') + interval '8 hours')::date AS d,
                        EXTRACT(hour FROM timestamp_utc + interval '8 hours')::int AS h, AVG(rainfall) > 0.3 AS wet
                 FROM hourly_weather WHERE ((timestamp_utc AT TIME ZONE 'UTC') + interval '8 hours')::date BETWEEN $1 AND $2 GROUP BY 1, 2)
               SELECT COALESCE(SUM(o.${col}), 0)::bigint AS v FROM gold.fact_traffic_hourly_origin o
                 JOIN wx ON wx.d = o.date AND wx.h = o.hour AND wx.wet = $4
                WHERE o.date BETWEEN $1 AND $2 AND o.entry_canonical = $3`,
              [lo, hi, via, wet],
            );
        const v = Number(r.rows[0]?.v ?? 0);
        if (v > 0) sctexBar.push({ plaza: "SCTEX", v });
      }
    }

    const canon = await getEventCanon();
    const data = {
      range: { from: lo, to: hi },
      meta: { plazas: plazaList.rows.map((r) => r.plaza), minDate, maxDate, jamTo },
      kpis: {
        totalVolume: Number(kpi.rows[0].cur_total),
        prevTotalVolume: Number(kpi.rows[0].prev_total),
        days: kpi.rows[0].cur_days,
        prevDays: kpi.rows[0].prev_days,
        /** With Wet or Dry chosen, the wet (or dry) hours behind the totals; null otherwise. */
        hours: kpi.rows[0].cur_hours ?? null,
        prevHours: kpi.rows[0].prev_hours ?? null,
        congestionIndex: kpi.rows[0].cur_jam,
        prevCongestionIndex: kpi.rows[0].prev_jam,
      },
      dailyTrend: daily.rows.map((r) => ({
        d: r.d, nb: Number(r.nb), sb: Number(r.sb), bothdir: Number(r.bothdir),
        // Only with Wet or Dry chosen: the hours of the day in its total.
        ...(r.hours != null ? { hours: Number(r.hours) } : {}),
      })),
      hourlyTrend: hourly
        ? hourly.rows.map((r) => ({ d: r.d, hour: Number(r.hour), nb: Number(r.nb), sb: Number(r.sb), bothdir: Number(r.bothdir) }))
        : null,
      /* 19 plazas where trips PAID, plus SCTEX. SCTEX is an interchange, not an exit: its traffic is what goes
         through Mabiga, the toll plaza at Mabalacat that connects NLEX and SCTEX (the project owner's rule,
         2026-10-22). The record only has Mabiga as an ENTRY - vehicles that paid at Mabiga and then entered NLEX
         (entry "SCTEX" in gold.fact_traffic_hourly_origin, ~620k a year) - so that is the bar, under the same
         Range/class/direction/weather filters. No file names a Mabiga EXIT; the client's hourly export has an
         unnamed exit (code 256) that looks like it, held back until the client confirms. Codex had padded SCTEX
         with 0, which says it carries no traffic. */
      byPlaza: [...byPlaza.rows.map((r) => ({ plaza: r.plaza as string, v: Number(r.v) })), ...sctexBar].sort((x, y) => y.v - x.v),
      hourDow: hourDow.rows,
      plazaHourProfile: plazaHour.rows.map((r) => ({ plaza: r.plaza, hour: Number(r.hour), v: Number(r.v) })),
      speedByHour: speedByHour.rows,
      // Which days the event list is drawn from when Wet or Dry is chosen (see the event query); null = every day.
      eventWeather: wet === null ? null : { day: wet ? "rainy" : "dry", rule: "a rainy day has at least 1.0 mm of corridor rain; each event is compared with same-weekday days of the same weather within 45 days" },
      eventImpact: eventImpact.rows.map((r) => ({
        label: standardizeEventTitle(r.label, canon),
        date: r.date,
        dayVolume: Number(r.day_volume),
        baseline: Number(r.baseline),
        // Computed in SQL against the cleaned baseline rather than recomputed
        // here, so the figure and its sample size always come from the same set.
        deviationPct: r.deviation_pct,
        /** Toll plaza the volume is measured at. */
        plaza: r.plaza,
        /** The venue's own interchange, which may differ from the metering plaza. */
        venueExit: r.venue_exit,
        /** "venue" (measured at the event's own exit), or the arena exit / "All arena exits" it was measured at. */
        view: r.view,
        /** How many distinct events shared this date. */
        eventCount: r.event_count,
        /** Reported attendance, parsed from free text; null when not published. */
        attendance: r.attendance === null ? null : Number(r.attendance),
        /** True when the date is also a holiday — the deviation is then mostly a holiday effect. */
        onHoliday: r.on_holiday,
        /** Number of comparable days behind the baseline. */
        baselineDays: r.baseline_n,
      })),
      holidayImpact: holidayImpact.rows.map((r) => ({
        label: r.label,
        // "Regular" or "Special" — the two classes of Philippine non-working
        // holiday, which behave differently in the volume data.
        holidayType: r.holiday_type,
        deviationPct: r.deviation_pct,
        occurrences: r.occurrences,
        baseline: Number(r.avg_baseline),
        volume: Number(r.avg_volume),
        /** Smallest baseline sample behind any occurrence of this holiday. */
        minBaselineDays: r.min_baseline_n,
      })),
      holidayYearly: holidayYearly.rows.map((r) => ({
        label: r.label,
        year: r.year,
        pct: r.pct,
        volume: Number(r.volume),
      })),
    };

    analyticsCache.set(cacheKey, { at: Date.now(), data });
    return data;
  } catch (error) {
    console.error("Database query failed for traffic analytics:", error);
    return null;
  }
}

// The warehouse keeps toll-plaza volume in the nlex_traffic_volume matview
// (one row per date/plaza/direction/class, with hourly columns h00..h23). The
// flat traffic_volumes / directional_flow / vehicle_classes tables from the
// original schema exist but were never loaded in this database, so the three
// functions below read the matview and shape the result to the API the
// controllers already expect.

/** Most recent 365 days of data, used as the ADT averaging window. */
const ADT_SPAN = `span AS (SELECT MAX(date) AS hi, (MAX(date) - 364) AS lo FROM nlex_traffic_volume)`;

// [DEV-01] Get Volumes and ADT from Database
export async function getTrafficVolumesFromDb(direction?: string) {
  if (!db) return null;
  try {
    // Average volume per minute over the last 30 days, per plaza+direction.
    const params: string[] = [];
    let directionFilter = "";
    if (direction) {
      params.push(direction);
      directionFilter = ` AND t.direction = $${params.length}`;
    }

    const { rows } = await db.query(
      `WITH span AS (SELECT MAX(date) AS hi, (MAX(date) - 29) AS lo FROM nlex_traffic_volume)
       SELECT t.toll_plaza AS "segmentId",
              t.direction AS "direction",
              ROUND(AVG(${DAY_TOTAL}) / 1440.0)::int AS "volumePerMin"
       FROM nlex_traffic_volume t, span
       WHERE t.type = 'Entries' AND t.vehicle_class = 'Total'
         AND t.date BETWEEN span.lo AND span.hi${directionFilter}
       GROUP BY 1, 2 ORDER BY 1, 2`,
      params
    );
    return rows;
  } catch (error) {
    console.error("Database query failed for traffic volumes:", error);
    return null;
  }
}

// [DEV-02] Get Directional Flow from Database
export async function getDirectionalFlowFromDb() {
  if (!db) return null;
  try {
    const { rows } = await db.query(
      `WITH ${ADT_SPAN}
       SELECT direction,
              ROUND(SUM(${DAY_TOTAL})::numeric / NULLIF(COUNT(DISTINCT date), 0))::bigint AS total
       FROM nlex_traffic_volume, span
       WHERE type = 'Entries' AND vehicle_class = 'Total'
         AND date BETWEEN span.lo AND span.hi
       GROUP BY direction ORDER BY direction`
    );
    return rows;
  } catch (error) {
    console.error("Database query failed for directional flow:", error);
    return null;
  }
}

// [DEV-03] Get Vehicle Class Distribution from Database
export async function getVehicleClassDistributionFromDb() {
  if (!db) return null;
  try {
    // class_type must come back as a number — the controller matches it with ===
    const { rows } = await db.query(
      `WITH ${ADT_SPAN}
       SELECT RIGHT(vehicle_class, 1)::int AS class_type,
              ROUND(SUM(${DAY_TOTAL})::numeric / NULLIF(COUNT(DISTINCT date), 0))::bigint AS count
       FROM nlex_traffic_volume, span
       WHERE type = 'Entries' AND vehicle_class IN ('Class 1', 'Class 2', 'Class 3')
         AND date BETWEEN span.lo AND span.hi
       GROUP BY 1 ORDER BY 1`
    );
    return rows;
  } catch (error) {
    console.error("Database query failed for vehicle classes:", error);
    return null;
  }
}

// [ML-01] Get Predictive Volume (All Models) from Database
/**
 * True size of each split, counted over the WHOLE table.
 *
 * The chart trims history to the selected range (3 mo / 12 mo), so the blue
 * "Past" band can be drawing 89 of 1,922 training days while still being
 * labelled "Past" — which makes the 80/20 split look wrong on screen when it is
 * actually correct. These counts come from the unwindowed table so the legend
 * can state what was trained on versus what is currently visible.
 *
 * Percentages are over train+holdout only. Future days are projections with no
 * actuals, so including them would understate the holdout share.
 */
export async function getSplitSummary(split: SplitLabel = DEFAULT_SPLIT) {
  if (!db) return null;
  try {
    const { rows } = await db.query(`
      SELECT
        COUNT(DISTINCT forecast_date) FILTER (WHERE NOT is_holdout AND NOT is_future)::int AS train_days,
        COUNT(DISTINCT forecast_date) FILTER (WHERE is_holdout)::int AS holdout_days,
        COUNT(DISTINCT forecast_date) FILTER (WHERE is_future)::int AS future_days,
        MIN(forecast_date) FILTER (WHERE NOT is_holdout AND NOT is_future)::text AS train_start,
        MAX(forecast_date) FILTER (WHERE NOT is_holdout AND NOT is_future)::text AS train_end,
        MIN(forecast_date) FILTER (WHERE is_holdout)::text AS holdout_start
      FROM gold.ml_predictive_volume
      WHERE split_label = $1
    `, [split]);
    const r = rows[0];
    if (!r) return null;
    const scored = Number(r.train_days) + Number(r.holdout_days);
    const pct = (n: number) => (scored ? Number(((n / scored) * 100).toFixed(2)) : null);
    return {
      trainDays: Number(r.train_days),
      holdoutDays: Number(r.holdout_days),
      futureDays: Number(r.future_days),
      trainStart: r.train_start,
      trainEnd: r.train_end,
      holdoutStart: r.holdout_start,
      trainPct: pct(Number(r.train_days)),
      holdoutPct: pct(Number(r.holdout_days)),
    };
  } catch (error) {
    console.error("Failed to fetch split summary:", error);
    return null;
  }
}

/**
 * Chronological split arm. The manuscript (p86) commits to evaluating BOTH an
 * 80/20 and a 90/10 split and choosing empirically, so both are stored and the
 * dashboard can toggle between them. 80/20 is the default: its 294-day scored
 * window spans Mar-Dec, while 90/10's 140 days cover only Aug-Dec — one season,
 * which fails the manuscript's own "sufficiently diverse time frame" condition.
 *
 * gold.ml_predictive_volume and gold.ml_model_metrics hold BOTH arms, so every
 * query against them must filter on split_label or the two mix.
 */
export type SplitLabel = "80_20" | "90_10";
export const DEFAULT_SPLIT: SplitLabel = "80_20";

export type ForecastWindow = { months?: "3" | "12" | "all"; from?: string; to?: string; split?: SplitLabel };

/**
 * The rain and temperature RECORDED on each day, corridor-wide: the weather points averaged each hour (one per
 * coordinate: three points carry two spellings from 21 to 31 Oct 2026), rain summed and temperature averaged over the
 * Manila day. The incident chart's bars are computed the same way, so the two charts show the same rain for the same
 * day (5 Nov 2026). Before, the traffic chart drew the stored weather_rainfall, which on future rows was day-of-year
 * climatology (the normal rain for the date), while the incident chart drew what fell.
 */
async function recordedDailyWeather(from: string, to: string): Promise<Map<string, { rain: number; temp: number | null }>> {
  const out = new Map<string, { rain: number; temp: number | null }>();
  if (!db) return out;
  const { rows } = await db.query(
    `WITH pts AS (
       SELECT timestamp_utc, round(latitude::numeric, 3) la, round(longitude::numeric, 3) lo,
              AVG(rainfall) r, AVG(temperature) t
       FROM public.hourly_weather
       WHERE ((timestamp_utc AT TIME ZONE 'UTC') + interval '8 hours')::date BETWEEN $1::date AND $2::date
       GROUP BY 1, 2, 3),
     hourly AS (SELECT timestamp_utc, AVG(r) r, AVG(t) t FROM pts GROUP BY 1)
     SELECT ((timestamp_utc AT TIME ZONE 'UTC') + interval '8 hours')::date::text AS d, SUM(r)::float AS rain, AVG(t)::float AS temp
     FROM hourly GROUP BY 1`,
    [from, to],
  );
  for (const r of rows as { d: string; rain: number; temp: number | null }[]) out.set(r.d, { rain: Number(r.rain), temp: r.temp == null ? null : Number(r.temp) });
  return out;
}

/** The rows with each day's weather set to what was recorded (see recordedDailyWeather). A future day with nothing
 *  recorded keeps the stored value, which is a real weather forecast where one covered the day and NULL otherwise. */
async function withRecordedWeather<T extends { date: unknown; weather_rainfall: unknown; weather_temp: unknown }>(rows: T[]): Promise<T[]> {
  if (rows.length === 0) return rows;
  /* node-postgres returns a DATE as local midnight, so the calendar day is in the LOCAL parts. toISOString() read the
     UTC day, which in Manila (UTC+8) is the day before: every day was drawn with the previous day's rain and
     temperature (17 Nov 2026). */
  const iso = (v: unknown) =>
    v instanceof Date
      ? `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, "0")}-${String(v.getDate()).padStart(2, "0")}`
      : String(v).slice(0, 10);
  try {
    const rec = await recordedDailyWeather(iso(rows[0].date), iso(rows[rows.length - 1].date));
    return rows.map((r) => {
      const w = rec.get(iso(r.date));
      return w ? { ...r, weather_rainfall: w.rain, weather_temp: w.temp } : r;
    });
  } catch (error) {
    console.error("Failed to read recorded weather for the volume chart:", error);
    return rows;
  }
}

export async function getMLPredictiveVolume(window: ForecastWindow = {}) {
  const split: SplitLabel = window.split ?? DEFAULT_SPLIT;
  if (!db) return null;
  // weather_* drive the rainfall bars; the _nw columns are the weather-free twins
  // the Weather toggle switches to. Without them the toggle changes nothing.
  const cols = `forecast_date as "date", actual_volume, pred_lstm, pred_prophet, pred_xgboost, pred_holtwinters, pred_sarimax, pred_holts_linear, is_holdout, is_future, weather_rainfall, weather_temp, pred_prophet_nw, pred_sarimax_nw, pred_lstm_nw`;
  try {
    // An explicit from/to wins; otherwise months trims back from the newest
    // forecast date the table holds.
    if (window.from && window.to) {
      const { rows } = await db.query(
        `SELECT ${cols} FROM gold.ml_predictive_volume
         WHERE split_label = $3 AND forecast_date BETWEEN $1::date AND $2::date
         ORDER BY forecast_date ASC`,
        [window.from, window.to, split]
      );
      return withRecordedWeather(rows);
    }

    if (window.months && window.months !== "all") {
      // The range control trims HISTORY ONLY. The scored window is fixed by the
      // evaluation run, so clipping it would put a partial validation period on
      // screen beneath a metrics table computed over all of it.
      //
      // Anchoring on MAX(forecast_date) truncates badly here: that row sits in the
      // projected FUTURE, and the 80/20 split makes the holdout ~16 months long, so
      // every preset shorter than that ate the entire history — "12 mo" returned
      // 0 past rows. Anchoring on the holdout START keeps it whole.
      const { rows } = await db.query(
        `SELECT ${cols} FROM gold.ml_predictive_volume
         WHERE split_label = $2
           AND (is_holdout OR is_future
                OR forecast_date >= (
                     SELECT MIN(forecast_date) FROM gold.ml_predictive_volume
                     WHERE is_holdout AND split_label = $2
                   ) - ($1::int * interval '1 month'))
         ORDER BY forecast_date ASC`,
        [Number(window.months), split]
      );
      return withRecordedWeather(rows);
    }

    const { rows } = await db.query(
      `SELECT ${cols} FROM gold.ml_predictive_volume WHERE split_label = $1 ORDER BY forecast_date ASC`, [split]);
    return withRecordedWeather(rows);
  } catch (error) {
    console.error("Failed to fetch ML volume:", error);
    return null;
  }
}

// [ML-02] Get Predictive Congestion (XGBoost) from Database
export async function getMLPredictiveCongestion() {
  if (!db) return null;
  try {
    // The exit's km joins in so the card can order segments south to north --
    // congestion propagates between NEIGHBOURS, so a wrong row order hides the
    // only pattern worth seeing. It is the MEASURED km from the official exit
    // list (lib/km-post.ts), the same position every other page uses; the
    // page prints it as the official post. It used to come from
    // gold.exit_km_post, whose hand-entered values disagree with the road and
    // with the rest of the system. `kmEstimated` stays for the card's sake
    // and is always false now: every exit has an official post.
    // Prefer the table only this pipeline writes; see forecast-source.
    const src = await forecastTable(db);

    /* What a jam at this exit and hour typically looks like, so the card can
       describe a predicted jam the way the live map describes a real one. See
       jam-profile.ts; the forecast map uses the same lookup. */
    const withProfile = await jamProfileAvailable(db);
    const jp = jamProfileSql();
    // Volume reads jt (the target hour), which the jam-profile join defines.
    const vp = withProfile ? await volumeProfileSql(db) : { cols: "", join: "" };
    const jamCols = withProfile ? jp.cols + vp.cols : "";
    const jamJoin = withProfile ? jp.join + "\n" + vp.join : "";

    const { rows } = await db.query(`
      SELECT c.segment_name AS "segment", c.hours_ahead AS "hours",
             c.congestion_state AS "state", c.probability,
             -- The whole probability vector, not only the winner's: the card
             -- shows a chance of congestion (heavy or severe) per cell, the
             -- way a weather strip shows a chance of rain.
             c.p_low::float AS "pLow", c.p_med::float AS "pMed", c.p_high::float AS "pHigh",
             -- The clock time each horizon refers to. "+1h" alone is a label
             -- with no referent; the reader cannot tell what it counts from.
             --
             -- Returned as TEXT, not a timestamp: base_ts is a naive column
             -- holding Manila wall-clock, and the driver was casting it to a
             -- Date, which serialised 09:00 as "01:00Z". Any client that then
             -- formatted it in a non-Manila zone would show the wrong hour.
             to_char(c.base_ts, 'YYYY-MM-DD HH24:MI') AS "baseTs",
             k.measured AS "km", false AS "kmEstimated"
             ${jamCols}
      FROM ${src} c
      LEFT JOIN ${exitKmValuesSql().replace(" AS exit_km(", " AS k(")} ON k.key = ${kmKeySql("c.segment_name")}
      ${jamJoin}
      ORDER BY k.measured NULLS LAST, c.segment_name ASC, c.hours_ahead ASC`);
    return rows;
  } catch (error) {
    console.error("Failed to fetch ML congestion:", error);
    return null;
  }
}

/**
 * Accepted congestion model and its measured accuracy.
 *
 * The panel hardcoded "XGBoost" while the accepted model was GRU, so the label
 * and the data described different models. Reading it from the metrics table
 * means a future retrain cannot leave the caption stale again.
 */
export async function getCongestionModel() {
  if (!db) return null;
  try {
    const { rows } = await db.query(`
      SELECT model_name, r2::float AS accuracy, accepted, rejected_reason, updated_at
      FROM gold.ml_model_metrics
      WHERE target = 'Congestion' AND rank IS NOT NULL
      -- Rank 1 is the model the map serves (the trainer's champion rule), which since 2026-10-25 need not be
      -- the most accurate; the other readers of this table already order by rank.
      ORDER BY accepted DESC, rank NULLS LAST, r2 DESC NULLS LAST
      LIMIT 1`);
    if (!rows[0]) return null;
    const base = await db.query(`
      SELECT model_name, r2::float AS accuracy FROM gold.ml_model_metrics
      WHERE target = 'Congestion' AND rank IS NULL
      ORDER BY r2 DESC NULLS LAST LIMIT 1`);
    return {
      model: rows[0].model_name,
      accuracy: rows[0].accuracy,
      accepted: Boolean(rows[0].accepted),
      rejectedReason: rows[0].rejected_reason ?? null,
      baseline: base.rows[0] ? { model: base.rows[0].model_name, accuracy: base.rows[0].accuracy } : null,
      updatedAt: rows[0].updated_at,
    };
  } catch (error) {
    console.error("Failed to fetch congestion model:", error);
    return null;
  }
}

// [ML-03] Get Event Surge Forecast (Prophet) from Database
//
// The forecast table only carries the handful of exits the model flagged. The
// corridor has many more, and "which exits are NOT affected" is just as
// operationally useful, so every plaza with real traffic is returned and the
// forecast is left-joined onto it.
//
// Baselines come from observed volume for every exit — the forecast table's own
// baseline_volume does not reconcile with the warehouse (see README note), so
// the model's *uplift ratio* is applied to the observed baseline instead. That
// keeps one honest scale across the whole chart.
export async function getMLEventSurge(eventDate?: string) {
  if (!db) return null;
  try {
    // Event forecast, 11 Nov 2026 (EVALUATION_PROTOCOL.md section 9; published by
    // smartflow_scripts/3_training_testing/events/train_event_effect.py from verified show nights only):
    //   event day = normal day x the tested multiplier, at the exits near the venue.
    // Normal day = the exit's median on the same weekday over the last 8 REAL weeks (to 24 May 2026; non-event,
    // non-holiday days), times its holiday factor on a public holiday (gold.ml_event_normal). This replaced the
    // 2022-2026 weekday x month median, which the far-date test scored 13.3% against 9.0% for the trailing normal.
    // The venue decides which exits: Arena / Stadium nights the Bulacan group (km 20-39), Clark nights Dau's.
    if (eventDate) {
      const { rows } = await db.query(`
        WITH target AS (
          SELECT $1::date AS d, EXTRACT(DOW FROM $1::date)::int AS dow,
                 EXISTS (SELECT 1 FROM public.ph_holidays WHERE date_day::date = $1::date) AS is_hol,
                 CASE WHEN (SELECT venue FROM silver.arena_events_verified WHERE show_date = $1::date
                            AND status IN ('held', 'scheduled') ORDER BY venue LIMIT 1) = 'Clark Global City'
                      THEN 'clark' ELSE 'bulacan' END AS grp
        )
        SELECT f.exit_name AS "exit", f.event_name AS "event",
               ROUND(n.normal * CASE WHEN t.is_hol THEN COALESCE(f.holiday_factor, 1) ELSE 1 END)::int AS baseline,
               ROUND(n.normal * CASE WHEN t.is_hol THEN COALESCE(f.holiday_factor, 1) ELSE 1 END
                     * COALESCE(dd.multiplier, f.uplift))::int AS surge,
               ROUND(COALESCE(dd.multiplier, f.uplift), 4) AS "uplift",
               ROUND(COALESCE(dd.mult_lo, f.uplift_lo), 4) AS "upliftLo",
               ROUND(COALESCE(dd.mult_hi, f.uplift_hi), 4) AS "upliftHi",
               f.n_events AS "nEvents", f.material, f.method, f.anchor_exit AS "anchorExit",
               f.first_event::text AS "firstEvent", f.last_event::text AS "lastEvent", t.d::text AS "targetDate",
               f.baseline_volume AS "modelBaseline", f.surge_volume AS "modelSurge", t.grp AS "venueGroup"
        FROM target t
        JOIN gold.ml_event_surge_forecast f ON f.venue_group = t.grp
        JOIN gold.ml_event_normal n ON n.exit_name = f.exit_name AND n.dow = t.dow
        -- The champion's own forecast for this verified night, when it has one (a tree model forecasts each night).
        LEFT JOIN gold.ml_event_forecast_dated dd
               ON dd.event_date = t.d AND dd.exit_name = f.exit_name AND dd.venue_group = t.grp
        ORDER BY n.normal DESC`, [eventDate]);
      return rows;
    }

    // Without a date: what an Arena / Stadium night does on a typical day (the exit's normal averaged over the
    // weekdays), with the same tested multiplier.
    const { rows } = await db.query(`
      SELECT f.exit_name AS "exit", f.event_name AS "event", f.baseline_volume AS "baseline",
             f.surge_volume AS "surge", ROUND(f.uplift, 4) AS "uplift", ROUND(f.uplift_lo, 4) AS "upliftLo",
             ROUND(f.uplift_hi, 4) AS "upliftHi", f.n_events AS "nEvents", f.material, f.method,
             f.anchor_exit AS "anchorExit", f.first_event::text AS "firstEvent", f.last_event::text AS "lastEvent",
             f.baseline_volume AS "modelBaseline", f.surge_volume AS "modelSurge", f.venue_group AS "venueGroup"
      FROM gold.ml_event_surge_forecast f
      WHERE f.venue_group = 'bulacan' AND f.baseline_volume > 0
      ORDER BY f.baseline_volume DESC`);
    return rows;
  } catch (error) {
    console.error("Failed to fetch ML event surge:", error);
    return null;
  }
}

// [ML-03b] Dated surge forecast for the NEXT Arena events.
//
// getMLEventSurge(eventDate) above already turns the measured uplift into a
// forecast for one named date. Its comment says nothing in the warehouse knows
// when the next event is; public.philippine_arena_events now does -- the
// schedule runs into 2027 -- so this enumerates the upcoming event days and
// runs that same construction for each in one query.
//
// Baseline is built exactly as the single-date path builds it: the median of
// each exit's daily total on the same weekday in the same month, so a Saturday
// concert in November is measured against November Saturdays. The two paths
// must agree or the Prescriptive tab would forecast a different surge from the
// Predictive tab for the same date.
//
// One row per event DAY. The source repeats multi-day runs as both a range row
// ("November 7–8, 2026") and single-day rows, so days are collapsed on
// start_date; the shortest title is kept. is_derived marks recurring events the
// ETL inferred (New Year Countdown) rather than announced dates.
export type UpcomingEventExit = {
  exit: string; baseline: number; surge: number; surgeLo: number; surgeHi: number;
  uplift: number; nEvents: number;
};
export type UpcomingEvent = {
  date: string; title: string; isDerived: boolean; capacity: number | null;
  venue: string | null;
  /** True when the night is in the verified calendar (a public source confirms it); false for a newly scraped
   *  listing nobody has checked yet. */
  verified: boolean;
  sourceUrl: string | null;
  exits: UpcomingEventExit[];
};

// Upcoming event nights (11 Nov 2026): the verified calendar's scheduled nights (silver.arena_events_verified, each
// with a public source), plus any newly scraped future listing the verified calendar does not cover yet, marked
// unverified. A scraped date the verified calendar has checked and found postponed, cancelled or not real is left
// out. The scraped table's inferred recurring rows (is_derived) are never listed: checking them found most were
// wrong. Each night: normal day (gold.ml_event_normal, holiday-adjusted) x the tested multiplier of its venue group.
export async function getUpcomingEventSurge(limit = 60): Promise<UpcomingEvent[] | null> {
  if (!db) return null;
  try {
    const { rows } = await db.query(
      `WITH today AS (SELECT (now() AT TIME ZONE 'Asia/Manila')::date AS d),
       checked AS (SELECT DISTINCT show_date AS d FROM silver.arena_events_verified WHERE show_date IS NOT NULL),
       ver AS (
         SELECT v.show_date AS d,
                (array_agg(COALESCE(NULLIF(v.event_title, ''), v.act) ORDER BY v.act))[1] AS title,
                (array_agg(v.venue ORDER BY v.venue))[1] AS venue,
                (array_agg(v.date_source_url ORDER BY v.venue))[1] AS source_url,
                true AS verified
         FROM silver.arena_events_verified v, today
         WHERE v.status = 'scheduled' AND v.show_date >= today.d
         GROUP BY v.show_date
       ),
       scraped AS (
         SELECT e.start_date AS d, (array_agg(e.title ORDER BY length(e.title), e.title))[1] AS title,
                (array_agg(e.venue ORDER BY e.venue NULLS LAST))[1] AS venue, NULL::text AS source_url,
                false AS verified
         FROM philippine_arena_events e, today
         WHERE e.start_date >= today.d AND NOT COALESCE(e.is_derived, false)
           AND e.start_date NOT IN (SELECT d FROM checked)
         GROUP BY e.start_date
       ),
       up AS (
         SELECT *, CASE WHEN venue = 'Clark Global City' THEN 'clark' ELSE 'bulacan' END AS grp,
                EXTRACT(DOW FROM d)::int AS dow,
                EXISTS (SELECT 1 FROM public.ph_holidays h WHERE h.date_day::date = u.d) AS is_hol
         FROM (SELECT * FROM ver UNION ALL SELECT * FROM scraped) u
         ORDER BY d LIMIT $1
       )
       SELECT u.d::text AS date, u.title, u.venue, u.verified, u.source_url AS "sourceUrl",
              f.exit_name AS exit,
              ROUND(n.normal * CASE WHEN u.is_hol THEN COALESCE(f.holiday_factor, 1) ELSE 1 END)::int AS baseline,
              ROUND(n.normal * CASE WHEN u.is_hol THEN COALESCE(f.holiday_factor, 1) ELSE 1 END
                    * COALESCE(dd.multiplier, f.uplift))::int AS surge,
              ROUND(n.normal * CASE WHEN u.is_hol THEN COALESCE(f.holiday_factor, 1) ELSE 1 END
                    * COALESCE(dd.mult_lo, f.uplift_lo))::int AS "surgeLo",
              ROUND(n.normal * CASE WHEN u.is_hol THEN COALESCE(f.holiday_factor, 1) ELSE 1 END
                    * COALESCE(dd.mult_hi, f.uplift_hi))::int AS "surgeHi",
              ROUND(COALESCE(dd.multiplier, f.uplift), 4)::float AS uplift, f.n_events AS "nEvents"
       FROM up u
       JOIN gold.ml_event_surge_forecast f ON f.venue_group = u.grp AND f.material
       JOIN gold.ml_event_normal n ON n.exit_name = f.exit_name AND n.dow = u.dow
       -- The champion's own forecast for this verified night (tree models forecast each night from its venue, day,
       -- act and format); an unverified listing has none and takes the exit's typical multiplier.
       LEFT JOIN gold.ml_event_forecast_dated dd
              ON dd.event_date = u.d AND dd.exit_name = f.exit_name AND dd.venue_group = u.grp
       ORDER BY u.d, (n.normal * (COALESCE(dd.multiplier, f.uplift) - 1)) DESC`,
      [limit],
    );

    const canon = await getEventCanon();
    const byDate = new Map<string, UpcomingEvent>();
    for (const r of rows) {
      const ev: UpcomingEvent = byDate.get(r.date) ?? {
        date: r.date, title: standardizeEventTitle(r.title, canon), isDerived: false, capacity: null, venue: r.venue ?? null,
        verified: !!r.verified, sourceUrl: r.sourceUrl ?? null, exits: [],
      };
      ev.exits.push({
        exit: r.exit, baseline: Number(r.baseline), surge: Number(r.surge),
        surgeLo: Number(r.surgeLo), surgeHi: Number(r.surgeHi),
        uplift: Number(r.uplift), nEvents: Number(r.nEvents),
      });
      byDate.set(r.date, ev);
    }
    return [...byDate.values()];
  } catch (error) {
    console.error("Failed to fetch upcoming event surge:", error);
    return null;
  }
}

// [ML-04] Hourly breakdown for one forecast day — powers the click-to-drill-down
// on the predictive volume chart.
//
// Actuals come straight from nlex_traffic_volume when that date has been
// observed. Future days have no hourly ground truth and the models only predict
// a daily total, so the predicted curve is that total redistributed over the
// station's typical shape for the same weekday (the 90 days of history before
// the date, or the last 90 recorded days for a date past the record).
export type HourlyForecastPoint = {
  hour: number;
  actual: number | null;
  predicted: number | null;
  /** Mean across the corridor's weather stations for that Manila hour. */
  rainfall: number | null;
  temperature: number | null;
};
export type HourlyForecastResult = {
  date: string;
  weekday: string;
  isFuture: boolean;
  dayActual: number | null;
  dayPredicted: number | null;
  profileSource: "observed" | "weekday-profile" | null;
  weather: "all" | "dry" | "wet";
  observedHours: number;
  hours: HourlyForecastPoint[];
};

const MODEL_COLUMN: Record<string, string> = {
  LSTM: "pred_lstm",
  Prophet: "pred_prophet",
  XGBoost: "pred_xgboost",
  HoltWinters: "pred_holtwinters",
  SARIMAX: "pred_sarimax",
  HoltsLinear: "pred_holts_linear",
  // The names gold.ml_model_metrics uses, which the AI Sandbox reads its champion from. Unknown names
  // fall back to LSTM below, so a champion missing here would be silently answered with the wrong model.
  Holts_Linear: "pred_holts_linear",
  Prophet_nw: "pred_prophet_nw",
  SARIMAX_nw: "pred_sarimax_nw",
  LSTM_nw: "pred_lstm_nw",
};

export async function getMLPredictiveVolumeHourly(
  date: string,
  model = "LSTM",
  weather: "all" | "dry" | "wet" = "all",
  split: SplitLabel = DEFAULT_SPLIT
): Promise<HourlyForecastResult | null> {
  if (!db) return null;
  const column = MODEL_COLUMN[model] ?? MODEL_COLUMN.LSTM;

  // Weather narrows the observed hours to those recorded as wet (or dry). The
  // ML models carry no weather dimension, so it never touches the day totals.
  const wetFilter = weather === "all" ? null : weather === "wet";
  const WX_CTE = `wx AS (
    SELECT ((timestamp_utc AT TIME ZONE 'UTC') + interval '8 hours')::date AS d,
           EXTRACT(hour FROM timestamp_utc + interval '8 hours')::int AS h,
           AVG(rainfall) > 0.3 AS wet
    FROM hourly_weather
    WHERE ((timestamp_utc AT TIME ZONE 'UTC') + interval '8 hours')::date = $1::date
    GROUP BY 1, 2
  )`;

  try {
    const [dayRes, actualRes, profileRes, weatherRes] = await Promise.all([
      // The day's totals as the models see them
      db.query(
        `SELECT forecast_date::text AS date, actual_volume, ${column} AS predicted, is_future
         FROM gold.ml_predictive_volume WHERE forecast_date = $1::date AND split_label = $2`,
        [date, split]
      ),
      // Observed hourly totals, if this date has been recorded. Entries and the
      // 'Total' class only: the table also carries per-class rows and exit
      // records, and summing everything gave bars adding to twice the day.
      wetFilter === null
        ? db.query(
            `SELECT u.hr - 1 AS hour, COALESCE(SUM(u.v), 0)::bigint AS v
             FROM nlex_traffic_volume t,
                  LATERAL unnest(${HOUR_ARRAY}) WITH ORDINALITY AS u(v, hr)
             WHERE t.date = $1::date AND t.type = 'Entries' AND t.vehicle_class = 'Total'
             GROUP BY 1 ORDER BY 1`,
            [date]
          )
        : db.query(
            // The comma-join to LATERAL has to be isolated in its own CTE —
            // a JOIN in the same FROM cannot reference `t` across it.
            `WITH ${WX_CTE},
             hv AS (
               SELECT t.date AS d, u.hr - 1 AS hour, u.v AS v
               FROM nlex_traffic_volume t,
                    LATERAL unnest(${HOUR_ARRAY}) WITH ORDINALITY AS u(v, hr)
               WHERE t.date = $1::date AND t.type = 'Entries' AND t.vehicle_class = 'Total'
             )
             SELECT hv.hour, COALESCE(SUM(hv.v), 0)::bigint AS v
             FROM hv JOIN wx w ON w.d = hv.d AND w.h = hv.hour
             WHERE w.wet = $2
             GROUP BY 1 ORDER BY 1`,
            [date, wetFilter]
          ),
      // Typical share of the day carried by each hour, same weekday, recent history: the 90 days before the date, or,
      // for a day past the end of the record, the last 90 recorded days. Anchored on the date alone, the last forecast
      // days (August 2026) had no recorded day in their window, since the record ends 24 May 2026, and showed no
      // hourly forecast at all (17 Nov 2026).
      db.query(
        `WITH anchor AS (
           SELECT LEAST($1::date, (SELECT MAX(date) FROM nlex_traffic_volume) + 1) AS a
         ), hv AS (
           SELECT t.date, u.hr - 1 AS hour, u.v
           FROM nlex_traffic_volume t,
                LATERAL unnest(${HOUR_ARRAY}) WITH ORDINALITY AS u(v, hr)
           WHERE t.type = 'Entries' AND t.vehicle_class = 'Total'
             AND EXTRACT(dow FROM t.date) = EXTRACT(dow FROM $1::date)
             AND t.date < (SELECT a FROM anchor)
             AND t.date >= (SELECT a FROM anchor) - interval '90 days'
         )
         SELECT hour, AVG(v)::float AS v FROM hv GROUP BY 1 ORDER BY 1`,
        [date]
      ),
      // Per-hour weather for this day. AVERAGED across the 21 stations, never
      // summed: summing is the bug that inflated corridor rainfall ~20x
      // elsewhere in this file. Hours the stations did not report stay null so
      // the chart can leave a gap rather than draw a dry hour.
      db.query(
        `SELECT EXTRACT(hour FROM timestamp_utc + interval '8 hours')::int AS hour,
                AVG(rainfall)::float AS rainfall,
                AVG(temperature)::float AS temperature
         FROM public.hourly_weather
         WHERE ((timestamp_utc AT TIME ZONE 'UTC') + interval '8 hours')::date = $1::date
         GROUP BY 1 ORDER BY 1`,
        [date]
      ),
    ]);

    const day = dayRes.rows[0] as
      | { date: string; actual_volume: number | null; predicted: number | null; is_future: boolean }
      | undefined;
    if (!day) return null;

    const actualByHour = new Map<number, number>(
      actualRes.rows.map((r: { hour: number; v: string }) => [Number(r.hour), Number(r.v)])
    );
    const weatherByHour = new Map<number, { rainfall: number | null; temperature: number | null }>(
      weatherRes.rows.map((r: { hour: number; rainfall: number | null; temperature: number | null }) => [
        Number(r.hour),
        { rainfall: r.rainfall == null ? null : Number(r.rainfall), temperature: r.temperature == null ? null : Number(r.temperature) },
      ])
    );
    const profile = profileRes.rows.map((r: { hour: number; v: number }) => Number(r.v));
    const profileTotal = profile.reduce((s, v) => s + v, 0);

    const dayPredicted = day.predicted != null ? Number(day.predicted) : null;
    const hasActualHours = actualByHour.size > 0;
    const canShapePrediction = dayPredicted != null && profileTotal > 0 && profile.length === 24;

    const hours: HourlyForecastPoint[] = Array.from({ length: 24 }, (_, h) => ({
      hour: h,
      // With a weather filter on, hours that don't match are absent rather
      // than zero — a zero bar would read as "no traffic".
      actual: !hasActualHours ? null : wetFilter === null ? actualByHour.get(h) ?? 0 : actualByHour.get(h) ?? null,
      predicted: canShapePrediction ? Math.round((profile[h] / profileTotal) * dayPredicted) : null,
      rainfall: weatherByHour.get(h)?.rainfall ?? null,
      temperature: weatherByHour.get(h)?.temperature ?? null,
    }));

    return {
      date: day.date,
      weekday: new Date(`${day.date}T00:00:00`).toLocaleDateString("en-US", { weekday: "long" }),
      isFuture: Boolean(day.is_future),
      dayActual: day.actual_volume != null ? Number(day.actual_volume) : null,
      dayPredicted,
      profileSource: hasActualHours ? "observed" : canShapePrediction ? "weekday-profile" : null,
      weather,
      observedHours: actualByHour.size,
      hours,
    };
  } catch (error) {
    console.error("Failed to fetch hourly ML volume:", error);
    return null;
  }
}

/**
 * Model evaluation metrics for the predictive volume dashboard.
 *
 * These come from gold.ml_model_metrics, written by the training pipeline, so
 * the table always reflects the most recent run. The dashboard previously
 * carried these figures as hardcoded strings, which had drifted badly out of
 * step with the pipeline: it presented LSTM as the rank-1 accepted model with
 * R2 0.9911 while the table records LSTM as rank 4, REJECTED, with R2 -0.0611,
 * and the actual rank-1 model as Holt-Winters. Serving them from the database
 * keeps the reported champion honest after every retrain.
 */
export type MLModelMetric = {
  model: string;
  model_name: string;
  rank: number | null;
  accepted: boolean;
  rmse: number | null;
  mae: number | null;
  mse: number | null;
  wmape: number | null;
  r2: number | null;
  mase: number | null;
  mape: number | null;
  smape: number | null;
  rmsse: number | null;
  adjusted_r2: number | null;
  train_r2: number | null;
  val_r2: number | null;
  gap: number | null;
  uses_weather: boolean | null;
  aic: number | null;
  bic: number | null;
  diagnosis: string | null;
  rejectedReason: string | null;
  rejected_reason: string | null;
  updatedAt: string | null;
};

/* The seasonal naive's own MASE on the scored days: the acceptance bar the trainer applies since 20 Oct 2026
   (retrain_honest.py), and the one the label and narrative must use. The naive is not stored as a row, but the
   trainer writes it into every rejection ("MASE 1.568 >= the seasonal naive's 1.555 on the same days"); null when
   no model was rejected on MASE, and the dashboard then falls back to the plain MASE-below-1 reading. */
export function naiveMaseFrom(rows: Pick<MLModelMetric, "rejected_reason">[] | null): number | null {
  for (const r of rows ?? []) {
    const m = r.rejected_reason?.match(/seasonal naive's (\d+(?:\.\d+)?)/);
    if (m) return Number(m[1]);
  }
  return null;
}

export async function getMLModelMetrics(split: SplitLabel = DEFAULT_SPLIT): Promise<MLModelMetric[] | null> {
  if (!db) return null;
  try {
    const { rows } = await db.query(
      // MASE is the acceptance criterion (< 1.0 beats the seasonal-naive
      // benchmark), so dropping it left the dashboard unable to show WHY a model
      // was rejected. AIC/BIC and the weather flag drive the comparison panels.
      `SELECT model_name, rank, accepted, rmse, mae, mse, wmape, r2, mase,
              mape, smape, rmsse, adjusted_r2, train_r2, val_r2, gap,
              uses_weather, aic, bic, diagnosis, rejected_reason, updated_at
       FROM gold.ml_model_metrics
       -- Scoped to the volume target. gold.ml_model_metrics is shared: the
       -- congestion classifier writes target='Congestion' rows whose r2 column
       -- holds an ACCURACY, not an R-squared. Unfiltered, those leaked into the
       -- volume panel and an accepted congestion model outranked the volume
       -- champion.
       WHERE target = 'Total Traffic' AND split_label = $1
       ORDER BY rank NULLS LAST, model_name`, [split]
    );
    const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
    return rows.map((r) => ({
      model: r.model_name,
      // Both spellings are emitted: the chart and narrative key off model_name,
      // while newer pages read `model`. Cheap insurance against another rename.
      model_name: r.model_name,
      rank: num(r.rank),
      accepted: Boolean(r.accepted),
      rmse: num(r.rmse),
      mae: num(r.mae),
      mse: num(r.mse),
      wmape: num(r.wmape),
      r2: num(r.r2),
      mase: num(r.mase),
      mape: num(r.mape),
      smape: num(r.smape),
      rmsse: num(r.rmsse),
      adjusted_r2: num(r.adjusted_r2),
      train_r2: num(r.train_r2),
      val_r2: num(r.val_r2),
      gap: num(r.gap),
      uses_weather: r.uses_weather === null ? null : Boolean(r.uses_weather),
      aic: num(r.aic),
      bic: num(r.bic),
      diagnosis: r.diagnosis ?? null,
      rejectedReason: r.rejected_reason ?? null,
      rejected_reason: r.rejected_reason ?? null,
      updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null,
    }));
  } catch (error) {
    console.error("Database query failed for ML model metrics:", error);
    return null;
  }
}


export type WeatherCorrelation = {
  variable: string;
  label: string;
  pearson: number | null;
  spearman: number | null;
  days: number;
};

export type WeatherEvidence = {
  correlations: WeatherCorrelation[];
  // The controlled experiment: same model, same protocol, weather in vs out.
  modelComparison: { model: string; withWeather: number | null; withoutWeather: number | null; deltaPts: number | null }[];
};

/**
 * Evidence for whether weather predicts traffic on this corridor.
 *
 * Correlations are computed live rather than stored, so they always describe the
 * data currently in the warehouse. Weather is aggregated the corrected way —
 * averaged across the 20 stations per hour, THEN summed/averaged over the day.
 * Summing across stations (the original bug) inflated rainfall ~20x.
 */
export async function getWeatherEvidenceFromDb(): Promise<WeatherEvidence | null> {
  if (!db) return null;
  try {
    const CTE = `
      WITH hourly AS (
        SELECT ((timestamp_utc AT TIME ZONE 'UTC') + interval '8 hours')::date AS ds, timestamp_utc AS hr,
               AVG(temperature) t, AVG(rainfall) r, AVG(wind_speed) w, AVG(humidity) h
        FROM public.hourly_weather GROUP BY 1, 2
      ), wx AS (
        SELECT ds, AVG(t) avg_temp, SUM(r) total_rain, AVG(w) avg_wind, AVG(h) avg_humidity
        FROM hourly GROUP BY ds
      ), joined AS (
        SELECT v.total_volume::float y, wx.*
        FROM gold.daily_traffic_volume_corrected v JOIN wx ON wx.ds = v.date
        WHERE v.total_volume > 0
      ), ranked AS (
        SELECT RANK() OVER (ORDER BY y) ry,
               RANK() OVER (ORDER BY total_rain)   r_rain,
               RANK() OVER (ORDER BY avg_wind)     r_wind,
               RANK() OVER (ORDER BY avg_temp)     r_temp,
               RANK() OVER (ORDER BY avg_humidity) r_hum
        FROM joined
      )`;
    const { rows } = await db.query(`${CTE}
      SELECT (SELECT COUNT(*) FROM joined)::int AS days,
             (SELECT CORR(y, total_rain)   FROM joined) AS p_rain,
             (SELECT CORR(y, avg_wind)     FROM joined) AS p_wind,
             (SELECT CORR(y, avg_temp)     FROM joined) AS p_temp,
             (SELECT CORR(y, avg_humidity) FROM joined) AS p_hum,
             (SELECT CORR(ry, r_rain) FROM ranked) AS s_rain,
             (SELECT CORR(ry, r_wind) FROM ranked) AS s_wind,
             (SELECT CORR(ry, r_temp) FROM ranked) AS s_temp,
             (SELECT CORR(ry, r_hum)  FROM ranked) AS s_hum`);
    const r = rows[0];
    const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
    const correlations: WeatherCorrelation[] = [
      { variable: "avg_humidity", label: "Humidity",    pearson: num(r.p_hum),  spearman: num(r.s_hum),  days: r.days },
      { variable: "total_rain",   label: "Rainfall",    pearson: num(r.p_rain), spearman: num(r.s_rain), days: r.days },
      { variable: "avg_wind",     label: "Wind speed",  pearson: num(r.p_wind), spearman: num(r.s_wind), days: r.days },
      { variable: "avg_temp",     label: "Temperature", pearson: num(r.p_temp), spearman: num(r.s_temp), days: r.days },
    ].sort((a, b) => Math.abs(b.pearson ?? 0) - Math.abs(a.pearson ?? 0));

    // Pair each weather model with its weather-free twin from the same run.
    const m = await db.query(
      `SELECT model_name, wmape FROM gold.ml_model_metrics WHERE target = 'Total Traffic' AND split_label = $1`, [DEFAULT_SPLIT]
    );
    const byName = new Map(m.rows.map((x) => [x.model_name, x.wmape === null ? null : Number(x.wmape)]));
    const modelComparison = ["Prophet", "SARIMAX", "LSTM"].map((name) => {
      const withW = byName.get(name) ?? null;
      const without = byName.get(`${name}_nw`) ?? null;
      return {
        model: name,
        withWeather: withW,
        withoutWeather: without,
        // positive => the weather version is better
        deltaPts: withW != null && without != null ? Number((without - withW).toFixed(3)) : null,
      };
    });
    return { correlations, modelComparison };
  } catch (error) {
    console.error("Database query failed for weather evidence:", error);
    return null;
  }
}


// ─── Corridor CO2 forecast ───────────────────────────────────────────────────

export type EmissionForecastPoint = {
  date: string;
  actual: number | null;
  predicted: number | null;      // the champion's forecast
  derived: number | null;        // volume forecast x CO2 per vehicle (train_emissions.py)
  gbr: number | null;
  polynomial: number | null;
  lstm: number | null;
  zone: "past" | "present" | "future";
};

export type EmissionForecast = {
  championModel: string | null;
  series: EmissionForecastPoint[];
  split: {
    trainDays: number; holdoutDays: number; futureDays: number;
    trainStart: string | null; trainEnd: string | null;
    holdoutStart: string | null; holdoutEnd: string | null;
    futureStart: string | null; futureEnd: string | null;
    trainPct: number | null;
    holdoutPct: number | null;
  };
  metrics: MLModelMetric[];
};

/**
 * The served CO2 forecast, in the same past/present/future shape the volume
 * panel uses so the two read alike.
 *
 * The actuals are NOT a separate series: they roll up from
 * gold.fact_emissions_hourly, which is derived from the same traffic table the
 * volume forecast is trained on. The two panels therefore cannot disagree
 * (verified to 0.0005 t/day).
 *
 * Horizon is 7 days here versus 14 for volume, per the modelling diagram, so
 * the two sets of error metrics are NOT directly comparable.
 */
export async function getEmissionForecast(months?: number): Promise<EmissionForecast | null> {
  if (!db) return null;
  try {
    // The champion is stamped on every row by the trainer, so the API never has
    // to re-derive "which model is being served" from the metrics ordering.
    const params: unknown[] = [];
    let where = "";
    if (months && months > 0) {
      // Windowing counts back from the last ACTUAL day, not from today, so the
      // future block is never cropped out by a short window.
      where = `WHERE forecast_date >= (
                 SELECT MAX(forecast_date) - ($1::int * INTERVAL '1 month')
                 FROM gold.ml_predictive_emissions WHERE actual_co2 IS NOT NULL)`;
      params.push(months);
    }
    const [seriesQ, splitQ, metricsQ] = await Promise.all([
      db.query(
        // pred_derived read through to_jsonb: present once train_emissions.py has run with the
        // derived candidate, and simply null before, rather than an error.
        `SELECT forecast_date::text AS d, actual_co2, pred_gbr, pred_polynomial,
                pred_lstm, to_jsonb(e) ->> 'pred_derived' AS pred_derived, champion_model, is_holdout, is_future
         FROM gold.ml_predictive_emissions e ${where} ORDER BY forecast_date ASC`, params),
      db.query(
        `SELECT COUNT(*) FILTER (WHERE NOT is_holdout AND NOT is_future)::int AS train_days,
                COUNT(*) FILTER (WHERE is_holdout)::int AS holdout_days,
                COUNT(*) FILTER (WHERE is_future)::int  AS future_days,
                MIN(forecast_date) FILTER (WHERE NOT is_holdout AND NOT is_future)::text AS train_start,
                MAX(forecast_date) FILTER (WHERE NOT is_holdout AND NOT is_future)::text AS train_end,
                MIN(forecast_date) FILTER (WHERE is_holdout)::text AS holdout_start,
                MAX(forecast_date) FILTER (WHERE is_holdout)::text  AS holdout_end,
                MIN(forecast_date) FILTER (WHERE is_future)::text   AS future_start,
                MAX(forecast_date) FILTER (WHERE is_future)::text   AS future_end
         FROM gold.ml_predictive_emissions`),
      db.query(
        // diagnosis carries the tie note: GBR is not bit-reproducible across
        // processes, so two models inside that jitter are co-champions and the
        // panel must not present one as the winner.
        `SELECT model_name, rank, accepted, rmse, mae, wmape, r2, mase, mape,
                rejected_reason, uses_weather, diagnosis, updated_at
         FROM gold.ml_model_metrics
         WHERE target = 'Corridor CO2'
         ORDER BY rank NULLS LAST, model_name`),
    ]);

    const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
    const champion: string | null = seriesQ.rows.find((r) => r.champion_model)?.champion_model ?? null;
    const colOf: Record<string, "pred_gbr" | "pred_polynomial" | "pred_lstm" | "pred_derived"> = {
      GBR: "pred_gbr", Polynomial: "pred_polynomial", LSTM: "pred_lstm", Derived: "pred_derived",
    };
    const champCol = champion ? colOf[champion] : undefined;

    const series: EmissionForecastPoint[] = seriesQ.rows.map((r) => ({
      date: r.d,
      actual: num(r.actual_co2),
      predicted: champCol ? num(r[champCol]) : null,
      derived: num(r.pred_derived),
      gbr: num(r.pred_gbr),
      polynomial: num(r.pred_polynomial),
      lstm: num(r.pred_lstm),
      zone: r.is_future ? "future" : r.is_holdout ? "present" : "past",
    }));

    const s = splitQ.rows[0];
    // Percentage is over train+holdout: future days have no actual to score
    // against, so counting them would understate the holdout share.
    const scored = Number(s.train_days) + Number(s.holdout_days);
    return {
      championModel: champion,
      series,
      split: {
        trainDays: Number(s.train_days), holdoutDays: Number(s.holdout_days),
        futureDays: Number(s.future_days),
        trainStart: s.train_start, trainEnd: s.train_end,
        holdoutStart: s.holdout_start, holdoutEnd: s.holdout_end,
        futureStart: s.future_start, futureEnd: s.future_end,
        // Both halves, so the panel can state the split the way the volume
        // panel does rather than showing only one side of it.
        trainPct: scored ? Number(((Number(s.train_days) / scored) * 100).toFixed(2)) : null,
        holdoutPct: scored ? Number(((Number(s.holdout_days) / scored) * 100).toFixed(2)) : null,
      },
      metrics: metricsQ.rows.map((r) => ({
        model: r.model_name, model_name: r.model_name,
        rank: num(r.rank), accepted: Boolean(r.accepted),
        rmse: num(r.rmse), mae: num(r.mae), wmape: num(r.wmape), r2: num(r.r2),
        mase: num(r.mase), mape: num(r.mape),
        rejectedReason: r.rejected_reason ?? null,
        rejected_reason: r.rejected_reason ?? null,
        uses_weather: r.uses_weather === null ? null : Boolean(r.uses_weather),
        diagnosis: r.diagnosis ?? null,
        updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null,
      })) as MLModelMetric[],
    };
  } catch (error) {
    // Reporting every failure as "database not reachable" is what made this panel
    // claim the database was down when it was up. The pool comment in config/db.ts
    // records the same false alarm: on this shared RDS instance a handshake can
    // exceed the timeout while the pipelines run, and a query error looks nothing
    // like an outage. Classify, so the message the user reads is true.
    const e = error as { code?: string; message?: string };
    const CONNECTIVITY = new Set([
      "ECONNREFUSED", "ETIMEDOUT", "ENOTFOUND", "EHOSTUNREACH", "ECONNRESET", "EPIPE",
      "57P01", // admin_shutdown
      "57P03", // cannot_connect_now
      "08000", "08001", "08003", "08004", "08006", // connection exceptions
    ]);
    // Classifying on `code` ALONE was wrong, and it is the common case that it
    // misses: node-postgres reports a connect timeout as
    //   message "Connection terminated due to connection timeout", code undefined
    // (verified against a live pool). With no code, a plain connectivity blip
    // was labelled a query error -> HTTP 500 -> retryable:false -> the panel
    // gave up after one attempt and showed a permanent failure for something
    // that clears on its own. Match the message too.
    const CONNECTIVITY_MSG =
      /(connection terminated|connection timeout|timeout exceeded when trying to connect|not queryable|server closed the connection|connection refused|socket hang up|read econnreset)/i;
    const transient =
      (e.code != null && CONNECTIVITY.has(e.code)) ||
      CONNECTIVITY_MSG.test(e.message ?? "");
    console.error(
      `Emission forecast query failed (${transient ? "connectivity" : "query"}; code=${e.code ?? "none"}):`,
      e.message ?? error
    );
    throw Object.assign(new Error(e.message ?? "Emission forecast query failed"), {
      kind: transient ? "connectivity" : "query",
      code: e.code,
    });
  }
}


// ─── Forecast accuracy as a function of horizon ──────────────────────────────

export type HorizonAccuracy = {
  model: string;
  hLo: number;
  hHi: number;
  n: number;
  wmape: number | null;
  mape: number | null;
  mase: number | null;
  mae: number | null;
  baselineWmape: number | null;
  usable: boolean;
  note: string | null;
};

/**
 * How error grows with how far ahead a day was.
 *
 * The volume panel projects 90 days but its headline metrics were measured at
 * h=14. Quoting one WMAPE across the whole projection would claim the day-90
 * forecast is as good as the day-1 forecast. These buckets come from a separate
 * rolling-origin run at h=90 (horizon_study.py), so the chart can label each
 * stretch with the accuracy that actually applies to it.
 *
 * Measured for the ACCEPTED model only. The rejected models are still drawn if
 * the reader toggles them, but nothing here vouches for them at long range —
 * SARIMAX in particular collapses to implausible values past a few weeks.
 */
export async function getHorizonAccuracy(target = "Total Traffic"): Promise<HorizonAccuracy[] | null> {
  if (!db) return null;
  try {
    const { rows } = await db.query(
      `SELECT model_name, h_lo, h_hi, n, wmape, mape, mase, mae,
              baseline_wmape, usable, note
       FROM gold.ml_horizon_accuracy
       WHERE target = $1
       ORDER BY h_lo`, [target]);
    const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
    return rows.map((r) => ({
      model: r.model_name,
      hLo: Number(r.h_lo),
      hHi: Number(r.h_hi),
      n: Number(r.n),
      wmape: num(r.wmape),
      mape: num(r.mape),
      mase: num(r.mase),
      mae: num(r.mae),
      baselineWmape: num(r.baseline_wmape),
      usable: Boolean(r.usable),
      note: r.note ?? null,
    }));
  } catch (error) {
    console.error("Database query failed for horizon accuracy:", error);
    return null;
  }
}


// ─── Congestion accuracy per forecast horizon ───────────────────────────────

export type CongestionHorizonAccuracy = {
  model: string;
  horizon: number;
  accuracy: number | null;
  n: number;
  persistenceAccuracy: number | null;
};

/**
 * Accuracy at +1h … +12h for the served congestion model.
 *
 * The previous training run could not produce this: it never shifted the target
 * by the horizon, so all twelve horizons were the same prediction and a
 * per-horizon breakdown would have been twelve identical numbers. With the
 * target fixed the decay is real, and a single averaged accuracy hides it —
 * which is the one thing a reader needs when deciding how far ahead to trust
 * the map.
 *
 * `persistenceAccuracy` is the "nothing changes" benchmark at the same horizon.
 * It is the honest bar: a forecaster that cannot beat it adds nothing.
 */
/**
 * How the congestion model was scored, in enough detail for the card to
 * explain its percentage: test size, class balance, per-class precision and
 * recall, Brier score and a calibration table for P(congested). Written by
 * train_congestion_horizon.py each run as one JSON row.
 */
export type CongestionEval = {
  model: string;
  test_rows: number;
  test_days: number;
  class_share: Record<string, number>;
  per_class: Record<string, { precision: number; recall: number; support: number }>;
  brier: number;
  macro_f1: number;
  calibration: { lo: number; hi: number; n: number; predicted: number; observed: number }[];
  /** The held-out window replayed hour by hour, so the card can show the
   *  forecast next to what actually happened rather than only summary stats. */
  replay?: {
    horizon: number; exits: number; match_rate: number; mae_exits: number; corr: number;
    series: { t: string; e: number; a: number; n: number }[];
    examples: { kind: string; t: string; expected: number; actual: number; exits: number }[];
  } | null;
  thresholds_kmh: { severe_below: number; heavy_below: number };
  features: string[];
};

export async function getCongestionEval(): Promise<CongestionEval | null> {
  if (!db) return null;
  try {
    const { rows } = await db.query(`SELECT payload FROM gold.ml_congestion_eval WHERE id = 1`);
    return (rows[0]?.payload as CongestionEval) ?? null;
  } catch (error) {
    // Absent until the first run that writes it; the card simply omits the
    // section rather than the whole forecast failing.
    console.error("Database query failed for congestion eval:", error);
    return null;
  }
}

/** How the jam profile scored against live jams it never saw; one row,
 *  written by scripts/medallion/11-gold-congestion-jam-profile.sql. */
export async function getCongestionJamEval(): Promise<Record<string, unknown> | null> {
  if (!db) return null;
  try {
    const { rows } = await db.query(
      `SELECT payload FROM gold.congestion_jam_profile_eval WHERE id = 1`);
    return (rows[0]?.payload as Record<string, unknown>) ?? null;
  } catch {
    // Absent until the script has run; the card leaves the section out.
    return null;
  }
}

/** How jam frequency rises with traffic volume, 2022-2025; one row written by
 *  scripts/medallion/12-gold-exit-volume-profile.sql. */
export async function getCongestionVolumeEval(): Promise<Record<string, unknown> | null> {
  if (!db) return null;
  try {
    const { rows } = await db.query(`SELECT payload FROM gold.exit_volume_jam_eval WHERE id = 1`);
    return (rows[0]?.payload as Record<string, unknown>) ?? null;
  } catch {
    return null;
  }
}

/**
 * The served forecasts, scored against what happened afterwards.
 *
 * Reads gold.v_congestion_forecast_score, which pairs every logged forecast
 * (next 24 hours of each hourly run) with the state Waze reported once the
 * hour was complete. Both colouring rules are scored: the likeliest of three
 * states, and "congested when the chance is 50% or more", which is what the
 * card shows. Null until the log exists; zero rows until the first forecast
 * hours have finished.
 */
export async function getCongestionLiveScore(): Promise<Record<string, unknown> | null> {
  if (!db) return null;
  try {
    const { rows } = await db.query(`
      WITH s AS (
        SELECT *, CASE WHEN hours_ahead <= 3 THEN '1-3h' WHEN hours_ahead <= 12 THEN '4-12h' ELSE '13-24h' END AS bucket,
               (actual_state <> 'Low') AS jammed
        FROM gold.v_congestion_forecast_score
      )
      SELECT bucket,
             COUNT(*)::int AS n,
             COUNT(DISTINCT base_ts)::int AS runs,
             AVG((argmax_state = actual_state)::int)::float AS argmax_state_acc,
             AVG(((argmax_state <> 'Low') = jammed)::int)::float AS argmax_jam_acc,
             AVG(((shown_state <> 'Low') = jammed)::int)::float AS shown_jam_acc,
             AVG(POWER(p_cong - jammed::int, 2))::float AS brier,
             AVG(jammed::int)::float AS jam_rate,
             MIN(target_ts) AS first_hour, MAX(target_ts) AS last_hour
      FROM s GROUP BY bucket
      ORDER BY MIN(hours_ahead)`);
    return { buckets: rows };
  } catch {
    return null;
  }
}

export async function getCongestionHorizonAccuracy(): Promise<CongestionHorizonAccuracy[] | null> {
  if (!db) return null;
  try {
    const { rows } = await db.query(`
      SELECT h.model_name, h.horizon, h.accuracy, h.n, h.persistence_accuracy
      FROM gold.ml_congestion_horizon_accuracy h
      -- Only the model actually being served; the others are on the leaderboard
      -- but their curves would imply the map can switch between them.
      WHERE h.model_name = (
        SELECT model_name FROM gold.ml_model_metrics
        WHERE target = 'Congestion' AND accepted IS TRUE
        ORDER BY rank NULLS LAST LIMIT 1)
      ORDER BY h.horizon`);
    const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
    return rows.map((r) => ({
      model: r.model_name,
      horizon: Number(r.horizon),
      accuracy: num(r.accuracy),
      n: Number(r.n),
      persistenceAccuracy: num(r.persistence_accuracy),
    }));
  } catch (error) {
    console.error("Database query failed for congestion horizon accuracy:", error);
    return null;
  }
}


/**
 * Out-of-sample result for the event-surge uplift (eval_event_surge.py).
 *
 * The panel is built from OBSERVED history, which is a descriptive statistic —
 * so on its own it could not claim to be tested. This is the separate check
 * that answers the operational question: using uplift learned from earlier
 * events, how well does it predict LATER events it never saw?
 */
/**
 * How the event-surge model was scored, and the replay of the held-out event
 * days: predicted corridor volume against what actually arrived, one point per
 * event. Written by All_Scripts/Predictive_Modeling/build_event_surge.py.
 */
export type EventSurgeEval = {
  model: string;
  events_total: number; events_train: number; events_test: number;
  test_from: string; exit_days_scored: number;
  wmape: number; baseline_wmape: number; median_day_error_pct: number;
  series: { t: string; p: number; a: number; n: number }[];
  examples: { kind: string; t: string; predicted: number; actual: number }[];
  anchor_exit: string; anchor_uplift: number | null;
  material_exits: number; total_exits: number;
  holiday_factor?: number; holiday_event_days?: number;
  method: string;
};

export async function getEventSurgeEval(): Promise<EventSurgeEval | null> {
  if (!db) return null;
  try {
    const { rows } = await db.query(`SELECT payload FROM gold.ml_event_surge_eval WHERE id = 1`);
    return (rows[0]?.payload as EventSurgeEval) ?? null;
  } catch (error) {
    // Absent until build_event_surge.py has run; the card simply omits the
    // section rather than the whole forecast failing.
    console.error("Database query failed for event surge eval:", error);
    return null;
  }
}

export async function getEventSurgeMetrics() {
  if (!db) return null;
  try {
    const { rows } = await db.query(`
      SELECT model_name AS "model", wmape, mape, mae, r2, accepted, diagnosis
      FROM gold.ml_model_metrics WHERE target = 'Event Surge'
      ORDER BY rank NULLS LAST, wmape`);
    const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
    return rows.map((r) => ({
      model: r.model, wmape: num(r.wmape), mape: num(r.mape), mae: num(r.mae),
      r2: num(r.r2), accepted: Boolean(r.accepted), diagnosis: r.diagnosis ?? null,
    }));
  } catch (error) {
    console.error("Database query failed for event surge metrics:", error);
    return null;
  }
}
