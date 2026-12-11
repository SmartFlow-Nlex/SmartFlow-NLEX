"use client";

/**
 * Accidents by Traffic Condition (11 Dec 2026, panel revision C3).
 *
 * The panel asked how crowded vs free-flowing ("maluwag") traffic bears on accidents. Each mainline accident in the
 * Waze window is given the traffic state at its nearest exit in the clock hour before it (the congestion model's
 * Congested / Slow / Free-flow cut), and the crashes in each state are divided by the exit-hours spent in that state,
 * so a state is not "riskier" only because it is common. Bars carry the exact Poisson 95% interval; the table sets
 * the crash type and severity mix beside them, with the chi-square test of whether the mix differs between states.
 *
 * Reads /api/incident/by-traffic-state (Back-End/src/services/incident-exposure.service.ts). It is an association,
 * not proof of cause, and the card says so. Every figure is from the API.
 */
import { useEffect, useMemo, useState } from "react";
import type { EChartsOption } from "echarts";
import { TrafficCone } from "lucide-react";
import styles from "../../app/dashboard/traffic/traffic.module.css";
import { CardIcon, CardInsight } from "./CardBits";
import DashboardChart from "./DashboardChart";
import InfoTooltip from "./InfoTooltip";
import StateNote from "../stage/StateNote";
import { cachedJson } from "../../lib/cached-json";
import { useChartTheme, seriesRamp, liftDarkText } from "../../lib/chart-theme";
import { ciWhiskerSeries, inkOn } from "../../lib/ci-whisker";

const BACKEND = process.env.NEXT_PUBLIC_BACKEND_URL ?? "http://localhost:4000";
const TTL_MS = 30 * 60_000;

type CrashTypeKey = "rearEnd" | "sideSwipe" | "multiple" | "selfAccident" | "plazaEquipment" | "other";
const TYPE_KEYS: CrashTypeKey[] = ["rearEnd", "sideSwipe", "multiple", "selfAccident", "plazaEquipment", "other"];
type Period = "all" | "day" | "night";
type StateKey = "congested" | "slow" | "freeFlow" | "freeFlowJam" | "freeFlowNoJam";
const STATE_ORDER: StateKey[] = ["congested", "slow", "freeFlow", "freeFlowJam", "freeFlowNoJam"];

// Mirrors TrafficStateRow / TrafficStateResult in Back-End/src/services/incident-exposure.service.ts.
type StateRow = {
  state: StateKey;
  parent: "freeFlow" | null;
  label: string;
  band: string;
  period: Period;
  exposureHours: number;
  crashes: number;
  ratePer1000Hours: number | null;
  ci95: [number, number] | null;
  nb: number;
  sb: number;
  types: Record<CrashTypeKey, number>;
  severity: { pdo: number; injury: number; fatal: number };
};
type ChiSquare = { statistic: number; df: number; pValue: number; cellsExpectedUnder5: number; cells: number };
type TrafficStateData = {
  window: { from: string; to: string; collectedDays: number; exits: number };
  coverage: { accidentsInWindow: number; priorHourUncollected: number; used: number };
  rows: StateRow[];
  tests: Record<Period, { types: ChiSquare | null; severity: ChiSquare | null }>;
  typeLabels: Record<CrashTypeKey, string>;
  thresholds: { congestedBelowKmh: number; slowBelowKmh: number; nightFromHour: number; nightToHour: number };
  method: string;
  limits: string[];
  source: string;
};

const fmtInt = (n: number) => Math.round(n).toLocaleString("en-US");
const fmt1 = (n: number) => n.toFixed(1);
const share = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : null);
const fmtShare = (v: number | null) => (v == null ? "—" : `${v.toFixed(1)}%`);
const ciText = (ci: [number, number] | null) => (ci ? `${ci[0].toFixed(1)}–${ci[1].toFixed(1)}` : "—");
const fmtP = (p: number) => (p < 0.001 ? "p < 0.001" : `p = ${p.toFixed(3)}`);
const hh = (h: number) => String(h).padStart(2, "0");

