"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { EChartsOption } from "echarts";
import { CalendarRange } from "lucide-react";
import styles from "../../app/dashboard/traffic/traffic.module.css";
import { CardIcon, CardInsight } from "./CardBits";
import ChartSkeleton from "./ChartSkeleton";
import CustomSelect from "./CustomSelect";
import DashboardChart from "./DashboardChart";
import InfoTooltip from "./InfoTooltip";
import RampKey from "./RampKey";
import StateNote from "../stage/StateNote";
import { cachedJson } from "../../lib/cached-json";
import { useChartTheme, heatRamp, seriesRamp } from "../../lib/chart-theme";
import { heatTip, heatValue, scrubHeatmap } from "../../lib/heat-tooltip";
import { failureText } from "../../lib/server-status";

/**
 * Seasonal Peak Periods (panel comment M2, Dec 2026: "Show seasonal peak periods").
 *
 * GET /api/traffic/seasonal-peaks (Back-End/src/services/seasonal-peaks.service.ts): average vehicle entries per day
 * by month and year with each year's busiest month marked, the peak hour by year, and the holiday windows (Holy Week,
 * Undas, Christmas / New Year, long weekends) with the days before (exodus) and after (return) each, against normal
 * days of the same weekday nearby.
 *
 * Deliberately NOT tied to the page's Range or filters, like the Holiday vs Normal Days card: a seasonal pattern needs
 * every year of the record, and a 3- or 12-month Range holds each month and each holiday once (a single plaza or
 * class would also leave too few vehicles on a holiday to read). It always shows the whole record, corridor-wide; the
 * (i) says so and gives the record's dates from the data.
 */

const BACKEND = process.env.NEXT_PUBLIC_BACKEND_URL ?? "http://localhost:4000";

