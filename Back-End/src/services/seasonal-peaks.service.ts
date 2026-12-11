import { db } from "../config/db.js";
import { cached } from "../utils/ttl-cache.js";

/**
 * Seasonal peak periods (panel comment M2, Dec 2026: "Show seasonal peak periods").
 *
 * Three views of when the corridor is busy, all over the WHOLE toll record, whatever Range the page has chosen: a
 * seasonal pattern needs every year, and a 3- or 12-month Range holds each month and each holiday only once.
 *
 *  1. Month x year: average vehicle entries per day in each calendar month of each year, the busiest month of each
 *     year, and a seasonal index (month / its year's average day) averaged over the full years.
 *  2. Peak hour by year: the busiest weekday hour, weekend hour and Friday hour, and the busiest weekday-hour cell.
 *  3. Holiday windows: Holy Week, Undas, Christmas / New Year and long weekends, plus the 3 days before (exodus) and
 *     after (return) each, against normal days of the same weekday nearby. Ch1 says traffic peaks around holidays;
 *     Ch4 found the holiday DATES quieter (pp. 293-294). Both can hold: the days around a holiday are what differ.
 *
 * The SQL here is the same as the panel-revision study queries that produced the manuscript's numbers
 * (smartflow_scripts/4_studies_audits/panel_revisions_2026-12/m2_seasonal_peaks/03, 06 and 08), so the card and the
 * text cannot disagree. Volume = nlex_traffic_volume, Entries, class Total, all plazas, the Traffic page's own source.
 */

const HOUR_COLS = Array.from({ length: 24 }, (_, i) => `h${String(i).padStart(2, "0")}`);
const DAY_TOTAL = HOUR_COLS.join("+");
const HOUR_ARRAY = `ARRAY[${HOUR_COLS.join(",")}]`;

/** Days either side of a holiday window that count as its exodus (before) and return (after). */
export const FLANK_DAYS = 3;
/** Baseline: normal days of the same weekday within this many days of the day measured. */
export const BASELINE_WINDOW_DAYS = 28;
/** A day is measured only when its baseline rests on at least this many normal days. */
export const MIN_BASELINE_DAYS = 3;
/** A Waze exit-hour is congested ("High", the congestion model's label) when its jam speed is under this. */
export const CONGESTED_BELOW_KMH = 10;
/** A Waze history day counts only when at least this many of its hours were collected. */
export const MIN_JAM_HOURS = 20;
/** A long weekend is a run of at least this many consecutive days off (Saturday, Sunday or a holiday). */
export const LONG_WEEKEND_MIN_DAYS = 3;

export const WINDOW_ORDER = ["Holy Week", "Undas", "Christmas / New Year", "Long weekend"] as const;
export type WindowName = (typeof WINDOW_ORDER)[number];
export const PHASES = ["before", "during", "after"] as const;
export type Phase = (typeof PHASES)[number];

/** (1) Month x year. One row per (year, month); record bounds repeated on every row. */
export const SEASONAL_MONTHS_SQL = `
  WITH daily AS (
    SELECT date, SUM(${DAY_TOTAL})::numeric AS v
    FROM nlex_traffic_volume
    WHERE type = 'Entries' AND vehicle_class = 'Total'
    GROUP BY 1
  ), m AS (
    SELECT EXTRACT(year FROM date)::int AS year, EXTRACT(month FROM date)::int AS month,
           COUNT(*)::int AS days, SUM(v) AS total, AVG(v) AS avg_daily
    FROM daily GROUP BY 1, 2
  ), y AS (
    SELECT EXTRACT(year FROM date)::int AS year, AVG(v) AS year_avg, COUNT(*)::int AS year_days FROM daily GROUP BY 1
  )
  SELECT m.year, m.month, m.days, m.total::float8 AS total, m.avg_daily::float8 AS avg_daily,
         y.year_avg::float8 AS year_avg, y.year_days,
         (SELECT MIN(date) FROM daily)::text AS record_from, (SELECT MAX(date) FROM daily)::text AS record_to
  FROM m JOIN y USING (year)
  ORDER BY m.year, m.month`;

