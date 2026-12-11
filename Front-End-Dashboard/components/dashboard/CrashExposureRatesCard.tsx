"use client";

/**
 * Crash Rate per 100M Vehicle-km by Section and Direction (11 Dec 2026, panel revision C2).
 *
 * The panel asked why crashes cluster at the south and north ends "based on your analytics, not just the records".
 * A count map cannot answer that: a stretch can have more crashes simply because more vehicles drive it. This card
 * divides each stretch's crashes by the vehicle-km driven on it (a conservation count over the toll record, see
 * Back-End/src/services/incident-exposure.service.ts), so the ends and the middle compare per unit of travel, with
 * the exact Poisson 95% interval of each count, and sets the rate beside the access points per km and the crash
 * type, location and severity mix the explanation rests on.
 *
 * Reads /api/incident/exposure-rates. Whole record window: the page's Range, Weather and Incident type filters do
 * not apply, which the card says. Every figure is from the API; nothing here is a fixed estimate.
 */
import { useEffect, useMemo, useState } from "react";
import type { EChartsOption } from "echarts";
import { Gauge } from "lucide-react";
import styles from "../../app/dashboard/traffic/traffic.module.css";
import { CardIcon, CardInsight } from "./CardBits";
import CustomSelect from "./CustomSelect";
import DashboardChart from "./DashboardChart";
import InfoTooltip from "./InfoTooltip";
import StateNote from "../stage/StateNote";
import { cachedJson } from "../../lib/cached-json";
import { useChartTheme, seriesNominal, liftDarkText } from "../../lib/chart-theme";
import { ciWhiskerSeries, inkOn } from "../../lib/ci-whisker";

const BACKEND = process.env.NEXT_PUBLIC_BACKEND_URL ?? "http://localhost:4000";
const TTL_MS = 30 * 60_000;

type CrashTypeKey = "rearEnd" | "sideSwipe" | "multiple" | "selfAccident" | "plazaEquipment" | "other";
const TYPE_KEYS: CrashTypeKey[] = ["rearEnd", "sideSwipe", "multiple", "selfAccident", "plazaEquipment", "other"];
type Direction = "NB" | "SB" | "Both";
type SectionKey = "South" | "Middle" | "North";
const SECTION_ORDER: SectionKey[] = ["South", "Middle", "North"];