// Mirrors SeasonalPeaks in seasonal-peaks.service.ts.
type WindowName = "Holy Week" | "Undas" | "Christmas / New Year" | "Long weekend";
type Phase = "before" | "during" | "after";
type SeasonalMonth = { year: number; month: number; days: number; daysInMonth: number; avgDaily: number; indexVsYear: number; rankInYear: number };
type SeasonalYear = {
  year: number; days: number; avgDaily: number; full: boolean; months: number;
  busiestMonth: number; busiestAvg: number; quietestMonth: number; quietestAvg: number;
};
type PooledMonth = { month: number; index: number; rank: number; timesBusiest: number; timesTop3: number; years: number };
type HourStat = { hour: number; avg: number; days: number } | null;
type PeakHours = { year: number | null; weekdays: HourStat; weekends: HourStat; friday: HourStat; topCell: { dow: number; hour: number; avg: number } | null };
type WindowStat = {
  window: WindowName; year: number | null; phase: Phase; windows: number; days: number;
  avgEntries: number; avgBaseline: number; pct: number | null; nbPct: number | null; sbPct: number | null;
  peakDay: { date: string; pct: number } | null;
  jamDays: number; congestedPct: number | null; congestedBasePct: number | null; congestedDiffPts: number | null;
  occurrences: { start: string; end: string }[];
  unitsAbove?: number; units?: number; minPct?: number | null; maxPct?: number | null;
};
type SeasonalPeaks = {
  months: SeasonalMonth[];
  years: SeasonalYear[];
  pooledMonths: PooledMonth[];
  pooledYears: number[];
  peakHours: PeakHours[];
  holidays: { windows: WindowName[]; years: number[]; byYear: WindowStat[]; pooled: WindowStat[] };
  method: {
    recordFrom: string; recordTo: string; jamFrom: string | null; jamTo: string | null;
    flankDays: number; baselineWindowDays: number; minBaselineDays: number; congestedBelowKmh: number; minJamHours: number;
    longWeekendMinDays: number;
  };
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const ISO_DOW = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const PHASES: Phase[] = ["before", "during", "after"];

const fmtInt = (n: number) => Math.round(n).toLocaleString("en-US");
const fmtHour = (h: number) => (h === 0 ? "12 AM" : h < 12 ? `${h} AM` : h === 12 ? "12 PM" : `${h - 12} PM`);
const signed = (v: number, dp = 1) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(dp)}`;
const fmtPct = (v: number | null) => (v == null ? "—" : `${signed(v)}%`);
const fmtPts = (v: number | null) => (v == null ? "—" : `${signed(v)} pts`);

/** Local calendar date from YYYY-MM-DD, never through UTC (Manila is UTC+8, and toISOString walks a day back). */
const parseDay = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const addDays = (s: string, n: number) => {
  const d = parseDay(s);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const fmtDay = (s: string, withYear = true) =>
  parseDay(s).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}) });
/** "14–16 Apr 2025", "28 Dec 2025 – 1 Jan 2026", "3 Apr 2026". */
function fmtSpan(a: string, b: string): string {
  const A = parseDay(a);
  const B = parseDay(b);
  const dm = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  if (a === b) return `${dm(A)} ${A.getFullYear()}`;
  if (A.getFullYear() !== B.getFullYear()) return `${dm(A)} ${A.getFullYear()} – ${dm(B)} ${B.getFullYear()}`;
  if (A.getMonth() === B.getMonth()) return `${A.getDate()}–${B.getDate()} ${B.toLocaleDateString("en-GB", { month: "short" })} ${B.getFullYear()}`;
  return `${dm(A)} – ${dm(B)} ${B.getFullYear()}`;
}
/** The days a phase covers for one occurrence of a window. */
const phaseSpan = (o: { start: string; end: string }, phase: Phase, flank: number) =>
  phase === "before" ? fmtSpan(addDays(o.start, -flank), addDays(o.start, -1))
  : phase === "after" ? fmtSpan(addDays(o.end, 1), addDays(o.end, flank))
  : fmtSpan(o.start, o.end);

/** Consecutive years sharing a value, as "5 PM in 2022–2023, 4 PM in 2024–2026". */
function runs<T>(items: { year: number; v: T }[], show: (v: T) => string): string {
  const out: { from: number; to: number; v: T }[] = [];
  for (const it of items) {
    const last = out[out.length - 1];
    if (last && last.v === it.v && it.year === last.to + 1) last.to = it.year;
    else out.push({ from: it.year, to: it.year, v: it.v });
  }
  return out.map((r) => `${show(r.v)} in ${r.from === r.to ? r.from : `${r.from}–${r.to}`}`).join(", ");
}

type ColorMode = "volume" | "index";

const phaseName = (p: Phase, flank: number) =>
  p === "before" ? `${flank} days before (exodus)` : p === "after" ? `${flank} days after (return)` : "During the holiday";

export default function SeasonalPeaksCard() {
  const chartTheme = useChartTheme();
  const [data, setData] = useState<SeasonalPeaks | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [colorMode, setColorMode] = useState<ColorMode>("volume");
  const [year, setYear] = useState<string>("all");
  const heatChart = useRef<unknown>(null);

  useEffect(() => {
    let cancelled = false;
    // Thirty minutes in memory: the answer changes only when an upload is published.
    cachedJson<{ success: boolean; message?: string; data: SeasonalPeaks }>(`${BACKEND}/api/traffic/seasonal-peaks`, 30 * 60_000)
      .then((json) => {
        if (cancelled) return;
        if (!json?.success) throw new Error(json?.message ?? "Request failed");
        setData(json.data);
        setError(null);
      })
      .catch((e) => !cancelled && setError(failureText(e, "Seasonal peaks could not be loaded. Try again in a minute.")))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, []);

  const yearsShown = useMemo(() => (data ? data.years.map((y) => y.year) : []), [data]);

  // ---------- Month x year heatmap ----------
  const heat = useMemo(() => {
    if (!data || data.months.length === 0) return null;
    const value = (m: SeasonalMonth) => (colorMode === "volume" ? m.avgDaily : m.indexVsYear);
    const values = data.months.map(value);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const yearOf = new Map(data.years.map((y) => [y.year, y]));
    const cells = data.months.map((m) => {
      const busiest = m.rankInYear === 1;
      return {
        value: [m.month - 1, yearsShown.indexOf(m.year), value(m)],
        // The busiest month of each year: a ring and a star, readable on any shade of the ramp.
        ...(busiest
          ? {
              itemStyle: { borderColor: chartTheme.ink, borderWidth: 2 },
              label: { show: true, formatter: "★", color: "#ffffff", fontSize: 13, textBorderColor: "rgba(0, 0, 0, 0.55)", textBorderWidth: 2 },
            }
          : {}),
      };
    });
    const option: EChartsOption = {
      grid: { left: 44, right: 8, top: 4, bottom: 24 },
      xAxis: { type: "category", data: MONTHS, splitArea: { show: false }, axisTick: { show: false }, axisLabel: { interval: 0, fontSize: 12 } },
      yAxis: { type: "category", data: yearsShown.map(String), inverse: true, splitArea: { show: false }, axisTick: { show: false }, axisLabel: { fontSize: 12 } },
      tooltip: {
        formatter: (p) => {
          const v = (p as unknown as { value: [number, number, number] }).value;
          const y = yearsShown[v[1]];
          const m = data.months.find((x) => x.year === y && x.month === v[0] + 1);
          const yr = yearOf.get(y);
          if (!m || !yr) return "";
          const detail = [
            `${m.indexVsYear.toFixed(3)}× the ${y} average day (${fmtInt(yr.avgDaily)})`,
            m.rankInYear === 1
              ? `Busiest month of ${y}${yr.full ? "" : " so far"}`
              : `#${m.rankInYear} of ${yr.months} months in ${y}${yr.full ? "" : " so far"}`,
          ];
          if (m.days < m.daysInMonth) detail.push(`${m.days} of ${m.daysInMonth} days in the record`);
          return heatTip({ title: `${MONTHS_FULL[m.month - 1]} ${y}`, value: heatValue(m.avgDaily, "vehicles/day", 0), detail });
        },
      },
      visualMap: { show: false, type: "continuous", min, max, calculable: false, inRange: { color: heatRamp(chartTheme) } },
      series: [{
        type: "heatmap",
        data: cells,
        itemStyle: { borderColor: chartTheme.isDark ? "#0a1121" : "#fdfdfc", borderWidth: 2, borderRadius: 3 },
        emphasis: { itemStyle: { borderColor: chartTheme.ink, borderWidth: 1 } },
      }],
    };
    return { option, min, max };
  }, [data, colorMode, yearsShown, chartTheme]);

  // ---------- Holiday windows ----------
  const stats = useMemo<WindowStat[]>(() => {
    if (!data) return [];
    return year === "all" ? data.holidays.pooled : data.holidays.byYear.filter((s) => s.year === Number(year));
  }, [data, year]);

  const holiday = useMemo<EChartsOption | null>(() => {
    if (!data || stats.length === 0) return null;
    const flank = data.method.flankDays;
    const windows = data.holidays.windows.filter((w) => stats.some((s) => s.window === w));
    const [cBefore, cDuring, cAfter] = seriesRamp("traffic", chartTheme);
    const colour: Record<Phase, string> = { before: cBefore, during: cDuring, after: cAfter };
    const tip = (s: WindowStat) => {
      const lines: string[] = [`<b>${s.window} · ${phaseName(s.phase, flank)}</b>`];
      if (s.year == null) {
        const unit = s.window === "Long weekend" ? "long weekends" : "years";
        const y0 = s.occurrences[0]?.start.slice(0, 4);
        const y1 = s.occurrences[s.occurrences.length - 1]?.start.slice(0, 4);
        lines.push(`${y0 === y1 ? y0 : `${y0}–${y1}`}: ${s.windows} ${s.window === "Long weekend" ? "long weekends" : "windows"}, ${s.days} days`);
        lines.push(`<b>${fmtPct(s.pct)}</b> vs normal days`);
        if (s.units) lines.push(`Above normal in ${s.unitsAbove} of ${s.units} ${unit} (${fmtPct(s.minPct ?? null)} to ${fmtPct(s.maxPct ?? null)})`);
      } else {
        const spans = s.occurrences.map((o) => phaseSpan(o, s.phase, flank));
        lines.push(`${spans.length > 3 ? `${spans.length} long weekends: ${spans.slice(0, 3).join("; ")}; …` : spans.join("; ")} · ${s.days} days measured`);
        lines.push(`<b>${fmtPct(s.pct)}</b> vs normal days`);
      }
      lines.push(`Average ${fmtInt(s.avgEntries)} vs ${fmtInt(s.avgBaseline)} vehicles/day`);
      lines.push(`Northbound ${fmtPct(s.nbPct)} · Southbound ${fmtPct(s.sbPct)}`);
      if (s.peakDay && s.phase !== "during") lines.push(`Busiest day: ${fmtDay(s.peakDay.date)} (${fmtPct(s.peakDay.pct)})`);
      lines.push(
        s.jamDays > 0 && s.congestedPct != null
          ? `Congested exit-hours: ${s.congestedPct.toFixed(1)}% vs ${s.congestedBasePct?.toFixed(1)}% normal (${fmtPts(s.congestedDiffPts)})`
          : "Congestion: no Waze history for these days",
      );
      return lines.join("<br/>");
    };
    return {
      grid: { left: 8, right: 52, top: 6, bottom: 40, containLabel: true },
      legend: { bottom: 0, data: PHASES.map((p) => phaseName(p, flank)) },
      xAxis: { type: "value", axisLabel: { formatter: (v: number) => `${v}%` }, splitLine: { show: true } },
      yAxis: {
        type: "category",
        data: windows,
        inverse: true,
        axisTick: { show: false },
        // The zero line: bars to the right are busier than normal days, to the left quieter.
        axisLine: { show: true, onZero: true, lineStyle: { color: chartTheme.isDark ? "rgba(244,241,234,0.35)" : "rgba(11,18,32,0.35)" } },
        axisLabel: { fontSize: 12, fontWeight: 600 },
      },
      tooltip: {
        trigger: "item",
        formatter: (p) => {
          const q = p as unknown as { seriesIndex: number; dataIndex: number };
          const s = stats.find((x) => x.window === windows[q.dataIndex] && x.phase === PHASES[q.seriesIndex]);
          return s ? tip(s) : "";
        },
      },
      series: PHASES.map((phase) => ({
        type: "bar" as const,
        name: phaseName(phase, flank),
        barGap: "12%",
        barCategoryGap: "28%",
        itemStyle: { color: colour[phase], borderRadius: 3 },
        emphasis: { focus: "series" as const },
        data: windows.map((w) => {
          const s = stats.find((x) => x.window === w && x.phase === phase);
          if (!s || s.pct == null) return { value: "-" }; // ECharts' empty value: no bar
          return {
            value: s.pct,
            label: { show: true, position: s.pct < 0 ? ("left" as const) : ("right" as const), formatter: fmtPct(s.pct), fontSize: 11 },
          };
        }),
      })),
    };
  }, [data, stats, chartTheme]);

  // ---------- Insights, all computed from the payload ----------
  const monthInsight = useMemo(() => {
    if (!data) return null;
    const full = data.years.filter((y) => y.full);
    if (full.length === 0) return null;
    const counts = new Map<number, number>();
    for (const y of full) counts.set(y.busiestMonth, (counts.get(y.busiestMonth) ?? 0) + 1);
    const [topMonth, topCount] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    const ranked = [...data.pooledMonths].sort((a, b) => a.rank - b.rank);
    const first = ranked[0];
    const second = ranked[1];
    const last = ranked[ranked.length - 1];
    const span = `${full[0].year}–${full[full.length - 1].year}`;
    return {
      lead: `${MONTHS_FULL[topMonth - 1]} was the busiest month in ${topCount} of ${full.length} full years (${span}).`,
      body: first && second && last
        ? `Averaged over those years, ${MONTHS_FULL[first.month - 1]} runs ${signed((first.index - 1) * 100)}% against its year's average day, ${MONTHS_FULL[second.month - 1]} ${signed((second.index - 1) * 100)}%; ${MONTHS_FULL[last.month - 1]} is the quietest (${signed((last.index - 1) * 100)}%).`
        : "",
    };
  }, [data]);

  const hourInsight = useMemo(() => {
    if (!data) return null;
    const perYear = data.peakHours.filter((p) => p.year != null && p.weekdays) as (PeakHours & { year: number; weekdays: NonNullable<HourStat> })[];
    const all = data.peakHours.find((p) => p.year == null);
    if (perYear.length === 0 || !all?.topCell) return null;
    return {
      lead: `Weekday peak hour: ${runs(perYear.map((p) => ({ year: p.year, v: p.weekdays.hour })), fmtHour)}.`,
      body: `Over the whole record the busiest hour of the week is ${ISO_DOW[all.topCell.dow]} at ${fmtHour(all.topCell.hour)} (${fmtInt(all.topCell.avg)} vehicles/hr).`,
    };
  }, [data]);

  const holidayInsight = useMemo(() => {
    if (!data || stats.length === 0) return null;
    const flank = data.method.flankDays;
    const around = stats.filter((s) => s.phase !== "during" && s.pct != null).sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0))[0];
    const during = stats.filter((s) => s.phase === "during" && s.pct != null);
    if (!around || during.length === 0) return null;
    const unit = around.window === "Long weekend" ? "long weekends" : "years";
    const lead = `Busiest around the holidays: the ${flank} days ${around.phase} ${around.window === "Long weekend" ? "long weekends" : around.window}, ${fmtPct(around.pct)} vs normal days${around.units ? ` (above normal in ${around.unitsAbove} of ${around.units} ${unit})` : ""}.`;
    const diffs = (p: Phase) => stats.filter((s) => s.phase === p && s.congestedDiffPts != null).map((s) => s.congestedDiffPts as number);
    const dd = diffs("during");
    const db = diffs("before");
    const congest = dd.length && db.length
      ? ` Congested Waze exit-hours change by ${fmtPts(Math.min(...dd))} to ${fmtPts(Math.max(...dd))} during them and ${fmtPts(Math.min(...db))} to ${fmtPts(Math.max(...db))} on the days before.`
      : "";
    return {
      lead,
      body: `The holidays themselves are quieter: ${during.map((s) => `${s.window} ${fmtPct(s.pct)}`).join(", ")}.${congest}`,
    };
  }, [data, stats]);

  const partialYears = data ? data.years.filter((y) => !y.full).map((y) => y.year) : [];
  const info = data
    ? `The whole record, ${fmtDay(data.method.recordFrom)} to ${fmtDay(data.method.recordTo)}, whatever the Range or filters: a seasonal pattern needs every year, and a 3- or 12-month Range holds each month and each holiday once. Vehicle entries on the whole corridor, every plaza and class. ` +
      `Months: average entries per day in each calendar month; ★ marks each year's busiest month${partialYears.length ? ` (${partialYears.join(", ")}: so far, as the record ends partway)` : ""}. "vs year average" colours each month against its own year, so growth between years does not hide the season. ` +
      `Holiday windows use the real holiday dates: Holy Week = Maundy Thursday to Easter Sunday, Undas = 31 Oct–2 Nov, Christmas / New Year = 24 Dec–1 Jan, a long weekend = ${data.method.longWeekendMinDays} or more days off in a row (weekend plus holiday). "Before" and "after" are the ${data.method.flankDays} days either side, when people leave and come back. ` +
      `Each day is compared with the median of normal days of the same weekday within ±${data.method.baselineWindowDays} days (not a holiday or the day either side, not near another window, not an Arena show night; at least ${data.method.minBaselineDays}). ` +
      `Congested = a Waze exit-hour on the expressway slower than ${data.method.congestedBelowKmh} km/h${data.method.jamTo ? `, history to ${fmtDay(data.method.jamTo)}` : ""}.`
    : "Average entries per day by month and year, the peak hour by year, and traffic around holidays against normal days.";

  const yearOptions = [{ label: "All years", value: "all" }, ...(data?.holidays.years ?? []).map((y) => ({ label: String(y), value: String(y) }))];
  const heatHeight = Math.max(170, yearsShown.length * 34 + 32);

  return (
    <article className={`${styles.chartCard} nct-span-full`}>
      <div className={styles.chartHead}>
        <div className="nc-head-main">
          <CardIcon icon={CalendarRange} />
          <div className={styles.headText}>
            <h3>Seasonal Peak Periods<InfoTooltip text={info} /></h3>
          </div>
        </div>
        <div className="nct-head-tools">
          <div className={styles.segmented} role="group" aria-label="Colour the months by">
            {([["volume", "Vehicles/day"], ["index", "vs year average"]] as const).map(([k, label]) => (
              <button key={k} className={colorMode === k ? "active" : ""} aria-pressed={colorMode === k} onClick={() => setColorMode(k)}>
                {label}
              </button>
            ))}
          </div>
          <CustomSelect prefix="Holidays" value={year} options={yearOptions} onChange={setYear} disabled={!data} />
        </div>
      </div>

      {loading && !data ? (
        <div className={styles.chartBody}><ChartSkeleton /></div>
      ) : error && !data ? (
        <div className="nct-state-slot"><StateNote kind="error" role="alert">{error}</StateNote></div>
      ) : !data || !heat ? (
        <div className="nct-state-slot"><StateNote kind="nodata">No traffic record to build seasonal peaks from.</StateNote></div>
      ) : (
        <>
          <div className="nct-split">
            <div>
              <div className="nct-caption" style={{ marginBottom: 6 }}>Average vehicles per day, by month</div>
              <DashboardChart option={heat.option} height={heatHeight} onChartReady={(c) => { heatChart.current = c; }} />
              <RampKey
                colors={heatRamp(chartTheme)}
                min={heat.min}
                max={heat.max}
                format={(v) => (colorMode === "volume" ? heatValue(v, "vehicles/day", 0) : `${v.toFixed(3)}× the year's average day`)}
                lowLabel="Quieter"
                highLabel="Busier"
                onScrub={scrubHeatmap(heatChart, heat.min, heat.max)}
              />
              <div className="nct-table-wrap" style={{ marginTop: 10 }}>
                <table className="nct-table">
                  <thead>
                    <tr><th>Peak hour</th><th>Weekdays</th><th>Weekends</th><th>Fridays</th><th>Busiest hour of the week</th></tr>
                  </thead>
                  <tbody>
                    {data.peakHours.map((p) => {
                      const cell = (h: HourStat) => (h ? <>{fmtHour(h.hour)} <span className="dim">{fmtInt(h.avg)}/hr</span></> : "—");
                      const partial = p.year != null && data.years.find((y) => y.year === p.year)?.full === false;
                      return (
                        <tr key={p.year ?? "all"}>
                          <td className="strong">{p.year == null ? "All years" : `${p.year}${partial ? " (part)" : ""}`}</td>
                          <td>{cell(p.weekdays)}</td>
                          <td>{cell(p.weekends)}</td>
                          <td>{cell(p.friday)}</td>
                          <td>{p.topCell ? `${ISO_DOW[p.topCell.dow]} ${fmtHour(p.topCell.hour)}` : "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
            <div>
              <div className="nct-caption" style={{ marginBottom: 6 }}>
                Holiday windows vs normal days{year !== "all" ? `, ${year}` : data.holidays.years.length ? `, ${data.holidays.years[0]}–${data.holidays.years[data.holidays.years.length - 1]}` : ""}
              </div>
              {holiday
                ? <DashboardChart option={holiday} height={320} />
                : <div className="nct-state-slot"><StateNote kind="nodata">No holiday window falls wholly inside the record for {year}.</StateNote></div>}
            </div>
          </div>
          {monthInsight && <CardInsight lead={monthInsight.lead}>{monthInsight.body}</CardInsight>}
          {hourInsight && <CardInsight lead={hourInsight.lead}>{hourInsight.body}</CardInsight>}
          {holidayInsight && <CardInsight lead={holidayInsight.lead}>{holidayInsight.body}</CardInsight>}
        </>
      )}
    </article>
  );
}