/** (2) Peak hour per year (year 0 = the whole record): the top hour of each group, one row per (year, group). */
export const PEAK_HOURS_SQL = `
  WITH hourly AS (
    SELECT t.date, u.hr - 1 AS hour, SUM(u.v)::numeric AS v
    FROM nlex_traffic_volume t,
         LATERAL unnest(${HOUR_ARRAY}) WITH ORDINALITY AS u(v, hr)
    WHERE t.type = 'Entries' AND t.vehicle_class = 'Total'
    GROUP BY 1, 2
  ), scoped AS (
    SELECT 0 AS year, date, EXTRACT(isodow FROM date)::int AS dow, hour, v FROM hourly
    UNION ALL
    SELECT EXTRACT(year FROM date)::int, date, EXTRACT(isodow FROM date)::int, hour, v FROM hourly
  ), cells AS (
    SELECT year, 'weekdays'::text AS grp, NULL::int AS dow, hour, AVG(v) AS avg_v, COUNT(*) AS days
    FROM scoped WHERE dow <= 5 GROUP BY year, hour
    UNION ALL
    SELECT year, 'weekends', NULL, hour, AVG(v), COUNT(*) FROM scoped WHERE dow >= 6 GROUP BY year, hour
    UNION ALL
    SELECT year, 'friday', 5, hour, AVG(v), COUNT(*) FROM scoped WHERE dow = 5 GROUP BY year, hour
    UNION ALL
    SELECT year, 'cell', dow, hour, AVG(v), COUNT(*) FROM scoped GROUP BY year, dow, hour
  )
  SELECT DISTINCT ON (year, grp) year, grp, dow, hour, avg_v::float8 AS avg_v, days::int AS days
  FROM cells
  ORDER BY year, grp, avg_v DESC`;

/** The congested-share CTEs over the Waze history, or an empty stand-in when that table is absent. */
function jamCtes(hasWaze: boolean): string {
  if (!hasWaze) {
    return `wz_day AS (SELECT NULL::date AS d, NULL::numeric AS high_share WHERE false)`;
  }
  return `wz_exits AS (
    SELECT COUNT(DISTINCT nlex_exit_id)::numeric AS n FROM silver.waze_jam_hourly_exit WHERE on_corridor
  ), wz_hours AS (
    SELECT date_day AS d, COUNT(DISTINCT hour_of_day)::numeric AS hrs FROM silver.waze_jam_hourly_exit GROUP BY 1
  ), wz_cell AS (
    SELECT date_day AS d, hour_of_day, nlex_exit_id,
           SUM(speed_kmh_wavg * length_m_avg * jam_snapshots) / NULLIF(SUM(length_m_avg * jam_snapshots), 0) AS spd
    FROM silver.waze_jam_hourly_exit
    WHERE on_corridor AND speed_kmh_wavg IS NOT NULL
    GROUP BY 1, 2, 3
  ), wz_day AS (
    SELECT h.d, COUNT(c.spd) FILTER (WHERE c.spd < ${CONGESTED_BELOW_KMH}) / (x.n * h.hrs) AS high_share
    FROM wz_hours h CROSS JOIN wz_exits x LEFT JOIN wz_cell c ON c.d = h.d
    WHERE h.hrs >= ${MIN_JAM_HOURS}
    GROUP BY h.d, h.hrs, x.n
  )`;
}

/**
 * (3) Every day of every measured holiday window with its phase and baseline (m2_seasonal_peaks/08_window_days.sql).
 *   Holy Week = Maundy Thursday (ph_holidays) to Easter Sunday; Undas = 31 Oct - 2 Nov; Christmas / New Year =
 *   24 Dec - 1 Jan (year of 24 Dec); long weekend = 3+ consecutive days off (Sat, Sun or a ph_holidays date) holding a
 *   holiday and not overlapping the other three. Only windows whose before..after span lies inside the record.
 *   Baseline = MEDIAN of normal days of the same weekday within +/-28 days: not a holiday or the day either side, not in
 *   any window or its 3 days either side, not a verified held Arena show night. The median, because ph_holidays has no
 *   election or typhoon days, and one among 3-8 baseline days pulls a mean down by several percent.
 */