function testText(name: string, t: ChiSquare | null): string | null {
  if (!t) return null;
  const verdict = t.pValue < 0.05 ? "differs between the three states" : "does not differ clearly between the three states";
  const small = t.cellsExpectedUnder5 > 0 ? ` (${t.cellsExpectedUnder5} of ${t.cells} cells expect fewer than 5, so read it with care)` : "";
  return `${name} ${verdict}: χ² = ${fmt1(t.statistic)}, df = ${t.df}, ${fmtP(t.pValue)}${small}.`;
}

export default function AccidentsByTrafficStateCard() {
  const chartTheme = useChartTheme();
  const RAMP = seriesRamp("incident", chartTheme);

  const [data, setData] = useState<TrafficStateData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [period, setPeriod] = useState<Period>("all");

  useEffect(() => {
    let cancelled = false;
    cachedJson<{ success: boolean; data?: TrafficStateData; message?: string }>(`${BACKEND}/api/incident/by-traffic-state`, TTL_MS, undefined, { strict: true })
      .then((json) => {
        if (cancelled) return;
        if (!json.success || !json.data) throw new Error(json.message ?? "Request failed");
        setData(json.data);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Failed to load accidents by traffic condition");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const rows = useMemo(() => {
    if (!data) return [];
    return STATE_ORDER.map((s) => data.rows.find((r) => r.period === period && r.state === s)).filter((r): r is StateRow => !!r);
  }, [data, period]);

  if (loading) {
    return (
      <article className="chart-card wide inc-card" style={{ minHeight: "320px", justifyContent: "center" }}>
        <div className="inc-loading" role="status">Loading accidents by traffic condition…</div>
      </article>
    );
  }
  if (error || !data || rows.length === 0) {
    return (
      <article className="chart-card wide inc-card" style={{ minHeight: "260px", justifyContent: "center" }}>
        <StateNote kind={error ? "error" : "nodata"} title="Accidents by traffic condition unavailable">
          {error ?? "No Waze traffic history or accidents to compare."}
        </StateNote>
      </article>
    );
  }

  const th = data.thresholds;
  const PERIODS: { key: Period; label: string; title: string }[] = [
    { key: "all", label: "All hours", title: "Every hour of the day" },
    { key: "day", label: "Day", title: `${hh(th.nightToHour)}:00 to ${hh(th.nightFromHour - 1)}:59` },
    { key: "night", label: "Night", title: `${hh(th.nightFromHour)}:00 to ${hh((th.nightToHour + 23) % 24)}:59` },
  ];
  const periodWord = period === "all" ? "All hours" : `${PERIODS.find((p) => p.key === period)?.label} (${PERIODS.find((p) => p.key === period)?.title})`;
  const main = rows.filter((r) => r.parent == null);
  const totalHours = main.reduce((s, r) => s + r.exposureHours, 0);
  const totalCrashes = main.reduce((s, r) => s + r.crashes, 0);
  const labelInk = chartTheme.isDark ? "#e6edf9" : "#10213f";
  // Ordered by speed: congested darkest. The two free-flow parts keep free-flow's colour with a dashed edge.
  const colorOf = (r: StateRow) => (r.state === "congested" ? RAMP[2] : r.state === "slow" ? RAMP[1] : RAMP[0]);
  const axisName = (r: StateRow) => (r.parent ? `of which ${r.state === "freeFlowJam" ? "moving jam" : "no jam"}` : r.label);
  // The state in a sentence, for the insight.
  const inWords = (r: StateRow) =>
    r.state === "freeFlowJam"
      ? `free-flow hours with a moving jam (${th.slowBelowKmh} km/h or faster)`
      : r.state === "freeFlowNoJam"
        ? "free-flow hours with no jam"
        : `${r.label.toLowerCase()} traffic`;

  // Category axes draw index 0 at the bottom, so the rows go in reversed to read top-down.
  const shown = [...rows].reverse();
  const option: EChartsOption = {
    grid: { left: 150, right: 28, top: 6, bottom: 30 },
    xAxis: {
      type: "value",
      name: "crashes per 1,000 exit-hours",
      nameLocation: "middle",
      nameGap: 22,
      splitLine: { lineStyle: { color: chartTheme.split } },
    },
    yAxis: {
      type: "category",
      data: shown.map(axisName),
      axisTick: { show: false },
      axisLine: { show: false },
      axisLabel: { interval: 0, fontSize: 12.5, fontWeight: 600, color: labelInk, width: 138, overflow: "truncate", margin: 12 },
    },
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
      formatter: (p) => {
        const i = (Array.isArray(p) ? p[0] : (p as { dataIndex: number })).dataIndex;
        const r = shown[i];
        if (!r) return "";
        return (
          `<b>${r.label}</b> · ${r.band}<br/>` +
          `Rate: <b>${r.ratePer1000Hours == null ? "—" : fmt1(r.ratePer1000Hours)}</b> crashes per 1,000 exit-hours<br/>` +
          `95% interval: ${ciText(r.ci95)}<br/>` +
          `Crashes: <b>${fmtInt(r.crashes)}</b> (NB ${fmtInt(r.nb)}, SB ${fmtInt(r.sb)}) over ${fmtInt(r.exposureHours)} exit-hours<br/>` +
          `${fmtShare(share(r.exposureHours, totalHours))} of the exit-hours, ${fmtShare(share(r.crashes, totalCrashes))} of the crashes`
        );
      },
    },
    series: [
      {
        type: "bar",
        name: "Rate",
        barWidth: 18,
        data: shown.map((r) => ({
          value: r.ratePer1000Hours,
          itemStyle: r.parent
            ? { color: colorOf(r), borderRadius: [0, 5, 5, 0], borderColor: RAMP[2], borderType: "dashed" as const, borderWidth: 1 }
            : { color: colorOf(r), borderRadius: [0, 5, 5, 0] },
          label: { color: inkOn(colorOf(r)) },
        })),
        label: {
          show: true,
          position: "insideLeft",
          distance: 8,
          fontSize: 12,
          fontWeight: 700,
          formatter: (q: unknown) => {
            const v = (q as { value: number | null }).value;
            return v == null ? "" : fmt1(v);
          },
        },
      },
      ciWhiskerSeries({
        horizontal: true,
        color: labelInk,
        items: shown.flatMap((r, index) => (r.ci95 ? [{ index, low: r.ci95[0], high: r.ci95[1] }] : [])),
      }),
    ],
  };

  // Shares tinted by how far above the period's overall share they sit.
  const overall = (k: CrashTypeKey) => share(main.reduce((s, r) => s + r.types[k], 0), totalCrashes);
  const overallInjFatal = share(main.reduce((s, r) => s + r.severity.injury + r.severity.fatal, 0), totalCrashes);
  const tint = (v: number | null, base: number | null) => {
    if (v == null || base == null || v <= base) return undefined;
    const pct = Math.min(30, Math.round(((v - base) / Math.max(base, 1)) * 40));
    return { background: `color-mix(in srgb, var(--page-accent) ${pct}%, transparent)` };
  };

  // Insight: highest and lowest rate among all rows drawn, and how their mix differs.
  const rated = rows.filter((r) => r.ratePer1000Hours != null);
  const hi = rated.reduce<StateRow | null>((b, r) => (!b || (r.ratePer1000Hours ?? 0) > (b.ratePer1000Hours ?? 0) ? r : b), null);
  const lo = rated.reduce<StateRow | null>((b, r) => (!b || (r.ratePer1000Hours ?? 0) < (b.ratePer1000Hours ?? 0) ? r : b), null);
  const ciApart = hi && lo && hi.ci95 && lo.ci95 ? hi.ci95[0] > lo.ci95[1] : false;
  const test = data.tests[period];
  const cov = data.coverage;

  const info =
    `${data.method} ` +
    `Day = ${PERIODS[1].title}, Night = ${PERIODS[2].title}, by the accident's hour. ` +
    `Limits: ${data.limits.join(" ")} ` +
    `Window: ${data.window.from} to ${data.window.to}, ${fmtInt(data.window.collectedDays)} days collected at ${data.window.exits} exits; the page's Range, Weather and Incident type filters do not apply. Source: ${data.source}.`;

  return (
    <article className={styles.chartCard}>
      <div className={styles.chartHead}>
        <div className="nc-head-main">
          <CardIcon icon={TrafficCone} />
          <div className={styles.headText}>
            <h3>
              Accidents by Traffic Condition
              <InfoTooltip text={info} />
            </h3>
          </div>
        </div>
        <div className="nct-head-tools">
          <div className={styles.segmentedSmall} role="group" aria-label="Hours">
            {PERIODS.map((p) => (
              <button key={p.key} type="button" className={period === p.key ? "active" : ""} aria-pressed={period === p.key} title={p.title} onClick={() => setPeriod(p.key)}>
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <p className="inc-caption" style={{ padding: "0 4px" }}>
        Traffic at the nearest exit in the hour before each accident: Congested under {th.congestedBelowKmh} km/h, Slow {th.congestedBelowKmh}–{th.slowBelowKmh} km/h,
        Free-flow {th.slowBelowKmh} km/h or faster or no jam. Rate = accidents per 1,000 exit-hours spent in that state; whisker = 95% interval. {periodWord}.
      </p>

      <div className={styles.chartBody}>
        <DashboardChart option={option} height={rows.length * 40 + 44} themeTweak={liftDarkText} />
      </div>

      <div className="inc-table-wrap">
        <table className="inc-table">
          <thead>
            <tr>
              <th>Traffic state</th>
              <th>Crashes</th>
              <th title="Share of the exit-hours in this period">Exit-hours</th>
              {TYPE_KEYS.map((k) => (
                <th key={k}>{data.typeLabels[k]}</th>
              ))}
              <th>Injury</th>
              <th>Fatal</th>
              <th>Injury or fatal</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const t = r.crashes;
              const injFatal = share(r.severity.injury + r.severity.fatal, t);
              return (
                <tr key={r.state}>
                  <td style={r.parent ? { paddingLeft: 22, fontWeight: 400 } : undefined}>
                    <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 2, background: colorOf(r), marginRight: 7 }} aria-hidden="true" />
                    {r.parent ? axisName(r) : r.label}
                  </td>
                  <td>{fmtInt(t)}</td>
                  <td>{fmtShare(share(r.exposureHours, totalHours))}</td>
                  {TYPE_KEYS.map((k) => {
                    const v = share(r.types[k], t);
                    return (
                      <td key={k} style={tint(v, overall(k))}>
                        {fmtShare(v)}
                      </td>
                    );
                  })}
                  <td>{fmtShare(share(r.severity.injury, t))}</td>
                  <td>{fmtShare(share(r.severity.fatal, t))}</td>
                  <td style={tint(injFatal, overallInjFatal)}>{fmtShare(injFatal)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="inc-caption" style={{ padding: "0 4px" }}>
        {[testText("Crash type mix", test?.types ?? null), testText("Severity mix (no injury / injury / fatal)", test?.severity ?? null)].filter(Boolean).join(" ")} Shaded shares are above
        the period&apos;s overall share. Waze window {data.window.from} to {data.window.to}: {fmtInt(data.window.collectedDays)} days collected, {data.window.exits} exits,{" "}
        {fmtInt(totalHours)} exit-hours in this view. {fmtInt(cov.used)} of {fmtInt(cov.accidentsInWindow)} mainline accidents used; {fmtInt(cov.priorHourUncollected)} left out
        because the hour before fell on a day Waze did not collect. The state is per exit for both directions (Waze has no carriageway). An association, not proof of cause.
      </p>

      {hi && lo && hi !== lo && hi.ratePer1000Hours != null && lo.ratePer1000Hours != null && (
        <CardInsight
          lead={`${period === "all" ? "" : `${PERIODS.find((p) => p.key === period)?.label}: `}highest rate in ${inWords(hi)}, ${fmt1(hi.ratePer1000Hours)} accidents per 1,000 exit-hours (${ciText(hi.ci95)}); lowest in ${inWords(lo)}, ${fmt1(lo.ratePer1000Hours)}.`}
        >
          {`That is ${fmt1(hi.ratePer1000Hours / lo.ratePer1000Hours)}×${ciApart ? ", with the 95% intervals apart" : ", but the 95% intervals overlap"}. Rear end is ${fmtShare(share(hi.types.rearEnd, hi.crashes))} of the accidents in the first against ${fmtShare(
            share(lo.types.rearEnd, lo.crashes),
          )} in the second; self accidents ${fmtShare(share(hi.types.selfAccident, hi.crashes))} against ${fmtShare(share(lo.types.selfAccident, lo.crashes))}. Busier hours also carry more vehicles, so this is an association, not a cause.`}
        </CardInsight>
      )}
    </article>
  );
}
