"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { cachedJson } from "../../../lib/cached-json";
import { attachCategoryClick } from "../../../lib/chart-click";
import { useChartTheme, applyChartTheme, liftDarkText, seriesRamp, seriesPair, seriesNominal } from "../../../lib/chart-theme";
import { useNlexExits } from "../../../lib/nlex-exits";
import { createExitLookup, postRangeForBin, SOUTH_OF_CORRIDOR_BIN } from "../../../lib/exit-lookup";
import ReactECharts from "echarts-for-react";
import type { EChartsOption } from "echarts";
import { AlertTriangle, ArrowDownWideNarrow, ArrowUpNarrowWide, CloudRain, Grid3x3, HeartPulse, ListOrdered, MapPin, Timer, Siren, TrendingUp } from "lucide-react";
import DashboardChart from "../../../components/dashboard/DashboardChart";
import ChartSkeleton, { KpiSkeleton } from "../../../components/dashboard/ChartSkeleton";
import CustomSelect from "../../../components/dashboard/CustomSelect";
import PageHeader from "../../../components/dashboard/PageHeader";
import ModeTabLabel, { modeIndex } from "../../../components/dashboard/ModeTabLabel";
import { HourDayHeatmap, type HeatCell } from "../../../components/dashboard/IncidentHeatmaps";
import { areaFade } from "../../../lib/chart-kit";
import PredictiveIncidentChart from "../../../components/dashboard/PredictiveIncidentChart";
import PredictiveCorridorChart from "../../../components/dashboard/PredictiveCorridorChart";
import BreakdownResponseModel from "../../../components/dashboard/BreakdownResponseModel";
import PrescriptiveDeploymentPanel from "../../../components/dashboard/PrescriptiveDeploymentPanel";
import PatrolAlertWindowPanel from "../../../components/dashboard/PatrolAlertWindowPanel";
import ClearanceResponsePanel from "../../../components/dashboard/ClearanceResponsePanel";
import InfoTooltip from "../../../components/dashboard/InfoTooltip";
import EventBreakdownPanel from "../../../components/dashboard/EventBreakdownPanel";
import CrashExposureRatesCard from "../../../components/dashboard/CrashExposureRatesCard";
import AccidentsByTrafficStateCard from "../../../components/dashboard/AccidentsByTrafficStateCard";
import IncidentRiskDriversPanel from "../../../components/dashboard/IncidentRiskDriversPanel";
import DateRangePicker from "../traffic/components/DateRangePicker";
import { rangeDays, grainBlockedReason, bestGrainFor, bucketLabelFor, timeAxisLabels, weekOfLabel, yearBucket } from "../../../lib/granularity";
import styles from "../traffic/traffic.module.css";
import CountUpValue from "../../../components/dashboard/CountUpValue";
import { useRainEffect, isClear, METHOD_NOTE } from "../../../lib/rain-effect";
import { CardIcon, CardInsight } from "../../../components/dashboard/CardBits";
import FilterChips, { rangeText, type FilterChip } from "../../../components/dashboard/FilterChips";
import { SortHead, useSortedRows, type SortCol } from "../../../components/dashboard/SortableTable";
import { SERVER_UNREACHABLE } from "../../../lib/server-status";

const BACKEND = process.env.NEXT_PUBLIC_BACKEND_URL ?? "http://localhost:4000";


const DOW_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/** Full day names, for tooltips, pop-up titles and sentences; the grid's axis keeps the short ones. */
const DOW_FULL = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const DOW_ORDER = [1, 2, 3, 4, 5, 6, 0];

const SOURCE_LABEL: Record<"accident" | "breakdown", string> = {
  accident: "Accidents",
  breakdown: "Breakdowns",
};

const RANGE_LABEL: Record<RangeMode, string> = { "3": "3 mo", "12": "12 mo", all: "All", custom: "Custom" };

// ---------- Data contract ----------
/** The three rankings the analytics endpoint returns, in the order shown. */
const CAUSE_MODES = ["Accident causes", "Breakdown causes", "Types"] as const;
type CauseMode = (typeof CAUSE_MODES)[number];

type Analytics = {
  range: { from: string; to: string };
  meta: { minDate: string; maxDate: string };
  kpis: {
    totalIncidents: number;
    prevTotalIncidents: number;
    injuries: number;
    fatalities: number;
    // Breakdown-only: accidents have no per-dispatch record to measure this
    // from, so they contribute nothing here rather than a fabricated value.
    // Replaced the old single avgResponseMin, which conflated accidents and
    // breakdowns despite having no accident-side data behind it at all.
    avgTimeToFirstResponder: { min: number | null; medianMin?: number | null; p90Min?: number | null; n: number; totalBreakdowns: number };
    /** Time to clear (MTTC), by type, with how many incidents carry the times (K9, K15). */
    mttc?: {
      overallMin: number | null;
      accident?: { meanMin: number | null; medianMin: number | null; p90Min: number | null };
      breakdown?: { meanMin: number | null; medianMin: number | null; p90Min: number | null };
      coverage: { pctValid: number | null };
    };
    rainyCrashes: number;
    weatherKnown: number;
  };
  dailyTrend: { d: string; accident: number; breakdown: number }[];
  hotspots: {
    km_bin: number; total: number; accident: number; breakdown: number; injuries: number; fatalities: number;
    /** Road length the stretch covers (measured km) and incidents per km of it; null for the group south of Km 12. */
    length_km?: number | null; per_km?: number | null;
  }[];
  // accident/breakdown split the cell's total (v); optional so an older cached response still draws.
  heatmap: { dow: number; hour: number; v: number; accident?: number; breakdown?: number }[];
  /* The API splits causes in two. Accidents are logged against a driver or
     road cause, breakdowns against a mechanical fault, and the service keeps
     them as separate rankings on purpose -- "a different vocabulary entirely",
     as it puts it -- so one list would rank flat tyres against tailgating.

     This page asked for `causes`, which the API stopped sending, and read
     `.length` off undefined on first render. */
  accidentCauses: { label: string; total: number; injuries: number; fatalities: number }[];
  /* No injuries or fatalities: the breakdown table has neither column, so the API sends label, mainCause and total
     only, and the tooltip and pop-up printed "NaN injured" (21 Nov 2026, audit P8-14). Optional, shown as n/a. */
  breakdownCauses: { label: string; total: number; injuries?: number; fatalities?: number }[];
  types: { label: string; total: number; injuries: number; fatalities: number }[];
  weather: {
    wetHours: number;
    dryHours: number;
    incidents: { wet: Record<"accident" | "breakdown", number>; dry: Record<"accident" | "breakdown", number> };
    /** The same comparison per day of week (0 = Sunday) x hour, for the card's Day and Hour filters. */
    cells?: WeatherCell[];
    jam: { wet: { speed: number; jam_level: number } | null; dry: { speed: number; jam_level: number } | null };
    /** Wet/dry hours and incidents by weekday x hour (dow 0 = Sunday), for the Dry vs Wet slice. */
    byHourDow?: {
      exposure: { dow: number; hour: number; wet: boolean; hours: number }[];
      incidents: { dow: number; hour: number; wet: boolean; src: "accident" | "breakdown"; n: number }[];
    };
  };
};

type WeatherCell = {
  dow: number; hour: number; wetHours: number; dryHours: number;
  wetAccident: number; wetBreakdown: number; dryAccident: number; dryBreakdown: number;
};
/** Dry vs Wet card's own filters: a day (0 = Sunday, as the API numbers them) or a day group, and an hour. */
type WxDay = "all" | "weekday" | "weekend" | `${number}`;
type WxHour = "all" | `${number}`;

type Granularity = "daily" | "weekly" | "monthly" | "yearly";
type RangeMode = "3" | "12" | "all" | "custom";
type WeatherFilter = "all" | "dry" | "wet";
/** Matches the source enum the incident endpoint validates against. */
type SourceFilter = "all" | "accident" | "breakdown";
type Detail = { title: string; subtitle?: string; rows: [string, string][]; note?: string };

// ---------- Formatting ----------
const fmtInt = (n: number) => Math.round(n).toLocaleString("en-US");
/** A count that may be absent: "n/a" rather than "NaN"; a real 0 stays 0. */
const fmtCount = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "n/a" : fmtInt(n));
const fmt1 = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmtHour = (h: number) => (h === 0 ? "12 AM" : h < 12 ? `${h} AM` : h === 12 ? "12 PM" : `${h - 12} PM`);
const fmtPct = (p: number) => `${p >= 0 ? "+" : ""}${p.toFixed(1)}%`;
/* A hotspot bin is already an official km post (the backend bins on them; lib/exit-lookup.ts), so it is
   labelled with its posts: Km 12–14, Km 15–19 … and "South of Km 12" for records before Balintawak, where
   NLEX has no posts. Never a Km 0. */
const kmLabel = (bin: number) => (bin === SOUTH_OF_CORRIDOR_BIN ? `South of Km ${postRangeForBin(bin).replace("below ", "")}` : `Km ${postRangeForBin(bin)}`);
/** Kept for its callers: the label already is the roadside km post, so there is nothing to put beside it. */
const kmLabelBoth = kmLabel;
/* Hotspots ranked by incidents per km of road, highest first (17 Nov 2026). The stretches are not equal: Km 12–14
   is the first three posts (3.4 km of road) and the last stops at Sta. Ines, so a raw count favoured the longer
   ones. The group south of Km 12 has no length and goes last. With no per-km figure from the API, by count. */
const rankHotspots = <T extends { total: number; per_km?: number | null }>(rows: T[]): T[] =>
  [...rows].sort((a, b) => (b.per_km ?? -1) - (a.per_km ?? -1) || b.total - a.total);
/** A local calendar date as YYYY-MM-DD. toISOString() gives the UTC date, which in Manila (UTC+8) is the day
    before for a local midnight: Monday 26 May 2025 came out as "2025-05-25" (17 Nov 2026). */