export function holidayWindowDaysSql(hasWaze: boolean): string {
  return `
  WITH daily AS (
    SELECT date,
           SUM(${DAY_TOTAL})::numeric AS v,
           SUM(${DAY_TOTAL}) FILTER (WHERE direction = 'NB')::numeric AS nb,
           SUM(${DAY_TOTAL}) FILTER (WHERE direction = 'SB')::numeric AS sb
    FROM nlex_traffic_volume
    WHERE type = 'Entries' AND vehicle_class = 'Total'
    GROUP BY 1
  ), bounds AS (
    SELECT MIN(date) AS lo, MAX(date) AS hi FROM daily
  ), hol AS (
    SELECT DISTINCT date_day AS d FROM ph_holidays
  ), named AS (
    SELECT 'Holy Week'::text AS win, EXTRACT(year FROM date_day)::int AS yr, date_day AS ws, date_day + 3 AS we
    FROM ph_holidays WHERE holiday_name = 'Maundy Thursday'
    UNION ALL
    SELECT 'Undas', y, make_date(y, 10, 31), make_date(y, 11, 2)
    FROM bounds, generate_series(EXTRACT(year FROM lo)::int - 1, EXTRACT(year FROM hi)::int) y
    UNION ALL
    SELECT 'Christmas / New Year', y, make_date(y, 12, 24), make_date(y + 1, 1, 1)
    FROM bounds, generate_series(EXTRACT(year FROM lo)::int - 1, EXTRACT(year FROM hi)::int) y
  ), off AS (
    SELECT g::date AS d, (h.d IS NOT NULL) AS is_hol
    FROM bounds, generate_series(lo - 14, hi + 14, interval '1 day') g
    LEFT JOIN hol h ON h.d = g::date
    WHERE EXTRACT(isodow FROM g) >= 6 OR h.d IS NOT NULL
  ), runs AS (
    SELECT d, is_hol, d - (ROW_NUMBER() OVER (ORDER BY d))::int AS grp FROM off
  ), blocks AS (
    SELECT MIN(d) AS ws, MAX(d) AS we FROM runs GROUP BY grp HAVING COUNT(*) >= ${LONG_WEEKEND_MIN_DAYS} AND bool_or(is_hol)
  ), wins AS (
    SELECT win, yr, ws, we FROM named
    UNION ALL
    SELECT 'Long weekend', EXTRACT(year FROM b.ws)::int, b.ws, b.we FROM blocks b
    WHERE NOT EXISTS (SELECT 1 FROM named n WHERE n.ws <= b.we AND n.we >= b.ws)
  ), wins_in AS (
    SELECT w.* FROM wins w, bounds WHERE w.ws - ${FLANK_DAYS} >= bounds.lo AND w.we + ${FLANK_DAYS} <= bounds.hi
  ), ${jamCtes(hasWaze)}, day_all AS (
    SELECT d.date, d.v, d.nb, d.sb, z.high_share FROM daily d LEFT JOIN wz_day z ON z.d = d.date
  ), clean AS (
    SELECT a.* FROM day_all a
    WHERE NOT EXISTS (SELECT 1 FROM wins w WHERE a.date BETWEEN w.ws - ${FLANK_DAYS} AND w.we + ${FLANK_DAYS})
      AND NOT EXISTS (SELECT 1 FROM hol h WHERE h.d BETWEEN a.date - 1 AND a.date + 1)
      AND NOT EXISTS (SELECT 1 FROM silver.arena_events_verified e WHERE e.show_date = a.date AND e.status = 'held')
  ), wdays AS (
    SELECT w.win, w.yr, w.ws, w.we, g::date AS d,
           CASE WHEN g::date < w.ws THEN 'before' WHEN g::date > w.we THEN 'after' ELSE 'during' END AS phase,
           CASE WHEN g::date < w.ws THEN g::date - w.ws WHEN g::date > w.we THEN g::date - w.we ELSE g::date - w.ws END AS offs
    FROM wins_in w, generate_series(w.ws - ${FLANK_DAYS}, w.we + ${FLANK_DAYS}, interval '1 day') g
  ), scored AS (
    SELECT wd.*, a.v, a.nb, a.sb, a.high_share,
           EXISTS (SELECT 1 FROM hol h WHERE h.d = wd.d) AS is_holiday,
           b.bv, b.bn, b.bnb, b.bsb, b.bhigh, b.bhn
    FROM wdays wd
    JOIN day_all a ON a.date = wd.d
    CROSS JOIN LATERAL (
      SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY c.v)::numeric AS bv,
             COUNT(*) AS bn,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY c.nb)::numeric AS bnb,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY c.sb)::numeric AS bsb,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY c.high_share)::numeric AS bhigh,
             COUNT(c.high_share) AS bhn
      FROM clean c
      WHERE EXTRACT(isodow FROM c.date) = EXTRACT(isodow FROM wd.d)
        AND c.date BETWEEN wd.d - ${BASELINE_WINDOW_DAYS} AND wd.d + ${BASELINE_WINDOW_DAYS}
    ) b
    WHERE b.bn >= ${MIN_BASELINE_DAYS}
  )
  SELECT win, yr, ws::text AS ws, we::text AS we, d::text AS d, phase, offs, is_holiday,
         v::float8 AS v, bv::float8 AS bv, nb::float8 AS nb, bnb::float8 AS bnb, sb::float8 AS sb, bsb::float8 AS bsb,
         high_share::float8 AS high_share, bhigh::float8 AS bhigh, bhn::int AS bhn, bn::int AS bn,
         (SELECT MIN(d) FROM wz_day)::text AS jam_from, (SELECT MAX(d) FROM wz_day)::text AS jam_to
  FROM scored
  ORDER BY ws, d`;
}