// Mirrors ExposureRow / ExposureRatesResult in Back-End/src/services/incident-exposure.service.ts.
type ExposureRow = {
  level: "bin" | "section" | "corridor";
  bin: number | null;
  label: string;
  section: SectionKey | null;
  direction: Direction;
  lengthKm: number;
  vehicleKm: number;
  minFlowVehicles: number | null;
  exposureReliable: boolean;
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
type ExposureData = {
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

const DIRECTIONS: { key: Direction; label: string; word: string }[] = [
  { key: "Both", label: "Both", word: "Both directions" },
  { key: "NB", label: "NB", word: "Northbound" },
  { key: "SB", label: "SB", word: "Southbound" },
];

const fmtInt = (n: number) => Math.round(n).toLocaleString("en-US");
const fmt1 = (n: number) => n.toFixed(1);
const fmt2 = (n: number) => n.toFixed(2);
const share = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : null);
const fmtShare = (v: number | null) => (v == null ? "—" : `${v.toFixed(1)}%`);
const ciText = (ci: [number, number] | null) => (ci ? `${fmt1(ci[0])}–${fmt1(ci[1])}` : "—");

/** Short name of a row for the axis and table: the section word, or the stretch's km range. */
const shortName = (r: ExposureRow) => (r.level === "section" ? (r.section ?? r.label) : r.level === "bin" ? r.label.replace(/^Km /, "") : "Corridor");

export default function CrashExposureRatesCard() {
  const chartTheme = useChartTheme();
  const SECTION_HUE = useMemo(() => {
    const [a, b, c] = seriesNominal("incident", chartTheme);
    return { South: a, Middle: b, North: c } as Record<SectionKey, string>;
  }, [chartTheme]);

  const [data, setData] = useState<ExposureData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dir, setDir] = useState<Direction>("Both");
  const [view, setView] = useState<"sections" | "stretches">("sections");

  useEffect(() => {
    let cancelled = false;
    cachedJson<{ success: boolean; data?: ExposureData; message?: string }>(`${BACKEND}/api/incident/exposure-rates`, TTL_MS, undefined, { strict: true })
      .then((json) => {
        if (cancelled) return;
        if (!json.success || !json.data) throw new Error(json.message ?? "Request failed");
        setData(json.data);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Failed to load crash rates");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const pick = useMemo(() => {
    if (!data) return null;
    const ofDir = data.rows.filter((r) => r.direction === dir);
    const sections = SECTION_ORDER.map((s) => ofDir.find((r) => r.level === "section" && r.section === s)).filter((r): r is ExposureRow => !!r);
    const bins = ofDir.filter((r) => r.level === "bin").sort((a, b) => (a.bin ?? 0) - (b.bin ?? 0));
    const corridor = ofDir.find((r) => r.level === "corridor") ?? null;
    return { sections, bins, corridor };
  }, [data, dir]);

  if (loading) {
    return (
      <article className="chart-card wide inc-card" style={{ minHeight: "320px", justifyContent: "center" }}>
        <div className="inc-loading" role="status">Loading crash rates…</div>
      </article>
    );
  }
  if (error || !data || !pick || pick.sections.length === 0) {
    return (
      <article className="chart-card wide inc-card" style={{ minHeight: "260px", justifyContent: "center" }}>
        <StateNote kind={error ? "error" : "nodata"} title="Crash rate per vehicle-km unavailable">
          {error ?? "No accident or toll records to work out crash rates from."}
        </StateNote>
      </article>
    );
  }

  const { sections, bins, corridor } = pick;
  const days = data.window.days;
  const rows = view === "sections" ? sections : bins;
  const dirWord = DIRECTIONS.find((d) => d.key === dir)?.word ?? dir;
  const labelInk = chartTheme.isDark ? "#e6edf9" : "#10213f";
  const unusable = bins.filter((r) => !r.exposureReliable);
  // † on a stretch with no usable vehicle-km, and on a total that leaves such a stretch out.
  const flagged = (r: ExposureRow) => (r.level === "bin" ? !r.exposureReliable : (r.leftOut?.stretches ?? 0) > 0);

  // Each bar is a row's rate; a stretch whose vehicle-km is not usable has no bar, and says so on hover.
  const rowTip = (r: ExposureRow) => {
    const t = r.crashes;
    const head = `<b>${r.label}</b> · ${dirWord}`;
    if (r.ratePer100mVkm == null) {
      return `${head}<br/>${fmtInt(t)} crashes<br/><span style="opacity:0.85">No rate: the toll record does not close on this stretch (the running vehicle count goes below zero), so its vehicle-km is not known. Left out of the section and corridor totals.</span>`;
    }
    const sev = share(r.severity.injury + r.severity.fatal, t);
    return (
      `${head}<br/>Rate: <b>${fmt1(r.ratePer100mVkm)}</b> crashes per 100M vehicle-km<br/>` +
      `95% interval: ${ciText(r.ci95)}<br/>` +
      `Crashes: <b>${fmtInt(t)}</b> over ${fmt2(r.vehicleKm / 1e9)} billion vehicle-km (${fmt2(r.vehicleKm / days / 1e6)} million a day)<br/>` +
      `Length ${fmt2(r.lengthKm)} km · access points ${r.rampsPerKm == null ? "—" : fmt2(r.rampsPerKm)} per km<br/>` +
      `Rear end ${fmtShare(share(r.types.rearEnd, t))} · side swipe ${fmtShare(share(r.types.sideSwipe, t))} · self accident ${fmtShare(share(r.types.selfAccident, t))}<br/>` +
      `At a toll plaza ${fmtShare(share(r.location.tollPlaza, t))} · injury or fatal ${fmtShare(sev)} · night ${fmtShare(share(r.night, t))}`
    );
  };

  const option: EChartsOption = {
    grid: { left: 56, right: 24, top: 28, bottom: view === "stretches" ? 44 : 36 },
    xAxis: {
      type: "category",
      data: rows.map((r) => (flagged(r) ? `${shortName(r)} †` : shortName(r))),
      name: view === "stretches" ? "Km post" : undefined,
      nameLocation: "middle",
      nameGap: 28,
      axisTick: { show: false },
      axisLabel: { interval: 0, fontSize: view === "stretches" ? 11 : 12.5, fontWeight: 600, color: labelInk },
    },
    yAxis: {
      type: "value",
      name: "crashes per 100M veh-km",
      nameTextStyle: { align: "left" },
      splitLine: { lineStyle: { color: chartTheme.split } },
    },
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
      formatter: (p) => {
        const i = (Array.isArray(p) ? p[0] : (p as { dataIndex: number })).dataIndex;
        const r = rows[i];
        return r ? rowTip(r) : "";
      },
    },
    series: [
      {
        type: "bar",
        name: "Rate",
        barMaxWidth: view === "sections" ? 72 : 30,
        data: rows.map((r) => {
          const hue = r.section ? SECTION_HUE[r.section] : chartTheme.text;
          return { value: r.ratePer100mVkm, itemStyle: { color: hue, borderRadius: [5, 5, 0, 0] }, label: { color: inkOn(hue) } };
        }),
        // The value sits at the foot of the bar, clear of the whisker at its top.
        label: {
          show: true,
          position: "insideBottom",
          distance: 6,
          fontSize: view === "sections" ? 12.5 : 10.5,
          fontWeight: 700,
          formatter: (q: unknown) => {
            const v = (q as { value: number | null }).value;
            return v == null ? "" : view === "sections" ? fmt1(v) : String(Math.round(v));
          },
        },
        markLine:
          corridor?.ratePer100mVkm != null
            ? {
                silent: true,
                symbol: "none",
                lineStyle: { type: "dashed", color: labelInk, opacity: 0.55 },
                label: { formatter: `Corridor ${fmt1(corridor.ratePer100mVkm)}`, position: "insideEndTop", color: labelInk, fontSize: 11 },
                data: [{ yAxis: corridor.ratePer100mVkm }],
              }
            : undefined,
      },
      ciWhiskerSeries({
        horizontal: false,
        color: labelInk,
        items: rows.flatMap((r, index) => (r.ci95 ? [{ index, low: r.ci95[0], high: r.ci95[1] }] : [])),
      }),
    ],
  };

  // Insight, from the section rows of the chosen direction.
  const ranked = sections.filter((r) => r.ratePer100mVkm != null).sort((a, b) => (b.ratePer100mVkm ?? 0) - (a.ratePer100mVkm ?? 0));
  const top = ranked[0] ?? null;
  const low = ranked.length > 1 ? ranked[ranked.length - 1] : null;
  const overlaps = (a: ExposureRow, b: ExposureRow) => !!a.ci95 && !!b.ci95 && a.ci95[0] <= b.ci95[1] && b.ci95[0] <= a.ci95[1];
  const clearOfLow = low ? ranked.filter((r) => r !== low && !overlaps(r, low)) : [];
  const list = (f: (r: ExposureRow) => string) => sections.map((r) => `${r.section} ${f(r)}`).join(", ");

  // Type shares tinted by how far above the corridor's own share they sit, so the over-represented types stand out.
  const baseShare = (k: CrashTypeKey) => (corridor ? share(corridor.types[k], corridor.crashes) : null);
  const tint = (v: number | null, base: number | null) => {
    if (v == null || base == null || v <= base) return undefined;
    const pct = Math.min(30, Math.round(((v - base) / Math.max(base, 1)) * 40));
    return { background: `color-mix(in srgb, var(--page-accent) ${pct}%, transparent)` };
  };
  const tableRows = view === "sections" ? [...sections, ...(corridor ? [corridor] : [])] : bins;
  const cov = data.coverage;
  const left = corridor?.leftOut;

  const info =
    `${data.method} ` +
    `Access points per km = on/off ramps in the stretch (silver.nlex_exit_reference; the Bocaue Barrier is not counted) over its measured length; with Both selected, the ramps of the two carriageways are added. ` +
    `Limits: ${data.limits.join(" ")} ` +
    `Window: ${data.window.from} to ${data.window.to} (${fmtInt(days)} days), the whole record; the page's Range, Weather and Incident type filters do not apply. Source: ${data.source}.`;

  return (
    <article className={styles.chartCard}>
      <div className={styles.chartHead}>
        <div className="nc-head-main">
          <CardIcon icon={Gauge} />
          <div className={styles.headText}>
            <h3>
              Crash Rate per 100M Vehicle-km by Section and Direction
              <InfoTooltip text={info} />
            </h3>
          </div>
        </div>
        <div className="nct-head-tools">
          <div className={styles.segmentedSmall} role="group" aria-label="Direction">
            {DIRECTIONS.map((d) => (
              <button key={d.key} type="button" className={dir === d.key ? "active" : ""} aria-pressed={dir === d.key} title={d.word} onClick={() => setDir(d.key)}>
                {d.label}
              </button>
            ))}
          </div>
          <CustomSelect
            prefix="View"
            value={view}
            options={[
              { label: "Sections", value: "sections" },
              { label: "5-km stretches", value: "stretches" },
            ]}
            onChange={(v) => setView(v as "sections" | "stretches")}
          />
        </div>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 16px", fontSize: "0.8rem", color: "var(--text-muted)", padding: "0 4px" }} aria-hidden="true">
        {SECTION_ORDER.map((s) => {
          const r = sections.find((x) => x.section === s);
          return (
            <span key={s} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span style={{ width: 10, height: 10, borderRadius: 3, background: SECTION_HUE[s] }} />
              {r?.label ?? s}
            </span>
          );
        })}
        <span>Whisker: 95% interval of the crash count · dashed: whole corridor</span>
      </div>

      <div className={styles.chartBody}>
        <DashboardChart option={option} height={view === "sections" ? 280 : 320} themeTweak={liftDarkText} />
      </div>

      <div className="inc-table-wrap" style={view === "stretches" ? { maxHeight: 360, overflowY: "auto" } : undefined}>
        <table className="inc-table">
          <thead>
            <tr>
              <th>{view === "sections" ? "Section" : "Stretch"}</th>
              <th title="Crashes per 100 million vehicle-km, with the exact Poisson 95% interval">Rate (95% CI)</th>
              <th>Crashes</th>
              <th title="Vehicle-km a day, millions">Veh-km/day (M)</th>
              <th title="On/off ramps per km">Access pts/km</th>
              {TYPE_KEYS.filter((k) => k !== "other").map((k) => (
                <th key={k}>{data.typeLabels[k]}</th>
              ))}
              <th>At toll plaza</th>
              <th>Injury or fatal</th>
              <th title="Night = 21:00 to 05:59">Night</th>
            </tr>
          </thead>
          <tbody>
            {tableRows.map((r) => {
              const t = r.crashes;
              const isCorridor = r.level === "corridor";
              return (
                <tr key={`${r.level}-${r.bin ?? r.section ?? "all"}`} style={isCorridor ? { fontWeight: 700 } : undefined}>
                  <td>
                    {r.section && !isCorridor ? (
                      <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 2, background: SECTION_HUE[r.section], marginRight: 7 }} aria-hidden="true" />
                    ) : null}
                    {r.label}
                    {flagged(r) ? " †" : ""}
                  </td>
                  <td>{r.ratePer100mVkm == null ? "no rate" : `${fmt1(r.ratePer100mVkm)} (${ciText(r.ci95)})`}</td>
                  <td>{fmtInt(t)}</td>
                  <td>{r.ratePer100mVkm == null ? "—" : fmt2(r.vehicleKm / days / 1e6)}</td>
                  <td>{r.rampsPerKm == null ? "—" : fmt2(r.rampsPerKm)}</td>
                  {TYPE_KEYS.filter((k) => k !== "other").map((k) => {
                    const v = share(r.types[k], t);
                    return (
                      <td key={k} style={isCorridor ? undefined : tint(v, baseShare(k))}>
                        {fmtShare(v)}
                      </td>
                    );
                  })}
                  <td>{fmtShare(share(r.location.tollPlaza, t))}</td>
                  <td>{fmtShare(share(r.severity.injury + r.severity.fatal, t))}</td>
                  <td>{fmtShare(share(r.night, t))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="inc-caption" style={{ padding: "0 4px" }}>
        Whole record, {data.window.from} to {data.window.to} ({fmtInt(days)} days); the page&apos;s filters do not apply. {fmtInt(cov.used)} of{" "}
        {fmtInt(cov.accidentsInWindow)} accidents are on the mainline from Km 12 with a carriageway (NB {fmtInt(cov.usedNb)}, SB {fmtInt(cov.usedSb)}).
        Left out: {fmtInt(cov.harborLinkEbWb)} on the Harbor Link (EB/WB), {fmtInt(cov.mainlineSouthOfKm12)} south of Km 12,{" "}
        {fmtInt(cov.otherDirectionLabel)} logged as &quot;NB/SB&quot;{cov.mainlineNoKm > 0 ? `, ${fmtInt(cov.mainlineNoKm)} with no km` : ""}; {fmtInt(cov.noDirection)} have no direction.
        {left && left.stretches > 0 && unusable.length > 0
          ? ` † ${unusable.map((r) => r.label).join(", ")}: no rate, because the toll record does not close there; its ${fmtInt(left.crashes)} ${dir === "Both" ? "" : `${dirWord.toLowerCase()} `}crashes are left out of the section and corridor totals (rows marked †), and so are its length and access points.`
          : ""}{" "}
        Shaded type shares are above the corridor&apos;s own share.
      </p>

      {top && low && top.ratePer100mVkm != null && low.ratePer100mVkm != null && (
        <CardInsight lead={`${dirWord}: ${top.section} highest at ${fmt1(top.ratePer100mVkm)} crashes per 100M vehicle-km; ${low.section} lowest at ${fmt1(low.ratePer100mVkm)}.`}>
          {`${top.section} is ${fmt1(top.ratePer100mVkm / low.ratePer100mVkm)}× ${low.section}${
            clearOfLow.length > 0 ? `; ${clearOfLow.map((r) => r.section).join(" and ")} ${clearOfLow.length > 1 ? "have" : "has"} a 95% interval clear of ${low.section}'s` : `, but the 95% intervals overlap`
          }. Access points per km: ${list((r) => (r.rampsPerKm == null ? "—" : fmt2(r.rampsPerKm)))}. Side-swipe share: ${list((r) => fmtShare(share(r.types.sideSwipe, r.crashes)))}; at a toll plaza: ${list((r) =>
            fmtShare(share(r.location.tollPlaza, r.crashes)),
          )}.`}
        </CardInsight>
      )}
    </article>
  );
}