const localIso = (dt: Date) =>
  `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
const weekdayOf = (dateStr: string) =>
  new Date(`${dateStr}T00:00:00`).toLocaleDateString("en-US", { weekday: "long" });

/* The hour x day grid and the type breakdown under it. Hover state lives here, not on the page: a hover that
   re-rendered the whole tab handed every chart on it fresh click handlers, and echarts-for-react rebuilds a
   chart whose handlers change. Here only the breakdown re-renders; the grid itself is memoised. */
function HeatmapWithBreakdown({
  heatmap,
  range,
  renderMix,
}: {
  heatmap: Analytics["heatmap"];
  range: Analytics["range"];
  renderMix: (focus: { cell: HeatCell; pinned: boolean } | null, clearPin: () => void) => ReactNode;
}) {
  const [hover, setHover] = useState<HeatCell | null>(null);
  const [pin, setPin] = useState<HeatCell | null>(null);
  // Clicking the kept cell again lets it go.
  const pick = useCallback((c: HeatCell) => setPin((p) => (p && p.dow === c.dow && p.hour === c.hour ? null : c)), []);
  const clearPin = useCallback(() => setPin(null), []);
  // A new Range or filter is a new grid: a kept cell from the old one would describe numbers no longer shown.
  useEffect(() => setPin(null), [heatmap]);
  const focus = hover ? { cell: hover, pinned: !!pin && pin.dow === hover.dow && pin.hour === hover.hour } : pin ? { cell: pin, pinned: true } : null;
  return (
    <>
      <HourDayHeatmap heatmap={heatmap} range={range} onHoverCell={setHover} onPickCell={pick} />
      {renderMix(focus, clearPin)}
    </>
  );
}

function weekStart(dateStr: string): string {
  const dt = new Date(`${dateStr}T00:00:00`);
  dt.setDate(dt.getDate() - ((dt.getDay() + 6) % 7));
  return localIso(dt);
}

export default function IncidentPage() {
  // Chart furniture follows the active theme; series hues stay fixed.
  const chartTheme = useChartTheme();
  // Brighter axis/legend text for dark mode on this tab (feature test IN-9).
  const frameTheme = liftDarkText(chartTheme);

  // km -> nearest exit, built once and used everywhere a km value is shown.
  const { exits } = useNlexExits();
  const exitAt = useMemo(() => createExitLookup(exits), [exits]);
  /** "Km 0–4 · Balintawak": the segment label with its nearest exit. */
  const segLabel = (bin: number) => {
    const n = exitAt.nameForBin(bin);
    return n ? `${kmLabelBoth(bin)} · ${n}` : kmLabelBoth(bin);
  };

  /* This tab's colour family. The ramp is ordinal — lightest to darkest — and
     both modes are selected steps validated against their own surface, not an
     automatic flip. A pair of nominal series takes the outer two steps, which is
     where the separation margin lives. See lib/chart-theme. */
  const RAMP = seriesRamp("incident", chartTheme);
  // The three incident types have no order between them, so they take hues
  // rather than three steps of one. See seriesNominal.
  const TYPE_HUES = seriesNominal("incident", chartTheme);
  const [PAIR_A, PAIR_B] = seriesPair("incident", chartTheme);
  const SEQ = [chartTheme.seqLightest, ...RAMP];
  const [activeTab, setActiveTab] = useState<"Descriptive" | "Predictive" | "Prescriptive">("Descriptive");

  // Global filters
  const [rangeMode, setRangeMode] = useState<RangeMode>("12");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [weather, setWeather] = useState<WeatherFilter>("all");
  // Rain's like-for-like association with crash rates (9 Nov 2026), shown once Dry or Wet is chosen.
  const rainEffect = useRainEffect(weather !== "all");
  const [source, setSource] = useState<SourceFilter>("all");

  // Chart-local interactivity
  const [hotspotSort, setHotspotSort] = useState<"desc" | "asc">("desc");
  const [causeSort, setCauseSort] = useState<"desc" | "asc">("desc");
  const [grain, setGrain] = useState<Granularity>("monthly");
  const [causeMode, setCauseMode] = useState<CauseMode>("Accident causes");
  /* The Incident type filter now empties the other table's rankings (17 Nov 2026), so the Causes card moves to a
     ranking that has rows instead of opening empty. */
  useEffect(() => {
    if (source === "breakdown" && causeMode !== "Breakdown causes") setCauseMode("Breakdown causes");
    else if (source === "accident" && causeMode === "Breakdown causes") setCauseMode("Accident causes");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source]);
  const [allHotspotsOpen, setAllHotspotsOpen] = useState(false);
  // Dry vs Wet card: narrow the comparison to a day and/or hour (19 Oct 2026, testers IN-7).
  const [wxDay, setWxDay] = useState<WxDay>("all");
  const [wxHour, setWxHour] = useState<WxHour>("all");
  const [detail, setDetail] = useState<Detail | null>(null);

  // Earliest observed / latest forecast date reported by the predictive
  // endpoint. Lifted from PredictiveIncidentChart's first response so the
  // Range control's Custom date picker can be bounded by it.
  const [predictiveDataBounds, setPredictiveDataBounds] = useState<{ minDate: string; maxDate: string } | null>(null);

  // Whether the predictive endpoint's current Range has any scored rows for
  // Weather to filter.
  const [weatherApplicable, setWeatherApplicable] = useState(true);

  // Restore the view the hourly drill-down was opened from
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const t = q.get("tab");
    if (t && ["Descriptive", "Predictive", "Prescriptive"].includes(t)) setActiveTab(t as typeof activeTab);
    const w = q.get("weather");
    if (w === "all" || w === "dry" || w === "wet") setWeather(w);
    const f = q.get("from");
    const t2 = q.get("to");
    if (f && t2) { setCustomFrom(f); setCustomTo(t2); setRangeMode("custom"); return; }
    const m = q.get("months");
    if (m === "3" || m === "12" || m === "all") setRangeMode(m);
  }, []);

  const [data, setData] = useState<Analytics | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // Bumped by the KPI strip's Try again: refetches the same query.
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (rangeMode === "custom" && (!customFrom || !customTo)) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    const qs = new URLSearchParams();
    if (rangeMode === "custom") {
      qs.set("from", customFrom);
      qs.set("to", customTo);
    } else {
      qs.set("months", rangeMode);
    }
    if (weather !== "all") qs.set("weather", weather);
    if (source !== "all") qs.set("source", source);
    // Memoised per query string: switching tabs or returning to this page
    // renders from memory instead of refetching. Five minutes, refreshed
    // quietly in the background once stale. See lib/cached-json.
    /* A deadline on the request (19 Oct 2026, testers IN-2). With the backend's database pool stuck, the
       request never settled and every KPI tile sat on its skeleton, or on "No data" and a dash after a
       failure, with nothing to say why. Now it fails after a deadline (see below; an uncached "All" measures about 7 s) and
       the strip says so, with Try again. The deadline is this effect's own, raced against the request:
       cachedJson shares one fetch per URL, so an abort signal passed in would abort it for every caller
       waiting on it (the deployment panel reads the same URL), and a re-run that joined the fetch in flight
       would have no deadline at all once the first run's timer was cleared. The shared fetch is never aborted. */
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      // 125 s: just past the backend's own 120 s query limit. At 45 s a cold Weather = Dry or Wet (59-61 s on
      // 2 Nov 2026) gave up before the server could answer.
      deadline = setTimeout(() => reject(new Error("The incident analytics request timed out")), 125_000);
    });
    Promise.race([cachedJson<{ success: boolean; message?: string; data: Analytics }>(`${BACKEND}/api/incident/analytics?${qs}`, 5 * 60_000), timeout])
      .then((json) => {
        if (cancelled) return;
        if (!json.success) throw new Error(json.message ?? "Request failed");
        setData(json.data);
      })
      .catch((e) => {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : "Failed to load");
      })
      .finally(() => {
        clearTimeout(deadline);
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      clearTimeout(deadline);
    };
  }, [rangeMode, customFrom, customTo, weather, source, reloadKey]);

  /* How long a window is on screen, and what that allows.

     Measured from the range the API resolved rather than the raw custom inputs,
     so the 3-month and 12-month presets are governed by the same rule. */
  const spanDays = rangeDays(data?.range.from, data?.range.to);

  // A grain that stops being possible is demoted rather than left selected: the
  // control disables it, so without this the chart would sit on an impossible
  // bucket with no way to change it.
  useEffect(() => {
    if (spanDays == null) return;
    if (grainBlockedReason(grain, spanDays)) {
      setGrain(bestGrainFor(spanDays, false) as typeof grain);
    }
  }, [spanDays, grain]);

  // ---------- Derived ----------
  const derived = useMemo(() => {
    if (!data) return null;
    const { kpis, hotspots, weather: wx } = data;
    // null, not 0: with no prior-period incidents there is nothing to compare
    // against, and "+0.0%" would claim the count was flat.
    const deltaPct =
      kpis.prevTotalIncidents > 0
        ? ((kpis.totalIncidents - kpis.prevTotalIncidents) / kpis.prevTotalIncidents) * 100
        : null;
    const hotspotTotal = hotspots.reduce((s, h) => s + h.total, 0);
    const topHotspot = rankHotspots(hotspots)[0] ?? null;

    // Crash rate per day of each weather, wet vs dry (crashes = road + moto).
    // Exposure-normalized: wet hours are far rarer than dry, so raw counts can't be compared.
    const wetCrashes = wx.incidents.wet.accident;
    const dryCrashes = wx.incidents.dry.accident;
    const wetRate = wx.wetHours > 0 ? (wetCrashes / wx.wetHours) * 24 : 0;
    const dryRate = wx.dryHours > 0 ? (dryCrashes / wx.dryHours) * 24 : 0;

    /* The wet-vs-dry multiplier needs both sides. The API used to apply the
       Weather filter to the incident counts but not to the hours of exposure,
       so under Wet or Dry one side was always zero, and this tile was blanked
       with "set Weather to All". Since 17 Oct the API keeps this one block
       whole whatever Weather says (it IS the wet-vs-dry comparison), so the
       tile now answers under every Weather setting (19 Oct 2026, testers IN-2).
       Accidents-only still: choosing Breakdowns removes every crash. When it is
       genuinely empty, say which reason it is. */
    let rainMultiplier: number | null = null;
    let rainEmptyReason: string | null = null;
    if (source === "breakdown") rainEmptyReason = "Counts crashes only: Incident type is set to Breakdowns";
    else if (wx.wetHours === 0) rainEmptyReason = "No wet hours in this Range";
    else if (wx.dryHours === 0) rainEmptyReason = "No dry hours in this Range";
    else if (dryRate === 0) rainEmptyReason = "No crashes in dry hours to compare against";
    else rainMultiplier = wetRate / dryRate;

    /* Same hour of day on both sides (2 Nov 2026). Rain falls mostly in the afternoon, when traffic and crashes peak
       whatever the weather, so the plain ratio partly measured the time of day: 1.19x over 12 months, 1.02x with the
       hour held fixed. Each wet hour is now set against the dry crash rate of that same hour of the day: observed wet
       crashes over the crashes those wet hours would have had at their own hours' dry rate. Falls back to the plain
       ratio when the API sends no per-hour cells. */
    let rainSameHour = false;
    /* 95% interval (fix list A13, 2 Nov 2026), approximate, on the log scale. Plain ratio: exp(ln RR +/- 1.96
       sqrt(1/n_wet + 1/n_dry)). Same-hour ratio: the expected count is built from the dry crashes, so its own Poisson
       variance, sum of (wet hours / dry hours)^2 x dry crashes per hour, is added to 1/observed. */
    let rainLo: number | null = null;
    let rainHi: number | null = null;
    /* The tile's hint states the rates its headline compares (17 Nov 2026). It printed the plain per-day rates
       (15.5 vs 13.1 crashes a day over 12 months, 1.18x) under a same-hour headline of 1.01x. With the hour held
       fixed: crashes per day in the rain hours, against what those same hours of the day see when dry. */
    let sameHourWetRate: number | null = null;
    let sameHourDryRate: number | null = null;
    const ci = (r: number, varLog: number) => {
      const half = 1.96 * Math.sqrt(varLog);
      rainLo = Math.exp(Math.log(r) - half);
      rainHi = Math.exp(Math.log(r) + half);
    };
    if (rainMultiplier != null && wetCrashes > 0 && dryCrashes > 0) ci(rainMultiplier, 1 / wetCrashes + 1 / dryCrashes);
    if (rainMultiplier != null && Array.isArray(wx.cells) && wx.cells.length > 0) {
      const byHour = new Map<number, { wetH: number; dryH: number; wetA: number; dryA: number }>();
      for (const c of wx.cells) {
        const b = byHour.get(c.hour) ?? { wetH: 0, dryH: 0, wetA: 0, dryA: 0 };
        b.wetH += c.wetHours; b.dryH += c.dryHours; b.wetA += c.wetAccident; b.dryA += c.dryAccident;
        byHour.set(c.hour, b);
      }
      let observed = 0;
      let expected = 0;
      let varExpected = 0;
      let wetHoursMatched = 0;
      for (const b of byHour.values()) {
        if (b.wetH === 0 || b.dryH === 0) continue;
        observed += b.wetA;
        expected += b.wetH * (b.dryA / b.dryH);
        varExpected += (b.wetH / b.dryH) ** 2 * b.dryA;
        wetHoursMatched += b.wetH;
      }
      if (expected > 0) {
        rainMultiplier = observed / expected;
        rainSameHour = true;
        sameHourWetRate = (observed / wetHoursMatched) * 24;
        sameHourDryRate = (expected / wetHoursMatched) * 24;
        rainLo = rainHi = null;
        if (observed > 0) ci(rainMultiplier, 1 / observed + varExpected / expected ** 2);
      }
    }

    return {
      deltaPct, topHotspot, hotspotTotal, wetRate, dryRate, rainMultiplier, rainEmptyReason, rainSameHour,
      rainLo: rainLo as number | null, rainHi: rainHi as number | null,
      sameHourWetRate: sameHourWetRate as number | null, sameHourDryRate: sameHourDryRate as number | null,
    };
  }, [data, source]);

    // ---------- Trend ----------
  type TrendRow = { label: string; accident: number; breakdown: number; total: number };
  const trendRows = useMemo<TrendRow[]>(() => {
    if (!data) return [];
    if (grain === "yearly") {
      /* An average per day of each year (2 Dec 2026, user choice), over the calendar days of the year inside the range,
         so 2026 (to 24 May) sits fairly beside whole years and a day with no incident still counts as a day. */
      const byYear = new Map<string, { accident: number; breakdown: number }>();
      for (const r of data.dailyTrend) {
        const y = r.d.slice(0, 4);
        const cur = byYear.get(y) ?? { accident: 0, breakdown: 0 };
        byYear.set(y, { accident: cur.accident + r.accident, breakdown: cur.breakdown + r.breakdown });
      }
      return [...byYear.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(([y, v]) => {
        const { days, label } = yearBucket(y, data.range.from, data.range.to);
        if (days <= 0) return [];
        const accident = v.accident / days, breakdown = v.breakdown / days;
        return [{ label, accident, breakdown, total: accident + breakdown }];
      });
    }
    const keyOf = grain === "daily" ? (d: string) => d : grain === "weekly" ? weekStart : (d: string) => d.slice(0, 7);
    const acc = new Map<string, { accident: number; breakdown: number }>();
    for (const r of data.dailyTrend) {
      const k = keyOf(r.d);
      const cur = acc.get(k) ?? { accident: 0, breakdown: 0 };
      acc.set(k, { accident: cur.accident + r.accident, breakdown: cur.breakdown + r.breakdown });
    }
    const rows = [...acc.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([label, v]) => ({ label, ...v, total: v.accident + v.breakdown }));
    if (grain === "daily" || rows.length < 3) return rows;

    /* A bucket at either end is only drawn if the data covers the whole of it.
       The first and last buckets are the ones a range boundary can cut in half,
       and a half-month summed against whole months plots as a collapse. Which
       days a bucket spans is derived from the calendar, not from how many rows
       happen to be present, because a day with no incident has no row. */
    const dates = data.dailyTrend.map((r) => r.d).sort();
    const firstDay = dates[0];
    const lastDay = dates[dates.length - 1];
    const spanOf = (key: string): [string, string] => {
      if (grain === "weekly") {
        const start = new Date(`${key}T00:00`);
        const end = new Date(start);
        end.setDate(end.getDate() + 6);
        return [key, localIso(end)];
      }
      const [y, m] = key.split("-").map(Number);
      return [`${key}-01`, localIso(new Date(y, m, 0))];
    };
    const whole = (key: string) => {
      const [s0, e0] = spanOf(key);
      return s0 >= firstDay && e0 <= lastDay;
    };
    let lo = 0;
    let hi = rows.length - 1;
    if (!whole(rows[lo].label)) lo += 1;
    if (hi > lo && !whole(rows[hi].label)) hi -= 1;
    return rows.slice(lo, hi + 1);
  }, [data, grain]);

  const trendOption = useMemo<EChartsOption | null>(() => {
    if (trendRows.length === 0) return null;
    const labels = trendRows.map((r) => r.label);
    const timeAxis = timeAxisLabels(labels, grain);

    /* Small multiples, one panel per type, rather than three lines on one
       scale.

       Stacked vehicles run around 900 a month, road crashes around 150 and
       motorcycle crashes around 10. On a single linear axis the top series
       fills the plot and the other two lie flat on the floor - two of the
       three series were drawn but could not be read, and the chart had 1264
       by 384 pixels in which to fail at it. Giving each its own y-axis makes
       all three legible, and the axis labels still carry the magnitude
       difference that the shared scale used to show.

       Same three series, same values, same buckets. Only the arrangement. */
    const PANELS = [
      { name: "Accidents", key: "accident" as const, color: TYPE_HUES[0] },
      { name: "Breakdowns", key: "breakdown" as const, color: TYPE_HUES[2] },
    ];

    // Laid out in the chart's own pixels so the three panels divide the height
    // evenly whatever the card is given.
    // TOP was 22: with the controls moved into a strip above the chart (19 Nov 2026), the first panel's title sat
    // right under the strip's rule, so it gets a little more room.
    const TOP = 38, BOTTOM = 34, GAP = 30;
    const panelH = Math.max(46, (384 - TOP - BOTTOM - GAP * (PANELS.length - 1)) / PANELS.length);
    const topOf = (i: number) => TOP + i * (panelH + GAP);
    const last = PANELS.length - 1;

    return {
      /* One title per panel, in the series' own colour: it names the panel
         where the reader is already looking, which a legend at the foot of a
         stack of three cannot do. */
      title: PANELS.map((p, i) => ({
        text: p.name,
        left: 56,
        top: topOf(i) - 17,
        textStyle: { fontSize: 11, fontWeight: 600 as const, color: p.color },
      })),
      grid: PANELS.map((_, i) => ({ left: 56, right: 18, top: topOf(i), height: panelH })),
      xAxis: PANELS.map((_, i) => ({
        gridIndex: i,
        type: "category" as const,
        data: labels,
        axisTick: { show: false },
        axisLine: { lineStyle: { color: chartTheme.axis } },
        // Only the bottom panel carries dates; three copies of the same axis
        // is noise, and it costs the panels the height instead.
        axisLabel:
          i === last
            ? { formatter: timeAxis.formatter, interval: timeAxis.interval, hideOverlap: true }
            : { show: false },
      })),
      yAxis: PANELS.map((_, i) => ({
        gridIndex: i,
        type: "value" as const,
        splitNumber: 2,
        axisLabel: { formatter: (v: number) => fmtInt(v) },
        splitLine: { lineStyle: { color: chartTheme.split } },
      })),
      tooltip: {
        trigger: "axis" as const,
        axisPointer: {
          // Linked, so hovering any panel marks the same month in all three.
          link: [{ xAxisIndex: "all" }],
          label: { formatter: (o) => bucketLabelFor(grain)(String((o as { value: unknown }).value)) },
        },
        valueFormatter: (v) => (v == null ? "—" : grain === "yearly" ? `${Number(v).toFixed(1)} incidents a day` : `${fmtInt(Number(v))} incidents`),
      },
      axisPointer: { link: [{ xAxisIndex: "all" }] },
      series: PANELS.map((p, i) => ({
        name: p.name,
        type: "line" as const,
        xAxisIndex: i,
        yAxisIndex: i,
        data: trendRows.map((r) => r[p.key]),
        // A handful of yearly points reads better as marked points than as a bare line.
        symbol: grain === "yearly" ? ("circle" as const) : ("none" as const),
        symbolSize: 7,
        smooth: true,
        itemStyle: { color: p.color },
        lineStyle: { width: 2, color: p.color },
        // A soft fill under each line: with three separate panels the shape is
        // the message, and the fill makes it legible at 90px tall. Night
        // Corridor kit: fades from 28% at the line to nothing at the base.
        areaStyle: areaFade(p.color) as never,
      })),
    };
  }, [trendRows, grain, chartTheme, TYPE_HUES]);

  const hotspotChart = useMemo<{ option: EChartsOption; rows: Analytics["hotspots"] } | null>(() => {
    if (!data || data.hotspots.length === 0) return null;
    /* Incidents per km of road (17 Nov 2026): the stretches differ in length, so a count put the longer ones on
       top. The group south of Km 12 has no length to divide by; it stays in the full ranking. */
    const ranked = rankHotspots(data.hotspots);
    const measured = ranked.filter((r) => r.per_km != null);
    const perKm = measured.length > 0;
    const top = (perKm ? measured : ranked).slice(0, 10);
    const valueOf = (r: Analytics["hotspots"][number]) => (perKm ? (r.per_km as number) : r.total);
    const display = hotspotSort === "desc" ? [...top].reverse() : [...top];
    const maxV = top[0] ? valueOf(top[0]) : 1;
    const located = data.hotspots.reduce((s, r) => s + r.total, 0);
    const labelInk = chartTheme.isDark ? "#e6edf9" : "#10213f";
    return {
      rows: display,
      option: {
        /* Laid out like Traffic's Volume by Plaza (19 Nov 2026): one line per stretch (the km range, then the exit
           it sits nearest in a second, muted column), a track behind each bar and its figure printed at the end,
           so no value axis. The two-line labels it replaced were crowded into each other. */
        grid: { left: 238, right: 140, top: 4, bottom: 4 },
        xAxis: { type: "value", axisLabel: { show: false }, splitLine: { show: false }, axisLine: { show: false }, axisTick: { show: false } },
        yAxis: {
          type: "category",
          data: display.map((r) => kmLabel(r.km_bin)),
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: {
            interval: 0,
            align: "left",
            margin: 230,
            formatter: (_v: string, i: number) => {
              const r = display[i];
              const n = exitAt.nameForBin(r.km_bin) ?? "";
              return `{k|${kmLabelBoth(r.km_bin)}}{n|${n.length > 24 ? `${n.slice(0, 23)}…` : n}}`;
            },
            rich: { k: { width: 74, fontSize: 12.5, fontWeight: 700, color: labelInk }, n: { fontSize: 12, color: chartTheme.text } },
          },
        },
        tooltip: {
          trigger: "axis",
          axisPointer: { type: "none" },
          formatter: (p) => {
            const i = (Array.isArray(p) ? p[0] : (p as { dataIndex: number })).dataIndex;
            const r = display[i];
            if (!r) return "";
            const rate = r.per_km != null ? `Per km: <b>${fmtInt(r.per_km)}</b> incidents<br/>` : "";
            const len = r.length_km != null ? `Road length: <b>${fmt1(r.length_km)} km</b><br/>` : "";
            return `<b>${segLabel(r.km_bin)}</b><br/>${rate}Total: <b>${fmtInt(r.total)}</b> incidents<br/>${len}Injured: <b>${fmtInt(r.injuries)}</b> · Fatal: <b>${fmtInt(r.fatalities)}</b>`;
          },
        },
        /* No legend: one series, and the axis already says these are incidents
           by segment. A single chip naming the only thing on the chart is
           furniture, and the bars are shaded on a ramp, so its lone swatch
           matches no bar in particular. */
        series: [
          {
            name: perKm ? "Incidents per km" : "Incidents by segment",
            type: "bar",
            data: display.map((r) => ({
              value: valueOf(r),
              itemStyle: { color: SEQ[Math.min(3, 1 + Math.floor((valueOf(r) / maxV) * 2.99))], borderRadius: [0, 6, 6, 0] },
            })),
            barWidth: 14,
            // Hover: this bar stays, the others fade (it replaced a cropped grey band, 19 Nov 2026).
            emphasis: { focus: "self" },
            blur: { itemStyle: { opacity: 0.4 } },
            showBackground: true,
            backgroundStyle: { color: chartTheme.isDark ? "rgba(255, 255, 255, 0.05)" : "rgba(16, 33, 63, 0.05)", borderRadius: 6 },
            label: {
              show: true,
              position: "right",
              distance: 8,
              formatter: (p) => {
                const r = display[(p as { dataIndex: number }).dataIndex];
                /* The figure alone (19 Nov 2026, user request): the stretch's total is in its hover card and
                   click-through. Unranked by count, the share is shown instead. */
                const tail = perKm ? "" : located > 0 ? `${((r.total / located) * 100).toFixed(1)}%` : "";
                return `{v|${fmtInt(Number(p.value))}${perKm ? "/km" : ""}}{p|${tail}}`;
              },
              // The share gets its own left padding: plain spaces between rich runs are collapsed.
              rich: { v: { fontSize: 12.5, fontWeight: 700, color: labelInk }, p: { fontSize: 12, color: chartTheme.text, padding: [0, 0, 0, 6] } },
            },
          },
        ],
      },
    };
  }, [data, hotspotSort, chartTheme, exitAt]);

  /* One place decides what a mode means, so the chart, the click handler and
     the heading cannot drift apart. Defaulted to an empty list rather than
     indexed blindly: the page should show "no rows" if a ranking ever goes
     missing again, not throw on first render. */
  const causeRows = (d: Analytics | null, mode: CauseMode) =>
    (mode === "Accident causes"
      ? d?.accidentCauses
      : mode === "Breakdown causes"
        ? d?.breakdownCauses
        : d?.types) ?? [];

  const causeChart = useMemo<{ option: EChartsOption; rows: Analytics["breakdownCauses"] } | null>(() => {
    if (!data) return null;
    const src = causeRows(data, causeMode);
    if (src.length === 0) return null;
    const top = src.slice(0, 9);
    const display = causeSort === "desc" ? [...top].reverse() : [...top];
    // Shares of every incident in the ranking, as the card's insight counts them.
    const total = src.reduce((s, r) => s + r.total, 0);
    const maxV = Math.max(1, ...top.map((r) => r.total));
    const labelInk = chartTheme.isDark ? "#e6edf9" : "#10213f";
    return {
      rows: display,
      option: {
        // Laid out like Traffic's Volume by Plaza (19 Nov 2026): a wider name column, tracks, figures on the bars.
        grid: { left: 196, right: 104, top: 4, bottom: 4 },
        xAxis: { type: "value", axisLabel: { show: false }, splitLine: { show: false }, axisLine: { show: false }, axisTick: { show: false } },
        yAxis: {
          type: "category",
          data: display.map((r) => r.label),
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: { interval: 0, fontSize: 12.5, fontWeight: 600, color: labelInk, width: 182, overflow: "truncate", margin: 12 },
        },
        tooltip: {
          trigger: "axis",
          axisPointer: { type: "none" },
          formatter: (p) => {
            const i = (Array.isArray(p) ? p[0] : (p as { dataIndex: number })).dataIndex;
            const r = display[i];
            if (!r) return "";
            const share = total > 0 ? ` (${((r.total / total) * 100).toFixed(1)}%)` : "";
            // Breakdowns carry no injury columns (21 Nov 2026, audit P8-14): "n/a", never "NaN".
            const harm =
              r.injuries == null && r.fatalities == null
                ? "Injuries: n/a (not recorded for breakdowns)"
                : `Injured: <b>${fmtCount(r.injuries)}</b> · Fatal: <b>${fmtCount(r.fatalities)}</b>`;
            return `<b>${r.label}</b><br/>Incidents: <b>${fmtInt(r.total)}</b>${share}<br/>${harm}`;
          },
        },
        /* No legend: one series named "Incidents" on a chart titled the same,
           beneath a category axis that names every bar. */
        series: [
          {
            name: "Incidents",
            type: "bar",
            data: display.map((r) => ({
              value: r.total,
              itemStyle: { color: SEQ[Math.min(3, 1 + Math.floor((r.total / maxV) * 2.99))], borderRadius: [0, 6, 6, 0] },
            })),
            barWidth: 14,
            // Hover: this bar stays, the others fade (it replaced a cropped grey band, 19 Nov 2026).
            emphasis: { focus: "self" },
            blur: { itemStyle: { opacity: 0.4 } },
            showBackground: true,
            backgroundStyle: { color: chartTheme.isDark ? "rgba(255, 255, 255, 0.05)" : "rgba(16, 33, 63, 0.05)", borderRadius: 6 },
            label: {
              show: true,
              position: "right",
              distance: 8,
              formatter: (p) => {
                const v = Number(p.value);
                return total > 0 ? `{v|${fmtInt(v)}}{p|${((v / total) * 100).toFixed(1)}%}` : fmtInt(v);
              },
              rich: { v: { fontSize: 12.5, fontWeight: 700, color: labelInk }, p: { fontSize: 12, color: chartTheme.text, padding: [0, 0, 0, 6] } },
            },
          },
        ],
      },
    };
  }, [data, causeMode, causeSort, chartTheme]);

  /* The wet-vs-dry block for the card's Day and Hour selection (19 Oct 2026, testers IN-7). Summed from the
     API's per day x hour cells, so incidents are still divided by the hours of that weather in the same
     slots. With both filters on All it is the API's own whole-range block, unchanged. An hour filter changes
     the unit: one hour a day cannot be scaled to a 24-hour day honestly, so it reads per hour of that weather. */
  const weatherSlot = useMemo(() => {
    if (!data) return null;
    const w = data.weather;
    const filtered = wxDay !== "all" || wxHour !== "all";
    const perHour = wxHour !== "all";
    if (!filtered || !w.cells) {
      return { wetHours: w.wetHours, dryHours: w.dryHours, wet: w.incidents.wet, dry: w.incidents.dry, filtered: false, perHour: false, available: !!w.cells };
    }
    const dayOk = (dow: number) =>
      wxDay === "all" ? true : wxDay === "weekday" ? dow >= 1 && dow <= 5 : wxDay === "weekend" ? dow === 0 || dow === 6 : dow === Number(wxDay);
    const hourOk = (h: number) => wxHour === "all" || h === Number(wxHour);
    const acc = { wetHours: 0, dryHours: 0, wet: { accident: 0, breakdown: 0 }, dry: { accident: 0, breakdown: 0 } };
    for (const c of w.cells) {
      if (!dayOk(c.dow) || !hourOk(c.hour)) continue;
      acc.wetHours += c.wetHours;
      acc.dryHours += c.dryHours;
      acc.wet.accident += c.wetAccident;
      acc.wet.breakdown += c.wetBreakdown;
      acc.dry.accident += c.dryAccident;
      acc.dry.breakdown += c.dryBreakdown;
    }
    return { ...acc, filtered: true, perHour, available: true };
  }, [data, wxDay, wxHour]);
  const wxDayLabel = (d: WxDay) =>
    d === "all" ? "Every day" : d === "weekday" ? "Weekdays" : d === "weekend" ? "Weekends" : ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"][Number(d)];
  const wxSlotPhrase =
    wxDay === "all" && wxHour === "all"
      ? null
      : `${wxDayLabel(wxDay)}${wxHour !== "all" ? `, ${fmtHour(Number(wxHour))} – ${fmtHour((Number(wxHour) + 1) % 24)}` : ""}`;
  // Rate per day of that weather (× 24) or, under an hour filter, per hour of it.
  const wxRate = (n: number, hours: number, perHour: boolean) => (hours > 0 ? (n / hours) * (perHour ? 1 : 24) : null);


  /* Quick insights, one per chart card, each computed from what that card draws (same rows, same toggles).
     Nothing fixed or fetched: with no data a memo returns null and its strip is not rendered. */
  const trendInsight = useMemo(() => {
    if (trendRows.length === 0) return null;
    const hi = trendRows.reduce((a, r) => (r.total > a.total ? r : a));
    const lo = trendRows.reduce((a, r) => (r.total < a.total ? r : a));
    const first = trendRows[0];
    const last = trendRows[trendRows.length - 1];
    const changePct = trendRows.length > 1 && first.total > 0 ? ((last.total - first.total) / first.total) * 100 : null;
    return { hi, lo, first, last, changePct, n: trendRows.length };
  }, [trendRows]);
  const hotspotInsight = useMemo(() => {
    const all = data?.hotspots ?? [];
    const total = all.reduce((s, h) => s + h.total, 0);
    // The same stretches, in the same order, as the chart: per km, the group south of Km 12 left out.
    const ranked = rankHotspots(all);
    const measured = ranked.filter((h) => h.per_km != null);
    const shown = (measured.length > 0 ? measured : ranked).slice(0, 10);
    if (shown.length === 0 || total <= 0) return null;
    // [0] is the hotspot the chart and the KPI tile both lead with.
    const top = shown[0];
    const shownPct = (shown.reduce((s, h) => s + h.total, 0) / total) * 100;
    const worst = shown.reduce((a, h) => (h.injuries > a.injuries ? h : a), shown[0]);
    return { top, topPct: (top.total / total) * 100, shown: shown.length, segments: all.length, shownPct, worst: worst.injuries > 0 ? worst : null };
  }, [data]);
  const causeInsight = useMemo(() => {
    const rows = (causeMode === "Accident causes" ? data?.accidentCauses : causeMode === "Breakdown causes" ? data?.breakdownCauses : data?.types) ?? [];
    const sorted = [...rows].sort((a, b) => b.total - a.total);
    const total = sorted.reduce((s, r) => s + r.total, 0);
    if (sorted.length === 0 || total <= 0) return null;
    const noun = causeMode === "Accident causes" ? "accident cause" : causeMode === "Breakdown causes" ? "breakdown cause" : "accident type";
    const top3Pct = sorted.length > 3 ? (sorted.slice(0, 3).reduce((s, r) => s + r.total, 0) / total) * 100 : null;
    // Injury rate among the bars drawn (top 9), only where there are enough incidents for a rate to mean something.
    const rated = sorted.slice(0, 9).filter((r) => r.total >= 10 && (r.injuries ?? 0) > 0);
    const harm = rated.length > 0 ? rated.reduce((a, r) => ((r.injuries ?? 0) / r.total > (a.injuries ?? 0) / a.total ? r : a)) : null;
    return { top: sorted[0], noun, total, top3Pct, harm };
  }, [data, causeMode]);
  const weatherInsight = useMemo(() => {
    if (!weatherSlot) return null;
    const s = weatherSlot;
    const hours = s.wetHours + s.dryHours;
    if (hours <= 0) return null;
    /* The card's main finding is the crash multiplier. Whole Range: the page's own same-hour-adjusted figure (the KPI
       tile's). A Day/Hour slot: that slot's own wet vs dry crash rate, accidents only, by the same rule as the KPI. */
    let mult: number | null = null;
    let sameHour = false;
    let emptyReason: string | null = null;
    if (!s.filtered) {
      mult = derived?.rainMultiplier ?? null;
      sameHour = derived?.rainSameHour ?? false;
      emptyReason = derived?.rainEmptyReason ?? null;
    } else {
      const wetR = s.wetHours > 0 ? s.wet.accident / s.wetHours : null;
      const dryR = s.dryHours > 0 ? s.dry.accident / s.dryHours : null;
      if (source === "breakdown") emptyReason = "No crash rate: Incident type is set to Breakdowns";
      else if (wetR != null && dryR != null && dryR > 0) mult = wetR / dryR;
      else emptyReason = "No crash rate: one weather has no hours or no crashes here";
    }
    if (mult == null && !emptyReason) return null;
    const wetN = s.wet.accident + s.wet.breakdown;
    const allN = wetN + s.dry.accident + s.dry.breakdown;
    return {
      mult,
      sameHour,
      emptyReason,
      slot: wxSlotPhrase,
      share: allN > 0 ? { wetHourPct: (s.wetHours / hours) * 100, wetIncPct: (wetN / allN) * 100 } : null,
    };
  }, [weatherSlot, derived, source, wxSlotPhrase]);
  const heatInsight = useMemo(() => {
    if (!data || data.heatmap.length === 0) return null;
    const total = data.heatmap.reduce((s, r) => s + r.v, 0);
    if (total <= 0) return null;
    const dayPct = (data.heatmap.filter((r) => r.hour >= 6 && r.hour < 18).reduce((s, r) => s + r.v, 0) / total) * 100;
    // Each cell divided by how many of that weekday the Range holds: the grid's own value, so the busiest cell matches it.
    const dowCount = [0, 0, 0, 0, 0, 0, 0];
    const end = new Date(`${data.range.to}T00:00:00`);
    for (const d = new Date(`${data.range.from}T00:00:00`); d <= end; d.setDate(d.getDate() + 1)) dowCount[d.getDay()]++;
    const sums = new Map<string, number>();
    for (const r of data.heatmap) sums.set(`${r.dow}-${r.hour}`, (sums.get(`${r.dow}-${r.hour}`) ?? 0) + r.v);
    let best = { row: -1, hour: 0, avg: -1 };
    DOW_ORDER.forEach((dow, row) => {
      if (dowCount[dow] === 0) return;
      for (let hr = 0; hr < 24; hr++) {
        const avg = (sums.get(`${dow}-${hr}`) ?? 0) / dowCount[dow];
        if (avg > best.avg) best = { row, hour: hr, avg };
      }
    });
    return best.row >= 0 ? { best, dayPct } : null;
  }, [data]);

  // ---------- Click-to-inspect ----------
  const filtersNote = `${weather === "all" ? "All weather" : weather === "wet" ? "Wet hours only (rainfall > 0.3 mm)" : "Dry hours only"}${data ? ` · ${data.range.from} to ${data.range.to}` : ""}`;

  const onTrendClick = (p: { dataIndex: number }) => {
    const r = trendRows[p.dataIndex];
    if (!r) return;
    const totals = trendRows.map((x) => x.total);
    const avg = totals.reduce((s, v) => s + v, 0) / totals.length;
    const rank = 1 + totals.filter((v) => v > r.total).length;
    const periodWord = grain === "daily" ? "day" : grain === "weekly" ? "week" : grain === "yearly" ? "year" : "month";
    const title = grain === "daily" ? `${weekdayOf(r.label)}, ${r.label}` : grain === "weekly" ? weekOfLabel(r.label) : r.label;
    const n = (v: number) => (grain === "yearly" ? `${v.toFixed(1)} a day` : fmtInt(v));
    setDetail({
      title,
      subtitle: grain === "yearly" ? "Incidents · yearly, average per day" : `Incidents · ${periodWord}ly`,
      rows: [
        [grain === "yearly" ? "Average incidents" : "Total incidents", n(r.total)],
        ["Accidents", n(r.accident)],
        ["Breakdowns", n(r.breakdown)],
        ["vs range average", avg > 0 ? fmtPct(((r.total - avg) / avg) * 100) : "—"],
        ["Rank in range", `#${rank} of ${totals.length} ${periodWord}s`],
      ],
      note: filtersNote,
    });
  };

  /* The full hotspot ranking sorts by any column (click a header; click again to flip). */
  type HotspotRow = Analytics["hotspots"][number] & { rank: number };
  const hotspotRows = useMemo<HotspotRow[]>(() => (data ? rankHotspots(data.hotspots).map((r, i) => ({ ...r, rank: i + 1 })) : []), [data]);
  const hotspotCols = useMemo<SortCol<HotspotRow>[]>(() => [
    { key: "rank", label: "#", value: (r) => r.rank, num: true, firstDir: "asc" },
    { key: "seg", label: "Segment", value: (r) => r.km_bin, firstDir: "asc" },
    { key: "exit", label: "Nearest exit", value: (r) => exitAt.nameForBin(r.km_bin) ?? null },
    { key: "perkm", label: "Per km", value: (r) => r.per_km ?? null, num: true },
    { key: "total", label: "Total", value: (r) => r.total, num: true },
    { key: "acc", label: "Accident", value: (r) => r.accident, num: true },
    { key: "brk", label: "Breakdown", value: (r) => r.breakdown, num: true },
    { key: "inj", label: "Injured", value: (r) => r.injuries, num: true },
    { key: "fat", label: "Fatal", value: (r) => r.fatalities, num: true },
  ], [exitAt]);
  const hotspotSorted = useSortedRows(hotspotRows, hotspotCols, { key: "rank", dir: "asc" });

  const showHotspotDetail = (r: Analytics["hotspots"][number]) => {
    if (!derived) return;
    setDetail({
      title: kmLabelBoth(r.km_bin),
      subtitle: "Incident hotspot (stretch of official km posts, Balintawak = Km 12)",
      rows: [
        ["Nearest exit", exitAt.nameForBin(r.km_bin) ?? "—"],
        ["Road length", r.length_km != null ? `${fmt1(r.length_km)} km` : "— (records south of Km 12)"],
        ["Incidents per km", r.per_km != null ? fmtInt(r.per_km) : "—"],
        ["Total incidents", fmtInt(r.total)],
        ["Accidents", fmtInt(r.accident)],
        ["Breakdowns", fmtInt(r.breakdown)],
        ["Injuries", fmtInt(r.injuries)],
        ["Fatalities", fmtInt(r.fatalities)],
        ["Share of located incidents", derived.hotspotTotal > 0 ? `${((r.total / derived.hotspotTotal) * 100).toFixed(1)}%` : "—"],
      ],
      note: `Km-post parsed from the operations log location field. ${filtersNote}`,
    });
  };

  const onHotspotClick = (p: { dataIndex: number }) => {
    const r = hotspotChart?.rows[p.dataIndex];
    if (r) showHotspotDetail(r);
  };

  const onCauseClick = (p: { dataIndex: number }) => {
    if (!causeChart || !data) return;
    const r = causeChart.rows[p.dataIndex];
    if (!r) return;
    const pool = causeRows(data, causeMode);
    const total = pool.reduce((s, x) => s + x.total, 0);
    setDetail({
      title: r.label,
      subtitle:
        causeMode === "Accident causes"
          ? "Reported cause (crashes)"
          : causeMode === "Breakdown causes"
            ? "Reported fault (breakdowns)"
            : "Accident type (crashes only)",
      rows: [
        ["Incidents", fmtInt(r.total)],
        ["Share", total > 0 ? `${((r.total / total) * 100).toFixed(1)}%` : "—"],
        ["Injuries", r.injuries == null ? "n/a (not recorded for breakdowns)" : fmtCount(r.injuries)],
        ["Fatalities", r.fatalities == null ? "n/a (not recorded for breakdowns)" : fmtCount(r.fatalities)],
      ],
      note: filtersNote,
    });
  };

  const onWeatherClick = (p: { dataIndex: number }) => {
    if (!data || !derived || !weatherSlot) return;
    const keys = ["accident", "breakdown"] as const;
    const k = keys[p.dataIndex];
    const w = data.weather;
    const s = weatherSlot;
    const unit = s.perHour ? "per hour" : "per day";
    const fmtRate = (n: number, hours: number) => {
      const r = wxRate(n, hours, s.perHour);
      return r == null ? "—" : `${r.toFixed(s.perHour ? 2 : 1)} ${unit}`;
    };
    setDetail({
      title: `${SOURCE_LABEL[k]} — Weather Impact${wxSlotPhrase ? ` · ${wxSlotPhrase}` : ""}`,
      subtitle: "Wet = expressway-average rainfall > 0.3 mm in that hour",
      rows: [
        ["Incidents in dry hours", `${fmtInt(s.dry[k])} over ${fmtInt(s.dryHours)} hrs`],
        ["Incidents in wet hours", `${fmtInt(s.wet[k])} over ${fmtInt(s.wetHours)} hrs`],
        ["Rate in dry weather", fmtRate(s.dry[k], s.dryHours)],
        ["Rate in wet weather", fmtRate(s.wet[k], s.wetHours)],
        // Jam speeds are whole-range only: the API does not cut them by day or hour.
        ["Avg jam speed (dry, whole Range)", w.jam.dry ? `${w.jam.dry.speed} km/h` : "—"],
        ["Avg jam speed (wet, whole Range)", w.jam.wet ? `${w.jam.wet.speed} km/h` : "—"],
      ],
      note: s.perHour
        ? "Rates are exposure-normalized: incidents ÷ hours with that weather in the chosen hour of the day. Wet hours are much rarer than dry, so raw counts can't be compared directly."
        : "Rates are exposure-normalized: incidents ÷ hours with that weather, scaled to a 24-hour day. Wet hours are much rarer than dry, so raw counts can't be compared directly.",
    });
  };

  const chartFrame = (option: EChartsOption | null, emptyNote: string, onClick?: (p: never) => void) => {
    if (loading && !data) return <ChartSkeleton />;
    if (error) return <div className={styles.placeholder}>{SERVER_UNREACHABLE}</div>;
    if (!option) return <div className={styles.placeholder}>{emptyNote}</div>;
    return (
      <ReactECharts
        option={applyChartTheme(option, frameTheme)}
        notMerge
        lazyUpdate
        style={{ width: "100%", height: "100%" }}
        opts={{ renderer: "canvas" }}
        onEvents={onClick ? { click: onClick as (p: unknown) => void } : undefined}
        // Lines are drawn with symbol:"none", so they have no clickable points
        // and ECharts' item click never fires with the right index. Resolve the
        // category from the cursor position instead.
        onChartReady={
          onClick
            ? (chart) => attachCategoryClick(chart as never, onClick as never)
            : undefined
        }
      />
    );
  };

  // A skeleton rather than an ellipsis: the tile keeps its height, so the KPI
  // row does not resize under the cursor as the numbers arrive.
  /* "No data" is kept for a value the loaded data genuinely lacks; a request that failed says Unavailable,
     and the hint under it says it did not load rather than printing a dash (19 Oct 2026, testers IN-2). */
  const kpiValue = (v: string | null) =>
    loading && !data ? (
      <KpiSkeleton />
    ) : !data && error ? (
      <span className="inc-kpi-empty">Unavailable</span>
    ) : v == null ? (
      <span className="inc-kpi-empty">No data</span>
    ) : (
      <CountUpValue text={v} />
    );
  const pendingHint = error ? "Not loaded: see the note above" : "Loading…";

  // One-glance explanation of what a KPI tile actually measures — same
  // portal-based popup used on every Predictive-tab card title.
  const kpiInfo = (text: string) => <InfoTooltip text={text} />;

  // ---------- Global filter controls ----------
  // One sticky bar under the mode switch, on every tab, so the strip above the
  // page means the same thing whichever tab is open. Defined once rather than
  // duplicated, so a change to Range or Weather can't drift between the tabs.
  /* The same bar as the Traffic tab's (19 Oct 2026, user request): Custom is a Descriptive control only.
     The forecast and plan cards take the presets, which set how much history they read. */
  /* Custom stays a Descriptive control. Carried onto Predictive or Prescriptive it used to send an empty
     from/to, and the forecast card waited forever for a range it would never get (19 Oct 2026). Those tabs
     read 12 mo instead, and show it, until a preset is pressed; Descriptive keeps the custom dates. */
  const presetRange: "3" | "12" | "all" = rangeMode === "custom" ? "12" : rangeMode;
  // The Prescriptive panels' window: the last 12 months, the Range's default, with no bar on that tab to change it.
  const PRESCRIPTIVE_MONTHS = "12" as const;
  const shownRange = activeTab === "Descriptive" ? rangeMode : presetRange;

  const rangeFilter = (
    <div className={styles.filterGroup}>
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" style={{ color: "var(--text-muted)" }} aria-hidden="true"><rect x="2" y="2" width="12" height="12" rx="3" stroke="currentColor" strokeWidth="1.4" /><path d="M2 6h12" stroke="currentColor" strokeWidth="1.4" /><path d="M5.5 2V4M10.5 2V4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
      <span className={styles.filterLabel}>Range</span>
      <div className={styles.segmented} role="group" aria-label="Range">
        {(activeTab === "Descriptive" ? (["3", "12", "all", "custom"] as const) : (["3", "12", "all"] as const)).map((m) => (
          <button key={m} className={shownRange === m ? "active" : ""} aria-pressed={shownRange === m} onClick={() => setRangeMode(m)}>
            {RANGE_LABEL[m]}
          </button>
        ))}
      </div>
      {activeTab === "Descriptive" && rangeMode === "custom" && (
        <DateRangePicker
          startDate={customFrom}
          minDate={data?.meta.minDate}
          maxDate={data?.meta.maxDate}
          endDate={customTo}
          onChange={(start, end) => {
            setCustomFrom(start);
            setCustomTo(end);
          }}
        />
      )}
    </div>
  );

  const weatherFilter = (
    <div className={styles.filterGroup}>
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" style={{ color: "var(--text-muted)" }} aria-hidden="true"><path d="M4.5 11.5a3 3 0 1 1 .4-5.97 4 4 0 0 1 7.75 1.1A2.5 2.5 0 0 1 12 11.5H4.5z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /><path d="M6 13.2v1M9 13.2v1M12 13.2v1" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
      <span className={styles.filterLabel}>Weather</span>
      <div className={styles.segmented} role="group" aria-label="Weather">
        {(["all", "dry", "wet"] as const).map((w) => (
          <button key={w} className={weather === w ? "active" : ""} aria-pressed={weather === w} onClick={() => setWeather(w)}>
            {w === "all" ? "All" : w === "dry" ? "Dry" : "Wet"}
          </button>
        ))}
      </div>
    </div>
  );

  // Incident type scopes the whole analytics fetch (every Descriptive card and
  // KPI), so it lives in the page's filter bar rather than on one card.
  const sourceFilter = (
    <div className={styles.filterGroup}>
      <span className={styles.filterLabel}>Incident type</span>
      <CustomSelect
        value={source}
        onChange={(v) => setSource(v as SourceFilter)}
        options={[
          { label: "All types", value: "all" },
          { label: "Accidents", value: "accident" },
          { label: "Breakdowns", value: "breakdown" },
        ]}
      />
    </div>
  );

  // Active, non-default filters as removable chips. Each one's × calls that
  // filter's own setter with its default value: exactly what pressing the
  // default pill (12 mo, All, All types) already does.
  /* The Range is always shown, as the exact dates the data covers; weather and type only once moved off their
     defaults. A filter moved off its default has a × to put it back. */
  const chipList: FilterChip[] = [];
  chipList.push({
    key: "range",
    label: "Range",
    value: rangeText(data?.range.from, data?.range.to) ?? (shownRange === "custom" ? "Pick two dates" : RANGE_LABEL[shownRange]),
    ...(shownRange !== "12" ? { onClear: () => setRangeMode("12"), resetTo: "the last 12 months" } : {}),
  });
  if (activeTab === "Descriptive" && weather !== "all") {
    chipList.push({
      key: "weather",
      label: "Weather",
      value: weather === "wet" ? "Wet hours" : "Dry hours",
      onClear: () => setWeather("all"),
      resetTo: "all weather",
    });
  }
  if (activeTab === "Descriptive" && source !== "all") {
    chipList.push({
      key: "source",
      label: "Type",
      value: SOURCE_LABEL[source],
      onClear: () => setSource("all"),
      resetTo: "all types",
    });
  }
  const filterChips = <FilterChips chips={chipList} />;

  // ---------- Mode switch: one segmented control under the page title ----------
  const modeTabs = (
    <div className={styles.modeTabs} style={{ ["--mode-i" as string]: modeIndex(activeTab) }}>
      {(["Descriptive", "Predictive", "Prescriptive"] as const).map((t) => (
        <button key={t} className={`${styles.modeTab} ${activeTab === t ? styles.modeTabActive : ""}`} onClick={() => setActiveTab(t)} aria-pressed={activeTab === t}>
          <ModeTabLabel mode={t} />
        </button>
      ))}
      <span className={styles.modeIndicator} aria-hidden="true" />
    </div>
  );

  // ---------- Card wording, computed from the loaded data at render time ----------
  const trendPeriod = grain === "daily" ? "day" : grain === "weekly" ? "week" : grain === "yearly" ? "year" : "month";
  /* Incident types in view: what the hour x day grid cannot say. Same Range, Weather
     and Incident type as everything else on the tab, from rows already loaded. */
  /* The hovered or clicked cell, broken into its types (19 Oct 2026, testers IN-8: "use the white space below
     the heatmap for incident-type details"). Falls back to the whole grid when no cell is in focus. */
  const renderIncidentMix = (focus: { cell: HeatCell; pinned: boolean } | null, clearPin: () => void) => {
    if (!data || error) return null;
    const cellRow = focus ? data.heatmap.find((r) => r.dow === focus.cell.dow && r.hour === focus.cell.hour) : null;
    if (focus && cellRow && cellRow.accident != null) {
      const dowCount = [0, 0, 0, 0, 0, 0, 0];
      const end = new Date(`${data.range.to}T00:00:00`);
      for (const d = new Date(`${data.range.from}T00:00:00`); d <= end; d.setDate(d.getDate() + 1)) dowCount[d.getDay()]++;
      const days = Math.max(1, dowCount[focus.cell.dow]);
      const dayName = DOW_FULL[DOW_ORDER.indexOf(focus.cell.dow)];
      const acc = cellRow.accident ?? 0;
      const brk = cellRow.breakdown ?? 0;
      const all = acc + brk;
      const pct = (n: number) => (all > 0 ? `${((n / all) * 100).toFixed(0)}%` : "0%");
      // This weekday's average hour, so the cell reads against its own day rather than the week.
      const dayTotal = data.heatmap.filter((r) => r.dow === focus.cell.dow).reduce((s, r) => s + r.v, 0);
      const vsDay = dayTotal > 0 ? all / (dayTotal / 24) : null;
      return (
        <div className="inc-mix" aria-live="polite">
          <div className="inc-mix-head">
            <h4 className="inc-subhead">
              {dayName} • {fmtHour(focus.cell.hour)} – {fmtHour((focus.cell.hour + 1) % 24)}
            </h4>
            {focus.pinned ? (
              <button type="button" className="btn-muted inc-mix-clear" onClick={clearPin}>Show whole grid</button>
            ) : (
              <span className="inc-mix-hint">Click the cell to keep it here</span>
            )}
          </div>
          <div className="inc-mix-bar" role="img" aria-label={`${pct(acc)} accidents, ${pct(brk)} breakdowns`}>
            {acc > 0 && <span style={{ width: `${(acc / all) * 100}%`, background: TYPE_HUES[0] }} />}
            {brk > 0 && <span style={{ width: `${(brk / all) * 100}%`, background: TYPE_HUES[2] }} />}
          </div>
          <div className="inc-mix-rows">
            <div className="inc-mix-row">
              <i style={{ background: TYPE_HUES[0] }} aria-hidden="true" />
              <span className="inc-mix-name">Accidents</span>
              <span className="inc-mix-count">{fmt1(acc / days)} / day · {pct(acc)}</span>
            </div>
            <div className="inc-mix-row">
              <i style={{ background: TYPE_HUES[2] }} aria-hidden="true" />
              <span className="inc-mix-name">Breakdowns</span>
              <span className="inc-mix-count">{fmt1(brk / days)} / day · {pct(brk)}</span>
            </div>
          </div>
          <p className="inc-mix-facts" style={{ gridColumn: "auto" }}>
            <b>{fmtInt(all)}</b> incidents across {fmtInt(dowCount[focus.cell.dow])} {dayName}s in the Range
            {vsDay != null && <> · <b>{vsDay.toFixed(1)}×</b> {dayName}&apos;s average hour</>}.
          </p>
        </div>
      );
    }
    const acc = data.dailyTrend.reduce((s, r) => s + r.accident, 0);
    const brk = data.dailyTrend.reduce((s, r) => s + r.breakdown, 0);
    const all = acc + brk;
    if (all === 0) return null;
    const pct = (n: number) => `${((n / all) * 100).toFixed(1)}%`;
    const topType = data.types[0];
    const topBrkCause = data.breakdownCauses[0];
    return (
      <div className="inc-mix">
        <div className="inc-mix-head">
          <h4 className="inc-subhead">Incident types in view</h4>
          <span className="inc-mix-hint">Hover a cell for its own split</span>
        </div>
        <div className="inc-mix-bar" role="img" aria-label={`${pct(acc)} accidents, ${pct(brk)} breakdowns`}>
          {acc > 0 && <span style={{ width: `${(acc / all) * 100}%`, background: TYPE_HUES[0] }} title={`Accidents: ${fmtInt(acc)} (${pct(acc)})`} />}
          {brk > 0 && <span style={{ width: `${(brk / all) * 100}%`, background: TYPE_HUES[2] }} title={`Breakdowns: ${fmtInt(brk)} (${pct(brk)})`} />}
        </div>
        <div className="inc-mix-rows">
          {acc > 0 && (
            <div className="inc-mix-row">
              <i style={{ background: TYPE_HUES[0] }} aria-hidden="true" />
              <span className="inc-mix-name">Accidents</span>
              <span className="inc-mix-count">{fmtInt(acc)} · {pct(acc)}</span>
              <p className="inc-mix-facts">
                {topType && <>Mostly <b>{topType.label}</b> ({fmtInt(topType.total)}) · </>}
                <b>{fmtInt(data.kpis.injuries)}</b> injured, <b>{fmtInt(data.kpis.fatalities)}</b> fatal
              </p>
            </div>
          )}
          {brk > 0 && (
            <div className="inc-mix-row">
              <i style={{ background: TYPE_HUES[2] }} aria-hidden="true" />
              <span className="inc-mix-name">Breakdowns</span>
              <span className="inc-mix-count">{fmtInt(brk)} · {pct(brk)}</span>
              {topBrkCause && (
                <p className="inc-mix-facts">
                  Mostly <b>{topBrkCause.label}</b> ({fmtInt(topBrkCause.total)})
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <section className={`${styles.page} viz-incident`}>
      <PageHeader accent="incident" icon={AlertTriangle} title="Incident Overview" subtitle="Road crashes, hazards, and response patterns across NLEX" />

      {modeTabs}

      {/* Sticky filter bar, as on the Traffic tab: Predictive and Prescriptive take the Range presets only;
          Descriptive adds Custom, Weather, Incident type and the "Updating…" note. The forecast card
          carries its own Weather toggle (models fitted with or without rainfall). */}
      {/* No filter bar on Predictive (19 Nov 2026, as on Traffic): its Range lives in the forecast card, the only
          chart there it affects. None on Prescriptive either (20 Nov 2026, user): its panels read a fixed 12 months
          (PRESCRIPTIVE_MONTHS), so a Range picked on Descriptive cannot change them unseen. */}
      {activeTab === "Descriptive" && <div className={styles.filterRow}>
        {rangeFilter}
        {activeTab === "Descriptive" && weatherFilter}
        {activeTab === "Descriptive" && sourceFilter}
        {activeTab === "Descriptive" && loading && data && <span className={styles.updating}>Updating…</span>}
        <span className={styles.spacer} />
        {filterChips}
      </div>}

      <div className={styles.modeStage} key={activeTab}>
        {activeTab === "Predictive" && (
          <>
            <div className={styles.spanFull}>
              <PredictiveIncidentChart
                months={presetRange}
                onMonthsChange={(m) => setRangeMode(m)}
                weather="all"
                onDataBoundsChange={setPredictiveDataBounds}
                onWeatherApplicableChange={setWeatherApplicable}
              />
            </div>
            <div className={styles.spanFull}>
              <PredictiveCorridorChart />
            </div>
            {/* GWR local effects and the forecast's feature importance, both already in the API (panel C2, 11 Dec 2026). */}
            <div className={styles.spanFull}>
              <IncidentRiskDriversPanel />
            </div>
            <div className={styles.spanFull}>
              <BreakdownResponseModel />
            </div>
          </>
        )}

        {activeTab === "Prescriptive" && (
          <>
            <div className={styles.spanFull}>
              <PrescriptiveDeploymentPanel
                months={PRESCRIPTIVE_MONTHS}
              />
            </div>
            <div className={styles.spanFull}>
              <PatrolAlertWindowPanel
                months={PRESCRIPTIVE_MONTHS}
              />
            </div>
            <div className={styles.spanFull}>
              <ClearanceResponsePanel
                months={PRESCRIPTIVE_MONTHS}
              />
            </div>
          </>
        )}

        {activeTab === "Descriptive" && (
          <>
            {/* KPI strip: the answer, its context, the method behind the (i). */}
            {error && (
              <div className={`${styles.spanFull} inc-notice is-warning`} role="alert">
                <AlertTriangle size={16} aria-hidden="true" />
                <span>
                  {data
                    ? <>Couldn&apos;t refresh the incident analytics ({error}). The tiles and charts show the last loaded result.</>
                    : <>Couldn&apos;t load the incident analytics ({error}), so the tiles below have no values yet. This is a connection problem, not an empty Range.</>}
                </span>
                <button type="button" className="btn-muted inc-retry" onClick={() => setReloadKey((k) => k + 1)}>Try again</button>
              </div>
            )}
            <div className={`${styles.kpiRow} ds-rise`}>
              <article className={styles.kpiTile}>
                <span className={styles.kpiIcon} aria-hidden="true"><AlertTriangle size={15} /></span>
                <h3>
                  Total Incidents
                  {kpiInfo("All logged incidents — accidents and breakdowns — in the selected Range, compared to the equivalent prior period.")}
                </h3>
                <div className={styles.kpiValue}>{kpiValue(data ? fmtInt(data.kpis.totalIncidents) : null)}</div>
                <p className={styles.kpiHint}>
                  {derived && derived.deltaPct != null ? (
                    <>
                      <span className={derived.deltaPct <= 0 ? styles.deltaUp : styles.deltaDown}>{fmtPct(derived.deltaPct)}</span>{" "}
                      vs previous period
                    </>
                  ) : derived && data && data.range.from <= data.meta.minDate ? (
                    "Range starts at the first record: no earlier period to compare"
                  ) : derived ? (
                    "No incidents in the previous period to compare against"
                  ) : (
                    pendingHint
                  )}
                </p>
              </article>
              <article className={styles.kpiTile}>
                <span className={styles.kpiIcon} aria-hidden="true"><HeartPulse size={15} /></span>
                <h3>
                  Injuries
                  {kpiInfo("Total people injured across all incidents in the Range, including incidents that also had a fatality.")}
                </h3>
                <div className={styles.kpiValue}>{kpiValue(data ? fmtInt(data.kpis.injuries) : null)}</div>
                <p className={styles.kpiHint}>{data ? `${fmtInt(data.kpis.fatalities)} fatalities in range` : pendingHint}</p>
              </article>
              <article className={styles.kpiTile}>
                <span className={styles.kpiIcon} aria-hidden="true"><Timer size={15} /></span>
                <h3>
                  Avg Response Time
                  {kpiInfo(`Breakdowns only: average minutes from the first unit being dispatched to that unit arriving at the scene. Accidents have no per-dispatch record to measure this from, so they aren't included.${
                    data?.kpis.avgTimeToFirstResponder.min != null
                      ? ` In this Range: ${data.kpis.avgTimeToFirstResponder.p90Min != null ? `90% within ${data.kpis.avgTimeToFirstResponder.p90Min} min; ` : ""}${fmtInt(data.kpis.avgTimeToFirstResponder.n)} of ${fmtInt(data.kpis.avgTimeToFirstResponder.totalBreakdowns)} breakdowns have a response logged.`
                      : ""}`)}
                </h3>
                <div className={styles.kpiValue}>
                  {kpiValue(data?.kpis.avgTimeToFirstResponder.min != null ? `${data.kpis.avgTimeToFirstResponder.min} min` : null)}
                </div>
                <p className={styles.kpiHint}>
                  {data && data.kpis.avgTimeToFirstResponder.min != null
                    ? `${data.kpis.avgTimeToFirstResponder.medianMin != null ? `median ${data.kpis.avgTimeToFirstResponder.medianMin} min · ` : ""}breakdowns only`
                    : data && source === "accident"
                      ? "Breakdowns only: Incident type is set to Accidents"
                      : data && data.kpis.avgTimeToFirstResponder.totalBreakdowns === 0
                        ? "No breakdowns in this Range and Weather"
                        : data
                          ? `None of the ${fmtInt(data.kpis.avgTimeToFirstResponder.totalBreakdowns)} breakdowns in range has a dispatch response logged`
                          : pendingHint}
                </p>
              </article>
              {/* Time to clear (MTTC, KPI 3.6.2): computed by the API since October but never shown (fix list A15,
                  2 Nov 2026). Mean beside median and 90th percentile, because a few very long clearances pull the
                  mean up; and how many incidents carry the times at all. */}
              <article className={styles.kpiTile}>
                <span className={styles.kpiIcon} aria-hidden="true"><Timer size={15} /></span>
                <h3>
                  Avg Time to Clear
                  {kpiInfo(`Minutes from an incident being reported until it was cleared, given by type because the two record different things: accidents until the scene was recorded cleared, breakdowns until the last responding unit left. The headline is each type's mean (accidents / breakdowns) and the line under it each type's median, since a few very long clearances pull the mean up. A clearance logged at 0 minutes (cleared at the same minute it was reported) is a recording default, so it counts as not recorded, as in the Clearance Response Protocol; so do times over 24 hours.${
                    data?.kpis.mttc
                      ? ` In this Range: ${[
                          data.kpis.mttc.accident?.p90Min != null ? `90% of accidents cleared within ${data.kpis.mttc.accident.p90Min} min` : "",
                          data.kpis.mttc.breakdown?.p90Min != null ? `90% of breakdowns within ${data.kpis.mttc.breakdown.p90Min} min` : "",
                          data.kpis.mttc.coverage.pctValid != null ? `${data.kpis.mttc.coverage.pctValid}% of incidents have times` : "",
                        ].filter(Boolean).join("; ")}.`
                      : ""}`)}
                </h3>
                {/* By type, not blended (system audit 19 Nov 2026, INC-7): the single mean, weighted by how many of
                    each had times, mixed accident scene-clear times (about 27 min) with breakdown last-departure times
                    (about 72 min) into one figure (61 min) that described neither. */}
                <div className={styles.kpiValue}>
                  {kpiValue(((acc: number | null, bkd: number | null) =>
                    acc != null && bkd != null ? `${acc} / ${bkd} min` : acc != null ? `${acc} min` : bkd != null ? `${bkd} min` : null)(
                    data?.kpis.mttc?.accident?.meanMin ?? null,
                    data?.kpis.mttc?.breakdown?.meanMin ?? null,
                  ))}
                </div>
                <p className={styles.kpiHint}>
                  {data?.kpis.mttc
                    ? ((parts) => (parts.length ? `median: ${parts.join(" · ")} min` : "No clearance times in this Range"))([
                        data.kpis.mttc.accident?.medianMin != null ? `accidents ${data.kpis.mttc.accident.medianMin}` : "",
                        data.kpis.mttc.breakdown?.medianMin != null ? `breakdowns ${data.kpis.mttc.breakdown.medianMin}` : "",
                      ].filter(Boolean))
                    : pendingHint}
                </p>
              </article>
              {/* Top Hotspot and Crash Rate in Rain were removed (19 Nov 2026, user request): each repeated the card
                  below it, the hotspot chart's headline and the weather card's main finding (the same multiplier). */}
            </div>

            {/* Main time series, full width */}
            <article className={`${styles.chartCard} ${styles.chart1} ${styles.hero}`}>
              <div className={styles.chartHead}>
                <div className="nc-head-main">
                  <CardIcon icon={TrendingUp} />
                  <div className={styles.headText}>
                    <h3>
                      Incident Trend
                      <InfoTooltip text="Incident counts over the selected Range, by type (accidents, breakdowns). Daily, weekly, or monthly — click a point to see that period's breakdown." />
                    </h3>
                  </div>
                </div>
              </div>
              {/* The controls in their own strip under the title, as on the Traffic tab's Volume Trend (19 Nov 2026,
                  user request). */}
              <div className={`${styles.heroFilters} nct-hero-filters`}>
                <div className={styles.heroFilterGroup}>
                  <span className={styles.heroFilterLabel}>Granularity</span>
                  <div className={`${styles.segmentedSmall} nct-wrap`}>
                    {(["daily", "weekly", "monthly", "yearly"] as const).map((g) => (
                      <button
                        key={g}
                        className={grain === g ? "active" : ""}
                        aria-pressed={grain === g}
                        disabled={Boolean(grainBlockedReason(g, spanDays))}
                        title={grainBlockedReason(g, spanDays) ?? undefined}
                        onClick={() => setGrain(g)}
                      >
                        {g.charAt(0).toUpperCase() + g.slice(1)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className={styles.chartBody}>{chartFrame(trendOption, "No incident data for the selected filters", onTrendClick)}</div>
              {trendInsight && !error && (
                grain === "yearly" ? (
                  /* Yearly: averages per day, so a part-year (2026, to 24 May) compares fairly (2 Dec 2026). */
                  <CardInsight lead={`Busiest year: ${trendInsight.hi.label}, ${trendInsight.hi.total.toFixed(1)} incidents a day.`}>
                    {trendInsight.n > 1
                      ? `Quietest: ${trendInsight.lo.label}, ${trendInsight.lo.total.toFixed(1)} a day. From the first year to the last, the daily average went from ${trendInsight.first.total.toFixed(1)} to ${trendInsight.last.total.toFixed(1)}${trendInsight.changePct != null ? ` (${fmtPct(trendInsight.changePct)})` : ""}. Each year is an average per day, so a part-year compares fairly with whole ones.`
                      : null}
                  </CardInsight>
                ) : (
                <CardInsight lead={`Busiest ${trendPeriod}: ${bucketLabelFor(grain)(trendInsight.hi.label)}, ${fmtInt(trendInsight.hi.total)} incidents.`}>
                  {trendInsight.n > 1
                    ? `Quietest: ${bucketLabelFor(grain)(trendInsight.lo.label)}, ${fmtInt(trendInsight.lo.total)}. From the first ${trendPeriod} to the last, the count went from ${fmtInt(trendInsight.first.total)} to ${fmtInt(trendInsight.last.total)}${trendInsight.changePct != null ? ` (${fmtPct(trendInsight.changePct)})` : ""}.`
                    : null}
                </CardInsight>
                )
              )}
            </article>

            {/* Breakdowns, two columns, laid out like Traffic's Volume by Plaza and Holiday cards (19 Nov 2026, user
                request): a title row with the controls on its right, the chart, the insight; the chart takes the spare
                height, so the two charts and the two insights line up. */}
            <article className={`${styles.chartCard} inc-half inc-fill-card`}>
              <div className={styles.chartHead}>
                <div className="nc-head-main">
                  <CardIcon icon={MapPin} />
                  <div className={styles.headText}>
                    <h3>
                      Hotspots by Km Segment
                      <InfoTooltip text="Top 10 stretches of the road by incidents per km in the Range, each named by its nearest exit. The stretches follow the official km posts in steps of five, but they are not all the same length (Km 12–14 is shorter, and the last one ends at Sta. Ines), so each bar is incidents per km of road. Records south of Km 12 have no length to divide by; they are in the full ranking. Bar shade repeats the length: deeper purple = more incidents per km. Hover a bar for its count, injuries and fatalities." />
                    </h3>
                  </div>
                </div>
                <div className="nct-head-tools">
                <button
                  type="button"
                  className={styles.sortBtn}
                  onClick={() => setHotspotSort(hotspotSort === "desc" ? "asc" : "desc")}
                  title={hotspotSort === "desc" ? "Sorted highest first — click for lowest first" : "Sorted lowest first — click for highest first"}
                  aria-label={`Sort order: ${hotspotSort === "desc" ? "highest first" : "lowest first"}. Activate to reverse.`}
                >
                  {hotspotSort === "desc" ? <ArrowDownWideNarrow size={15} /> : <ArrowUpNarrowWide size={15} />}
                </button>
                <button className={styles.secondaryButton} onClick={() => setAllHotspotsOpen(true)}>
                  View all
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M6 12l4-4-4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </button>
                </div>
              </div>
              <div className={styles.chartBody}>{chartFrame(hotspotChart?.option ?? null, "No located incidents in range", onHotspotClick)}</div>
              {hotspotInsight && !error && (
                <CardInsight
                  lead={`Top hotspot: ${kmLabel(hotspotInsight.top.km_bin)}${exitAt.nameForBin(hotspotInsight.top.km_bin) ? ` near ${exitAt.nameForBin(hotspotInsight.top.km_bin)}` : ""}, ${hotspotInsight.top.per_km != null ? `${fmtInt(hotspotInsight.top.per_km)} incidents per km (${fmtInt(hotspotInsight.top.total)} in all, ` : `${fmtInt(hotspotInsight.top.total)} incidents (`}${hotspotInsight.topPct.toFixed(1)}% of located).`}
                >
                  {hotspotInsight.segments > hotspotInsight.shown
                    ? `The ${hotspotInsight.shown} stretches shown hold ${hotspotInsight.shownPct.toFixed(1)}% of located incidents, out of ${hotspotInsight.segments} groups with any.`
                    : hotspotInsight.worst
                      ? `Most injuries: ${kmLabel(hotspotInsight.worst.km_bin)}, ${fmtInt(hotspotInsight.worst.injuries)} injured in ${fmtInt(hotspotInsight.worst.total)} incidents.`
                      : null}
                </CardInsight>
              )}
            </article>

            <article className={`${styles.chartCard} inc-half inc-fill-card`}>
              <div className={styles.chartHead}>
                <div className="nc-head-main">
                  <CardIcon icon={ListOrdered} />
                  <div className={styles.headText}>
                    <h3>
                      {causeMode === "Accident causes"
                        ? "Top Accident Causes"
                        : causeMode === "Breakdown causes"
                          ? "Top Breakdown Causes"
                          : "Top Accident Types"}
                      <InfoTooltip text="Top 9 logged causes or collision types by incident count in the Range, with injuries and fatalities on hover. Choose accident causes, breakdown causes or types in the menu on the right. Accident causes and types count accidents only, and breakdown causes count breakdowns only, so the Incident type filter empties the rankings of the other type." />
                    </h3>
                  </div>
                </div>
                {/* What to rank, as a dropdown beside the sort button (19 Nov 2026, user request): three pills under
                    the title pushed this chart below its neighbour's. */}
                <div className="nct-head-tools">
                {/* Sort first, then the menu (user request), as the sort sits before View all on the other cards. */}
                <button
                  type="button"
                  className={styles.sortBtn}
                  onClick={() => setCauseSort(causeSort === "desc" ? "asc" : "desc")}
                  title={causeSort === "desc" ? "Sorted highest first — click for lowest first" : "Sorted lowest first — click for highest first"}
                  aria-label={`Sort order: ${causeSort === "desc" ? "highest first" : "lowest first"}. Activate to reverse.`}
                >
                  {causeSort === "desc" ? <ArrowDownWideNarrow size={15} /> : <ArrowUpNarrowWide size={15} />}
                </button>
                <CustomSelect
                  value={causeMode}
                  options={CAUSE_MODES.map((m) => ({ label: m, value: m }))}
                  onChange={(v) => setCauseMode(v as CauseMode)}
                />
                </div>
              </div>
              <div className={styles.chartBody}>{chartFrame(causeChart?.option ?? null, "No data for the selected filters", onCauseClick)}</div>
              {causeInsight && !error && (
                <CardInsight lead={`Top ${causeInsight.noun}: ${causeInsight.top.label}, ${fmtInt(causeInsight.top.total)} incidents.`}>
                  {causeInsight.top3Pct != null
                    ? `The top three make up ${causeInsight.top3Pct.toFixed(1)}% of the ${fmtInt(causeInsight.total)} incidents logged.`
                    : causeInsight.harm
                      ? `Highest injury rate among the bars: ${causeInsight.harm.label}, ${fmt1(((causeInsight.harm.injuries ?? 0) / causeInsight.harm.total) * 100)} injured per 100 incidents.`
                      : null}
                </CardInsight>
              )}
            </article>

            {/* Crash rate per vehicle-km by section and direction (panel C2, 11 Dec 2026): the Hotspots counts above,
                divided by the travel on each stretch. Whole record window; the page filters do not apply. */}
            <div className={`${styles.spanFull} inc-full`}>
              <CrashExposureRatesCard />
            </div>

            <article className={`${styles.chartCard} inc-half inc-wx-card`}>
              <div className={styles.chartHead}>
                <div className="nc-head-main">
                  <CardIcon icon={CloudRain} />
                  <div className={styles.headText}>
                    <h3>
                      {/* Was "Dry vs Wet: Incidents per Day" (19 Nov 2026): the unit is printed above the bars now, and it
                          reads per hour under an Hour filter. */}
                      Dry vs Wet Weather
                      <InfoTooltip text="Average incidents per day by type, dry vs. wet hours — normalized by hours of exposure (× 24) so rare wet hours compare fairly against far more abundant dry ones, not raw counts. Day and Hour narrow both sides to the same slots; choosing an hour reads per hour of that weather instead of per day." />
                    </h3>
                  </div>
                </div>
                {/* Day and Hour (testers IN-7). Card-local: they narrow this comparison only, never the tab. Each menu
                    carries its own label inside, as "Measured at" does on Traffic (19 Nov 2026, user request), and
                    Reset shows only while one of them is narrowed. */}
                <div className="nct-head-tools inc-wx-filters">
                  {(wxDay !== "all" || wxHour !== "all") && (
                    <button type="button" className="inc-wx-reset" onClick={() => { setWxDay("all"); setWxHour("all"); }}>
                      Reset
                    </button>
                  )}
                  <CustomSelect
                    prefix="Day"
                    value={wxDay}
                    onChange={(v) => setWxDay(v as WxDay)}
                    disabled={weatherSlot?.available === false}
                    title={weatherSlot?.available === false ? "Reload the page: this response predates the day and hour breakdown" : undefined}
                    options={[
                      { label: "Every day", value: "all" },
                      { label: "Weekdays", value: "weekday" },
                      { label: "Weekends", value: "weekend" },
                      ...DOW_ORDER.map((d, i) => ({ label: DOW_LABELS[i], value: String(d) })),
                    ]}
                  />
                  <CustomSelect
                    prefix="Hour"
                    value={wxHour}
                    onChange={(v) => setWxHour(v as WxHour)}
                    disabled={weatherSlot?.available === false}
                    options={[{ label: "All hours", value: "all" }, ...Array.from({ length: 24 }, (_, h) => ({ label: `${fmtHour(h)} – ${fmtHour((h + 1) % 24)}`, value: String(h) }))]}
                  />
                </div>
              </div>

              {weatherSlot?.filtered && weatherSlot.wetHours > 0 && weatherSlot.wetHours < 24 && (
                <p className="inc-caption" style={{ margin: "-6px 0 10px" }}>
                  Only {fmtInt(weatherSlot.wetHours)} wet hours fall in this slot, so the wet rate rests on few hours and moves a lot with each incident.
                </p>
              )}
              {/* Each type as its own pair of bars (19 Nov 2026, user request: cleaner). On one shared axis, accidents
                  (about 13 a day) sat as stubs under breakdowns (about 109) and the bars filled the card. Each pair is
                  scaled to its own larger value, and the figures are printed, so nothing is read off an axis. */}
              <div className={`${styles.chartBody} inc-wx`}>
                {loading && !data ? (
                  <ChartSkeleton />
                ) : error ? (
                  <div className={styles.placeholder}>Live data unavailable — is the backend running on port 4000?</div>
                ) : !weatherSlot || weatherSlot.wetHours + weatherSlot.dryHours <= 0 ? (
                  <div className={styles.placeholder}>No weather data in range</div>
                ) : (() => {
                  const w = weatherSlot;
                  const unit = w.perHour ? "per hour" : "per day";
                  const rate = (n: number, hrs: number) => wxRate(n, hrs, w.perHour);
                  const show = (r: number | null) => (r == null ? "—" : r.toFixed(w.perHour ? 2 : 1));
                  const wetPct = (w.wetHours / (w.wetHours + w.dryHours)) * 100;
                  return (
                    <>
                      {/* Rates, said outright (user, 5 Dec 2026): read at a glance the bars looked like totals over the same
                          hours, but dry weather has about three times the hours, so each bar is incidents per 24 hours (or
                          per hour) OF THAT WEATHER. */}
                      <p className="inc-wx-unit">
                        <b>Rate, not total:</b> incidents {w.perHour ? "per hour" : "per 24 hours"} of each weather, so dry and wet compare
                        fairly although it was dry {(100 - wetPct).toFixed(0)}% of the time{wxSlotPhrase ? ` · ${wxSlotPhrase}` : ""}
                      </p>
                      {(["accident", "breakdown"] as const).map((k, i) => {
                        const dry = rate(w.dry[k], w.dryHours);
                        const wet = rate(w.wet[k], w.wetHours);
                        const top = Math.max(dry ?? 0, wet ?? 0, 0.0001);
                        return (
                          <button key={k} type="button" className="inc-wx-row" onClick={() => onWeatherClick({ dataIndex: i })}>
                            <span className="inc-wx-head">
                              <b>{SOURCE_LABEL[k]}</b>
                              <span>{fmtInt(w.dry[k] + w.wet[k])} incidents in total</span>
                            </span>
                            {([["Dry", dry, w.dry[k], w.dryHours, RAMP[2]], ["Wet", wet, w.wet[k], w.wetHours, RAMP[0]]] as const).map(([name, r, n, hrs, color]) => (
                              <span key={name} className="inc-wx-bar inc-tip">
                                {/* The hover card, in the charts' tooltip layout (19 Nov 2026). */}
                                <span className="inc-tip-card" role="tooltip">
                                  <b>{SOURCE_LABEL[k]} · {name.toLowerCase()} weather</b>
                                  <span>Rate: <b>{show(r)}</b> {w.perHour ? "per hour" : "per 24 hours"} of {name.toLowerCase()} weather</span>
                                  <span>Incidents: <b>{fmtInt(n)}</b> in <b>{fmtInt(hrs)}</b> {name.toLowerCase()} hours</span>
                                  <span className="inc-tip-calc">{fmtInt(n)} ÷ {fmtInt(hrs)} h{w.perHour ? "" : " × 24"} = {show(r)}</span>
                                </span>
                                <i>{name}<small>{fmtInt(hrs)} h</small></i>
                                <span className="inc-wx-track"><span style={{ width: `${((r ?? 0) / top) * 100}%`, background: color }} /></span>
                                <b>{show(r)}<small>{w.perHour ? "/h" : "/24 h"}</small></b>
                              </span>
                            ))}
                          </button>
                        );
                      })}
                      <div className="inc-wx-hours inc-tip">
                        <span className="inc-tip-card" role="tooltip">
                          <b>Hours in view</b>
                          <span>Dry: <b>{fmtInt(w.dryHours)}</b> hours ({(100 - wetPct).toFixed(1)}%)</span>
                          <span>Wet: <b>{fmtInt(w.wetHours)}</b> hours ({wetPct.toFixed(1)}%)</span>
                        </span>
                        <span className="inc-wx-hours-label">Hours in view</span>
                        <span className="inc-wx-split" role="img" aria-label={`${(100 - wetPct).toFixed(1)}% dry, ${wetPct.toFixed(1)}% wet`}>
                          <span style={{ width: `${100 - wetPct}%`, background: RAMP[2] }} />
                          <span style={{ width: `${wetPct}%`, background: RAMP[0] }} />
                        </span>
                        <span className="inc-wx-hours-key">
                          <span><i style={{ background: RAMP[2] }} />Dry {(100 - wetPct).toFixed(1)}%</span>
                          <span><i style={{ background: RAMP[0] }} />Wet {wetPct.toFixed(1)}%</span>
                        </span>
                      </div>
                    </>
                  );
                })()}
              </div>
              {weatherInsight && !error && (
                <CardInsight
                  lead={
                    weatherInsight.mult != null
                      ? `Crashes run ${weatherInsight.mult.toFixed(2)}× as often in wet hours as dry${weatherInsight.slot ? ` on ${weatherInsight.slot}` : ""}${weatherInsight.sameHour ? ", same hour of day compared" : ""}.`
                      : `${weatherInsight.emptyReason}${weatherInsight.slot ? ` on ${weatherInsight.slot}` : ""}.`
                  }
                >
                  {weatherInsight.share
                    ? `Wet hours are ${weatherInsight.share.wetHourPct.toFixed(1)}% of the hours but carry ${weatherInsight.share.wetIncPct.toFixed(1)}% of incidents.`
                    : null}
                </CardInsight>
              )}
              {/* The like-for-like rain line (Wet or Dry chosen), as this card's second insight (2 Dec 2026, user: it sat
                  above the indicator cards squeezed into one grid column, away from the weather it is about). */}
              {weather !== "all" && rainEffect && !error && (() => {
                const acc = rainEffect.accidents.anyRain;
                const all = rainEffect.allIncidents.anyRain;
                if (acc.effectPct == null) return null;
                const clear = isClear(acc.lowPct, acc.highPct);
                const range = clear && acc.lowPct != null && acc.highPct != null
                  ? ` (95% range ${acc.lowPct > 0 ? "+" : ""}${acc.lowPct.toFixed(0)}% to ${acc.highPct > 0 ? "+" : ""}${acc.highPct.toFixed(0)}%, ${acc.days} rainy days)`
                  : " (not a clear difference)";
                return (
                  <CardInsight lead={`Rainy days (${rainEffect.method.dryDayMm} mm+): ${Math.abs(acc.effectPct).toFixed(0)}% ${acc.effectPct > 0 ? "more" : "fewer"} crashes per million vehicles.`}>
                    Like for like, against dry days of the same weekday nearby{range}
                    {all.effectPct != null && !isClear(all.lowPct, all.highPct) ? "; with breakdowns included there is no clear change." : all.effectPct != null ? `; all incidents: ${all.effectPct > 0 ? "+" : ""}${all.effectPct}%.` : "."}
                    <InfoTooltip text={METHOD_NOTE} />
                  </CardInsight>
                );
              })()}
            </article>

            <article className={`${styles.chartCard} inc-half`}>
              <div className={styles.chartHead}>
                <div className="nc-head-main">
                  <CardIcon icon={Grid3x3} />
                  <div className={styles.headText}>
                    <h3>
                      Incidents by Hour and Day
                      <InfoTooltip text="Average incidents in each hour of each weekday, normalized for how many of that weekday the Range contains. Follows Range, Weather and Incident type. Hover or click a cell for that hour’s accident and breakdown split below the grid." />
                    </h3>
                  </div>
                </div>
              </div>
              {loading && !data ? (
                <div className={styles.chartBody}><ChartSkeleton /></div>
              ) : error ? (
                <div className={styles.placeholder} style={{ height: 200 }}>{SERVER_UNREACHABLE}</div>
              ) : data && data.heatmap.length > 0 ? (
                <>
                  <HeatmapWithBreakdown heatmap={data.heatmap} range={data.range} renderMix={renderIncidentMix} />
                </>
              ) : (
                <div className={styles.placeholder} style={{ height: 200 }}>No data for the selected filters</div>
              )}
              {heatInsight && !error && (
                <CardInsight lead={`Busiest: ${DOW_FULL[heatInsight.best.row]} • ${fmtHour(heatInsight.best.hour)}, ${fmt1(heatInsight.best.avg)} incidents per ${DOW_FULL[heatInsight.best.row]} on average.`}>
                  {heatInsight.dayPct.toFixed(1)}% of incidents fall between 6 AM and 6 PM.
                </CardInsight>
              )}
            </article>

            {/* Accidents by the traffic state at the nearest exit the hour before (panel C3, 11 Dec 2026). Waze window;
                the page filters do not apply. */}
            <div className={`${styles.spanFull} inc-full`}>
              <AccidentsByTrafficStateCard />
            </div>

            {/* Dispatch response times (breakdown log); follows Range like every other card.
                Full width: with When Incidents Happen removed (it repeated the Hour x Day grid) it is the
                fifth half-width card and would otherwise sit alone beside an empty column. */}
            <div className={`${styles.spanFull} inc-full`}>
              <EventBreakdownPanel
                months={rangeMode === "custom" ? "all" : rangeMode}
                from={rangeMode === "custom" ? customFrom : undefined}
                to={rangeMode === "custom" ? customTo : undefined}
                onPick={setDetail}
              />
            </div>
          </>
        )}
      </div>

      {/* Click-to-inspect detail modal */}
      {activeTab === "Descriptive" && detail && (
        <div className={styles.detailBackdrop} role="dialog" aria-modal="true" aria-label={detail.title} onClick={() => setDetail(null)}>
          <div className={styles.detailModal} onClick={(e) => e.stopPropagation()}>
            <div className={styles.detailAccent} />
            <div className={styles.detailHeader}>
              <div className={styles.detailIcon}><Siren size={18} aria-hidden="true" /></div>
              <div className={styles.detailTitles}>
                <h3>{detail.title}</h3>
                {detail.subtitle && <p>{detail.subtitle}</p>}
              </div>
              <button className={styles.detailClose} onClick={() => setDetail(null)} aria-label="Close">
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M4.5 4.5L13.5 13.5M13.5 4.5L4.5 13.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
              </button>
            </div>
            <div className={styles.detailBody}>
              {detail.rows.map(([k, v], i) => (
                <div key={k} className={`${styles.detailRow} ${i % 2 === 0 ? styles.detailRowAlt : ""}`}>
                  <span className={styles.detailKey}>{k}</span>
                  <span className={styles.detailVal}>{v}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* View-all hotspots modal */}
      {activeTab === "Descriptive" && allHotspotsOpen && data && derived && (
        <div className={styles.detailBackdrop} role="dialog" aria-modal="true" aria-label="All hotspots" onClick={() => setAllHotspotsOpen(false)}>
          <div className={`${styles.detailModal} ${styles.impactModal}`} onClick={(e) => e.stopPropagation()}>
            <div className={styles.detailAccent} />
            <div className={styles.detailHeader}>
              <div className={styles.detailIcon}><MapPin size={18} aria-hidden="true" /></div>
              <div className={styles.detailTitles}>
                <h3>Hotspots — Full Ranking</h3>
                <p>{data.hotspots.length} stretches of road, ranked by incidents per km · click a column to sort, a row for details</p>
              </div>
              <button className={styles.detailClose} onClick={() => setAllHotspotsOpen(false)} aria-label="Close">
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M4.5 4.5L13.5 13.5M13.5 4.5L4.5 13.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
              </button>
            </div>
            <div className={styles.plazaTableWrap}>
              <table className={styles.plazaTable}>
                <SortHead cols={hotspotCols} sort={hotspotSorted.sort} onSort={hotspotSorted.toggle} />
                <tbody>
                  {hotspotSorted.sorted.map((r) => (
                    <tr key={r.km_bin} className={styles.clickableRow} onClick={() => { setAllHotspotsOpen(false); showHotspotDetail(r); }}>
                      <td className={styles.plazaRank}>{r.rank}</td>
                      <td>{kmLabelBoth(r.km_bin)}</td>
                      <td>{exitAt.nameForBin(r.km_bin) ?? "—"}</td>
                      <td className={styles.plazaNum}>{r.per_km != null ? fmtInt(r.per_km) : "—"}</td>
                      <td className={styles.plazaNum}>{fmtInt(r.total)}</td>
                      <td className={styles.plazaNum}>{fmtInt(r.accident)}</td>
                      <td className={styles.plazaNum}>{fmtInt(r.breakdown)}</td>
                      <td className={styles.plazaNum}>{fmtInt(r.injuries)}</td>
                      <td className={styles.plazaNum}>{fmtInt(r.fatalities)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