// ---------- Rows as the driver returns them ----------
export type MonthRow = {
  year: number; month: number; days: number; total: number; avg_daily: number;
  year_avg: number; year_days: number; record_from: string; record_to: string;
};
export type PeakRow = { year: number; grp: "weekdays" | "weekends" | "friday" | "cell"; dow: number | null; hour: number; avg_v: number; days: number };
export type WindowDayRow = {
  win: WindowName; yr: number; ws: string; we: string; d: string; phase: Phase; offs: number; is_holiday: boolean;
  v: number; bv: number; nb: number | null; bnb: number | null; sb: number | null; bsb: number | null;
  high_share: number | null; bhigh: number | null; bhn: number; bn: number; jam_from: string | null; jam_to: string | null;
};

// ---------- Payload ----------
export type SeasonalMonth = {
  year: number; month: number; days: number; daysInMonth: number; avgDaily: number;
  /** Month average / its year's average day (1.000 = an average month of that year). */
  indexVsYear: number;
  rankInYear: number;
};
export type SeasonalYear = {
  year: number; days: number; avgDaily: number;
  /** Every day of the calendar year is in the record. */
  full: boolean;
  months: number;
  busiestMonth: number; busiestAvg: number;
  quietestMonth: number; quietestAvg: number;
};
export type PooledMonth = {
  month: number;
  /** Mean of the full years' indices. */
  index: number;
  rank: number;
  timesBusiest: number;
  timesTop3: number;
  years: number;
};
export type PeakHours = {
  /** null = the whole record. */
  year: number | null;
  weekdays: { hour: number; avg: number; days: number } | null;
  weekends: { hour: number; avg: number; days: number } | null;
  friday: { hour: number; avg: number; days: number } | null;
  /** The single busiest (weekday, hour) cell; dow 1 = Monday ... 7 = Sunday. */
  topCell: { dow: number; hour: number; avg: number } | null;
};
export type WindowStat = {
  window: WindowName;
  /** null in the pooled list. */
  year: number | null;
  phase: Phase;
  /** Window occurrences measured. */
  windows: number;
  /** Window-days measured (those with enough normal days to compare). */
  days: number;
  avgEntries: number;
  avgBaseline: number;
  /** Mean entries / mean of their same-weekday baselines - 1, in %. */
  pct: number | null;
  nbPct: number | null;
  sbPct: number | null;
  /** The phase's busiest day against its own baseline. */
  peakDay: { date: string; pct: number } | null;
  /** Congested share of on-corridor Waze exit-hours on these days and on their normal days (%), days with both. */
  jamDays: number;
  congestedPct: number | null;
  congestedBasePct: number | null;
  congestedDiffPts: number | null;
  /** Occurrence dates (first and last day of the window itself). */
  occurrences: { start: string; end: string }[];
  /** Pooled only: years (long weekends: occurrences) above normal, of how many, and the spread of their figures. */
  unitsAbove?: number;
  units?: number;
  minPct?: number | null;
  maxPct?: number | null;
};
export type SeasonalPeaks = {
  months: SeasonalMonth[];
  years: SeasonalYear[];
  pooledMonths: PooledMonth[];
  /** The full years the pooled index averages. */
  pooledYears: number[];
  peakHours: PeakHours[];
  holidays: {
    windows: readonly WindowName[];
    years: number[];
    byYear: WindowStat[];
    pooled: WindowStat[];
  };
  method: {
    recordFrom: string;
    recordTo: string;
    jamFrom: string | null;
    jamTo: string | null;
    flankDays: number;
    baselineWindowDays: number;
    minBaselineDays: number;
    congestedBelowKmh: number;
    minJamHours: number;
    longWeekendMinDays: number;
  };
};

// ---------- Arithmetic (rounding as Postgres ROUND does: half away from zero) ----------
const roundTo = (x: number, dp: number) => {
  const f = 10 ** dp;
  return (Math.sign(x) * Math.round(Math.abs(x) * f)) / f;
};
const pctOf = (num: number, den: number) => (den > 0 ? roundTo((num / den - 1) * 100, 1) : null);
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const daysInYear = (y: number) => ((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 366 : 365);

function sumWhere<T>(rows: T[], pick: (r: T) => number | null, keep: (r: T) => boolean = () => true): number {
  let s = 0;
  for (const r of rows) {
    if (!keep(r)) continue;
    const v = pick(r);
    if (v != null && Number.isFinite(v)) s += v;
  }
  return s;
}

/** Aggregates one group of window-days the way 09_windows_by_year.sql does. */
function windowStat(window: WindowName, year: number | null, phase: Phase, rows: WindowDayRow[]): WindowStat {
  const v = sumWhere(rows, (r) => r.v);
  const bv = sumWhere(rows, (r) => r.bv);
  const nbDen = sumWhere(rows, (r) => r.bnb);
  const sbDen = sumWhere(rows, (r) => r.bsb);
  const jam = rows.filter((r) => r.high_share != null && r.bhigh != null && r.bhn >= MIN_BASELINE_DAYS);
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const jHigh = mean(jam.map((r) => r.high_share as number));
  const jBase = mean(jam.map((r) => r.bhigh as number));
  const jDiff = mean(jam.map((r) => (r.high_share as number) - (r.bhigh as number)));
  let peak: WindowStat["peakDay"] = null;
  for (const r of rows) {
    if (!(r.bv > 0)) continue;
    const p = (r.v / r.bv - 1) * 100;
    if (peak == null || p > peak.pct) peak = { date: r.d, pct: p };
  }
  const occ = new Map<string, string>();
  for (const r of rows) occ.set(r.ws, r.we);
  return {
    window,
    year,
    phase,
    windows: occ.size,
    days: rows.length,
    avgEntries: rows.length ? Math.round(v / rows.length) : 0,
    avgBaseline: rows.length ? Math.round(bv / rows.length) : 0,
    pct: pctOf(v, bv),
    nbPct: nbDen > 0 ? pctOf(sumWhere(rows, (r) => r.nb), nbDen) : null,
    sbPct: sbDen > 0 ? pctOf(sumWhere(rows, (r) => r.sb), sbDen) : null,
    peakDay: peak ? { date: peak.date, pct: roundTo(peak.pct, 1) } : null,
    jamDays: jam.length,
    congestedPct: jHigh == null ? null : roundTo(jHigh * 100, 1),
    congestedBasePct: jBase == null ? null : roundTo(jBase * 100, 1),
    congestedDiffPts: jDiff == null ? null : roundTo(jDiff * 100, 1),
    occurrences: [...occ.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([start, end]) => ({ start, end })),
  };
}

/** Pure: turns the three result sets into the payload. Exported so the study can check it against its CSVs. */
export function buildSeasonalPeaks(monthRows: MonthRow[], peakRows: PeakRow[], dayRows: WindowDayRow[]): SeasonalPeaks | null {
  if (monthRows.length === 0) return null;

  const months: SeasonalMonth[] = [];
  const byYear = new Map<number, MonthRow[]>();
  for (const r of monthRows) {
    const list = byYear.get(r.year) ?? [];
    list.push(r);
    byYear.set(r.year, list);
  }
  const years: SeasonalYear[] = [];
  for (const [year, rows] of [...byYear.entries()].sort(([a], [b]) => a - b)) {
    const ranked = [...rows].sort((a, b) => b.avg_daily - a.avg_daily);
    for (const r of rows) {
      months.push({
        year,
        month: r.month,
        days: r.days,
        daysInMonth: daysInMonth(year, r.month),
        avgDaily: Math.round(r.avg_daily),
        indexVsYear: roundTo(r.avg_daily / r.year_avg, 3),
        // RANK(): ties share the better rank.
        rankInYear: 1 + ranked.filter((x) => x.avg_daily > r.avg_daily).length,
      });
    }
    const top = ranked[0];
    const low = ranked[ranked.length - 1];
    years.push({
      year,
      days: rows[0].year_days,
      avgDaily: Math.round(rows[0].year_avg),
      full: rows[0].year_days === daysInYear(year),
      months: rows.length,
      busiestMonth: top.month,
      busiestAvg: Math.round(top.avg_daily),
      quietestMonth: low.month,
      quietestAvg: Math.round(low.avg_daily),
    });
  }

  // Seasonal index pooled over the full years only (05_month_pooled.sql, idx_2022_2025 when the record is 2022-2025).
  const fullYears = years.filter((y) => y.full).map((y) => y.year);
  const pooledMonths: PooledMonth[] = [];
  if (fullYears.length > 0) {
    const raw = Array.from({ length: 12 }, (_, i) => {
      const month = i + 1;
      const rows = monthRows.filter((r) => r.month === month && fullYears.includes(r.year));
      const idx = rows.reduce((s, r) => s + r.avg_daily / r.year_avg, 0) / Math.max(rows.length, 1);
      const ranks = rows.map((r) => months.find((m) => m.year === r.year && m.month === month)?.rankInYear ?? 99);
      return { month, idx, timesBusiest: ranks.filter((k) => k === 1).length, timesTop3: ranks.filter((k) => k <= 3).length, years: rows.length };
    });
    for (const m of raw) {
      pooledMonths.push({
        month: m.month,
        index: roundTo(m.idx, 3),
        rank: 1 + raw.filter((x) => x.idx > m.idx).length,
        timesBusiest: m.timesBusiest,
        timesTop3: m.timesTop3,
        years: m.years,
      });
    }
  }

  const peakHours: PeakHours[] = [];
  const peakYears = [...new Set(peakRows.map((r) => r.year))].sort((a, b) => a - b);
  for (const y of peakYears) {
    const pick = (grp: PeakRow["grp"]) => peakRows.find((r) => r.year === y && r.grp === grp) ?? null;
    const slim = (r: PeakRow | null) => (r ? { hour: r.hour, avg: Math.round(r.avg_v), days: r.days } : null);
    const cell = pick("cell");
    peakHours.push({
      year: y === 0 ? null : y,
      weekdays: slim(pick("weekdays")),
      weekends: slim(pick("weekends")),
      friday: slim(pick("friday")),
      topCell: cell && cell.dow != null ? { dow: cell.dow, hour: cell.hour, avg: Math.round(cell.avg_v) } : null,
    });
  }

  // Holiday windows: per (window, year, phase), then pooled per (window, phase).
  const statsByYear: WindowStat[] = [];
  const pooled: WindowStat[] = [];
  const holidayYears = [...new Set(dayRows.map((r) => r.yr))].sort((a, b) => a - b);
  for (const win of WINDOW_ORDER) {
    for (const phase of PHASES) {
      const rows = dayRows.filter((r) => r.win === win && r.phase === phase);
      if (rows.length === 0) continue;
      for (const y of holidayYears) {
        const yr = rows.filter((r) => r.yr === y);
        if (yr.length) statsByYear.push(windowStat(win, y, phase, yr));
      }
      // Above normal counted per year, or per occurrence for long weekends (10_windows_pooled.sql).
      const unitKey = (r: WindowDayRow) => (win === "Long weekend" ? r.ws : String(r.yr));
      const unitPcts = [...new Set(rows.map(unitKey))].map((k) => {
        const u = rows.filter((r) => unitKey(r) === k);
        return sumWhere(u, (r) => r.v) / sumWhere(u, (r) => r.bv) - 1;
      });
      pooled.push({
        ...windowStat(win, null, phase, rows),
        unitsAbove: unitPcts.filter((p) => p > 0).length,
        units: unitPcts.length,
        minPct: unitPcts.length ? roundTo(Math.min(...unitPcts) * 100, 1) : null,
        maxPct: unitPcts.length ? roundTo(Math.max(...unitPcts) * 100, 1) : null,
      });
    }
  }

  const first = monthRows[0];
  const jamRow = dayRows.find((r) => r.jam_from != null);
  return {
    months,
    years,
    pooledMonths,
    pooledYears: fullYears,
    peakHours,
    holidays: { windows: WINDOW_ORDER, years: holidayYears, byYear: statsByYear, pooled },
    method: {
      recordFrom: first.record_from,
      recordTo: first.record_to,
      jamFrom: jamRow?.jam_from ?? null,
      jamTo: jamRow?.jam_to ?? null,
      flankDays: FLANK_DAYS,
      baselineWindowDays: BASELINE_WINDOW_DAYS,
      minBaselineDays: MIN_BASELINE_DAYS,
      congestedBelowKmh: CONGESTED_BELOW_KMH,
      minJamHours: MIN_JAM_HOURS,
      longWeekendMinDays: LONG_WEEKEND_MIN_DAYS,
    },
  };
}

const num = (v: unknown): number => Number(v);
const numOrNull = (v: unknown): number | null => (v == null ? null : Number(v));

async function compute(): Promise<SeasonalPeaks | null> {
  if (!db) return null;
  // The Waze history is optional: without it the holiday windows still compare volume, only the congestion is blank.
  const reg = await db.query(`SELECT to_regclass('silver.waze_jam_hourly_exit') IS NOT NULL AS ok`);
  const hasWaze = Boolean(reg.rows[0]?.ok);
  const [m, p, w] = await Promise.all([
    db.query(SEASONAL_MONTHS_SQL),
    db.query(PEAK_HOURS_SQL),
    db.query(holidayWindowDaysSql(hasWaze)),
  ]);
  const monthRows: MonthRow[] = m.rows.map((r) => ({
    year: num(r.year), month: num(r.month), days: num(r.days), total: num(r.total), avg_daily: num(r.avg_daily),
    year_avg: num(r.year_avg), year_days: num(r.year_days), record_from: String(r.record_from), record_to: String(r.record_to),
  }));
  const peakRows: PeakRow[] = p.rows.map((r) => ({
    year: num(r.year), grp: r.grp, dow: numOrNull(r.dow), hour: num(r.hour), avg_v: num(r.avg_v), days: num(r.days),
  }));
  const dayRows: WindowDayRow[] = w.rows.map((r) => ({
    win: r.win, yr: num(r.yr), ws: String(r.ws), we: String(r.we), d: String(r.d), phase: r.phase, offs: num(r.offs),
    is_holiday: Boolean(r.is_holiday), v: num(r.v), bv: num(r.bv), nb: numOrNull(r.nb), bnb: numOrNull(r.bnb),
    sb: numOrNull(r.sb), bsb: numOrNull(r.bsb), high_share: numOrNull(r.high_share), bhigh: numOrNull(r.bhigh),
    bhn: num(r.bhn), bn: num(r.bn), jam_from: r.jam_from ?? null, jam_to: r.jam_to ?? null,
  }));
  return buildSeasonalPeaks(monthRows, peakRows, dayRows);
}

/** Six hours: the toll record changes only when an upload is published (which also clears the route cache). */
export async function getSeasonalPeaks(): Promise<SeasonalPeaks | null> {
  try {
    return await cached("seasonal-peaks", 6 * 60 * 60_000, compute);
  } catch (error) {
    console.error("Seasonal peaks computation failed:", error);
    return null;
  }
}
