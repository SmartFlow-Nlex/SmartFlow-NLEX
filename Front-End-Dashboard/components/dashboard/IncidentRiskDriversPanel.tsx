"use client";

/**
 * What the Incident Models Weigh (11 Dec 2026, panel revision C2).
 *
 * Two model outputs the API already sent and nothing drew:
 *   - The GWR's local coefficients (/api/incident/spatial -> coefficients): at each exit, how the incident rate moves
 *     with the access points at the exit, the typical traffic volume and the position along the corridor. Shown as
 *     the change in the daily incident rate per unit of the factor, exp(coefficient) - 1, from the stored value.
 *   - The daily forecast's feature importance (/api/incident/predictive -> featureImportance), with plain names.
 *
 * Kept small and separate from CorridorRiskModelsPanel on purpose: that panel's hotspot grid repeats the one
 * PredictiveCorridorChart already draws above this card. Both halves say what they cannot show: the forest's
 * importance has no direction, and the GWR is descriptive (its leave-one-exit-out error is printed beside the best
 * baseline's from the stored metadata, and the card says which is lower).
 */
import { useEffect, useMemo, useState } from "react";
import type { EChartsOption } from "echarts";
import { Scale } from "lucide-react";
import styles from "../../app/dashboard/traffic/traffic.module.css";
import { CardIcon, CardInsight } from "./CardBits";
import CustomSelect from "./CustomSelect";
import DashboardChart from "./DashboardChart";
import InfoTooltip from "./InfoTooltip";
import StateNote from "../stage/StateNote";
import { cachedJson } from "../../lib/cached-json";
import { useChartTheme, seriesRamp, liftDarkText } from "../../lib/chart-theme";
import { withAlpha } from "../../lib/chart-kit";
import { fmtKm } from "../../lib/km-post";

const BACKEND = process.env.NEXT_PUBLIC_BACKEND_URL ?? "http://localhost:4000";
const TTL_MS = 30 * 60_000;

type GwrCoefficient = {
  exitId: number;
  exitName: string;
  km: number;
  variable: string;
  coefficient: number;
  stdError: number | null;
  tValue: number | null;
  significant: boolean | null;
};
type GwrMetrics = {
  MAE?: number;
  n?: number;
  loocv_mae?: number | null;
  loocv_n?: number;
  loocv_comparison?: Record<string, number>;
  loocv_best_baseline?: string;
  loocv_beats_best_baseline?: boolean;
};
type SpatialData = {
  coefficients: GwrCoefficient[];
  metadata: { gwr?: { bandwidth?: number; metrics?: GwrMetrics; variables?: string[] } } | null;
  trainedAt: string | null;
};
type PredictiveData = {
  featureImportance: { feature: string; importance: number }[];
  modelInfo?: { championModel?: string | null; trainedAt?: string | null };
};

/** The GWR's three factors: what one unit of each is, in words. */
const FACTORS: { key: string; label: string; unit: string }[] = [
  { key: "access_count", label: "Access points at the exit", unit: "per extra access point" },
  { key: "mean_log_volume", label: "Typical traffic volume", unit: "per +1 in log daily volume (about 2.7× the traffic)" },
  { key: "km", label: "Position along the corridor", unit: "per km further north" },
];

/** Plain names for the forecast's features (Back-End/incident_model_scripts/incident_study.py builds them). */
const FEATURE_LABEL: Record<string, string> = {
  log_volume: "Traffic volume that day (log)",
  volume_ratio_7: "Traffic vs its 7-day average",
  lag_1: "Incidents the day before",
  lag_7: "Incidents a week before",
  lag_14: "Incidents two weeks before",
  roll_mean_7: "Average incidents, last 7 days",
  roll_mean_14: "Average incidents, last 14 days",
  roll_mean_28: "Average incidents, last 28 days",
  lag_364: "Incidents on the same weekday a year before",
  yoy_mean_5: "Average incidents around the same date a year before",
  dow: "Day of the week",
  is_weekend: "Weekend",
  month: "Month",
  doy_sin1: "Time of year (yearly cycle, sine)",
  doy_cos1: "Time of year (yearly cycle, cosine)",
  doy_sin2: "Time of year (half-year cycle, sine)",
  doy_cos2: "Time of year (half-year cycle, cosine)",
  doy_sin3: "Time of year (4-month cycle, sine)",
  doy_cos3: "Time of year (4-month cycle, cosine)",
  is_holiday: "Public holiday",
  holiday_eve: "Day before a holiday",
  holiday_after: "Day after a holiday",
  holy_week: "Holy Week",
  xmas_season: "Christmas season",
  all_saints: "All Saints' Day period (Undas)",
  rain_mm: "Rainfall (mm)",
};
const featureLabel = (f: string) => FEATURE_LABEL[f] ?? f.replace(/_/g, " ");
const TOP_FEATURES = 10;

const pctEffect = (coef: number) => (Math.exp(coef) - 1) * 100;
const fmtSigned = (v: number, d = 1) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(d)}%`;
const fmtNum = (v: number, d = 3) => v.toFixed(d);

type Envelope<T> = { success: boolean; data?: T; message?: string };

export default function IncidentRiskDriversPanel() {
  const chartTheme = useChartTheme();
  const RAMP = seriesRamp("incident", chartTheme);
  const [spatial, setSpatial] = useState<SpatialData | null>(null);
  const [predictive, setPredictive] = useState<PredictiveData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [factor, setFactor] = useState<string>("access_count");

  useEffect(() => {
    let cancelled = false;
    const unwrap = <T,>(j: Envelope<T>): T => {
      if (!j.success || !j.data) throw new Error(j.message ?? "Request failed");
      return j.data;
    };
    // Either half can show without the other.
    Promise.allSettled([
      cachedJson<Envelope<SpatialData>>(`${BACKEND}/api/incident/spatial`, TTL_MS, undefined, { strict: true }).then(unwrap),
      cachedJson<Envelope<PredictiveData>>(`${BACKEND}/api/incident/predictive`, TTL_MS, undefined, { strict: true }).then(unwrap),
    ]).then(([s, p]) => {
      if (cancelled) return;
      if (s.status === "fulfilled") setSpatial(s.value);
      if (p.status === "fulfilled") setPredictive(p.value);
      if (s.status === "rejected" && p.status === "rejected") {
        const e = s.reason;
        setError(e instanceof Error ? e.message : "Failed to load the incident models");
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const gwr = useMemo(() => {
    if (!spatial) return null;
    const byFactor = new Map<string, GwrCoefficient[]>();
    for (const c of spatial.coefficients) {
      if (c.variable === "intercept") continue;
      const arr = byFactor.get(c.variable) ?? [];
      arr.push(c);
      byFactor.set(c.variable, arr);
    }
    for (const arr of byFactor.values()) arr.sort((a, b) => a.km - b.km);
    const summary = FACTORS.filter((f) => byFactor.has(f.key)).map((f) => {
      const arr = byFactor.get(f.key) ?? [];
      return {
        ...f,
        n: arr.length,
        positive: arr.filter((c) => c.coefficient > 0).length,
        significant: arr.filter((c) => c.significant).length,
        sigPositive: arr.filter((c) => c.significant && c.coefficient > 0).length,
        sigNegative: arr.filter((c) => c.significant && c.coefficient < 0).length,
        strongest: arr.reduce<GwrCoefficient | null>((b, c) => (!b || Math.abs(c.coefficient) > Math.abs(b.coefficient) ? c : b), null),
      };
    });
    return { byFactor, summary };
  }, [spatial]);

  const features = useMemo(() => {
    const list = predictive?.featureImportance ?? [];
    const total = list.reduce((s, f) => s + (Number.isFinite(f.importance) ? f.importance : 0), 0);
    if (!(total > 0)) return [];
    return [...list].sort((a, b) => b.importance - a.importance).map((f) => ({ ...f, pct: (f.importance / total) * 100 }));
  }, [predictive]);

  if (loading) {
    return (
      <article className="chart-card wide inc-card" style={{ minHeight: "300px", justifyContent: "center" }}>
        <div className="inc-loading" role="status">Loading what the models weigh…</div>
      </article>
    );
  }
  const hasGwr = !!gwr && gwr.summary.length > 0;
  if (error || (!hasGwr && features.length === 0)) {
    return (
      <article className="chart-card wide inc-card" style={{ minHeight: "240px", justifyContent: "center" }}>
        <StateNote kind={error ? "error" : "nodata"} title="Model drivers unavailable">
          {error ?? "No trained GWR coefficients or forecast feature importance yet."}
        </StateNote>
      </article>
    );
  }

  const labelInk = chartTheme.isDark ? "#e6edf9" : "#10213f";
  const active = FACTORS.find((f) => f.key === factor) ?? FACTORS[0];
  const coefs = gwr?.byFactor.get(active.key) ?? [];
  const metrics = spatial?.metadata?.gwr?.metrics;
  const cmp = metrics?.loocv_comparison ?? null;
  const bestBaseline = metrics?.loocv_best_baseline ?? null;
  const bestBaselineMae = bestBaseline && cmp ? cmp[bestBaseline] : null;
  const gwrLoocv = metrics?.loocv_mae ?? null;

  const gwrOption: EChartsOption = {
    grid: { left: 52, right: 12, top: 18, bottom: 70 },
    xAxis: {
      type: "category",
      data: coefs.map((c) => c.exitName),
      axisTick: { show: false },
      axisLabel: { interval: 0, rotate: 50, fontSize: 10.5, color: labelInk, width: 90, overflow: "truncate" },
    },
    yAxis: {
      type: "value",
      name: "% change in incident rate",
      nameTextStyle: { align: "left" },
      axisLabel: { formatter: (v: number) => `${v}%` },
      splitLine: { lineStyle: { color: chartTheme.split } },
    },
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
      formatter: (p) => {
        const i = (Array.isArray(p) ? p[0] : (p as { dataIndex: number })).dataIndex;
        const c = coefs[i];
        if (!c) return "";
        return (
          `<b>${c.exitName}</b> (Km ${fmtKm(c.km)})<br/>${active.label}: <b>${fmtSigned(pctEffect(c.coefficient))}</b> ${active.unit}<br/>` +
          `Coefficient ${fmtNum(c.coefficient, 4)}${c.stdError != null ? `, s.e. ${fmtNum(c.stdError, 4)}` : ""}${c.tValue != null ? `, t = ${c.tValue.toFixed(2)}` : ""}<br/>` +
          (c.significant ? "Locally significant (|t| > 1.96)" : "Not significant at this exit (|t| ≤ 1.96)")
        );
      },
    },
    series: [
      {
        type: "bar",
        barMaxWidth: 18,
        data: coefs.map((c) => ({
          value: Number(pctEffect(c.coefficient).toFixed(2)),
          itemStyle: {
            color: c.significant ? RAMP[2] : withAlpha(RAMP[2], 0.32),
            borderRadius: c.coefficient >= 0 ? [4, 4, 0, 0] : [0, 0, 4, 4],
          },
        })),
        markLine: { silent: true, symbol: "none", lineStyle: { color: labelInk, opacity: 0.5 }, label: { show: false }, data: [{ yAxis: 0 }] },
      },
    ],
  };

  const shownFeatures = features.slice(0, TOP_FEATURES);
  const featShown = [...shownFeatures].reverse();
  const featOption: EChartsOption = {
    grid: { left: 250, right: 56, top: 4, bottom: 4 },
    xAxis: { type: "value", axisLabel: { show: false }, splitLine: { show: false } },
    yAxis: {
      type: "category",
      data: featShown.map((f) => featureLabel(f.feature)),
      axisTick: { show: false },
      axisLine: { show: false },
      axisLabel: { interval: 0, fontSize: 12, fontWeight: 600, color: labelInk, width: 236, overflow: "truncate" },
    },
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "none" },
      formatter: (p) => {
        const i = (Array.isArray(p) ? p[0] : (p as { dataIndex: number })).dataIndex;
        const f = featShown[i];
        return f ? `<b>${featureLabel(f.feature)}</b><br/><span style="opacity:0.8">${f.feature}</span><br/>${f.pct.toFixed(1)}% of the forest's total importance` : "";
      },
    },
    series: [
      {
        type: "bar",
        barWidth: 12,
        data: featShown.map((f) => ({ value: Number(f.pct.toFixed(2)), itemStyle: { color: RAMP[1], borderRadius: [0, 5, 5, 0] } })),
        label: { show: true, position: "right", color: labelInk, fontSize: 11.5, fontWeight: 700, formatter: (q: unknown) => `${(q as { value: number }).value.toFixed(1)}%` },
        showBackground: true,
        backgroundStyle: { color: chartTheme.isDark ? "rgba(255, 255, 255, 0.05)" : "rgba(16, 33, 63, 0.05)", borderRadius: 5 },
      },
    ],
  };

  const access = gwr?.summary.find((s) => s.key === "access_count") ?? null;
  const volume = gwr?.summary.find((s) => s.key === "mean_log_volume") ?? null;
  const topFeature = features[0] ?? null;
  const champion = predictive?.modelInfo?.championModel ?? null;
  const isForest = !!champion && /forest|boost|tree|xgb|lgbm/i.test(champion);

  const info =
    "Left: the geographically weighted regression (GWR) fitted to each of the 20 exits' mean daily incident rate (accidents and breakdowns together) with three factors: the access points at the exit, its typical daily traffic volume (log) and its km. " +
    "A GWR lets each factor's effect differ along the corridor; a bar is that exit's local effect, shown as the change in the incident rate per unit of the factor, exp(coefficient) − 1. Solid bars are locally significant (|t| > 1.96). " +
    "It is fitted to 20 exits and scored in-sample and by leaving one exit out: a description of where the factors bear, not a forecast. " +
    "Right: how much the daily incident forecast's champion model leaned on each input, as a share of its total importance. Tree-model importance says how much a feature was used, not whether it raises or lowers the count. " +
    "Source: gold.ml_incident_spatial_coefficients and ml_incident_spatial_metadata; ml_training_metadata (feature_importance).";

  return (
    <article className={styles.chartCard}>
      <div className={styles.chartHead}>
        <div className="nc-head-main">
          <CardIcon icon={Scale} />
          <div className={styles.headText}>
            <h3>
              What the Incident Models Weigh
              <InfoTooltip text={info} />
            </h3>
          </div>
        </div>
        {hasGwr && (
          <div className="nct-head-tools">
            <CustomSelect
              prefix="Factor"
              value={active.key}
              options={(gwr?.summary ?? []).map((s) => ({ label: s.label, value: s.key }))}
              onChange={(v) => setFactor(v)}
            />
          </div>
        )}
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 20 }}>
        {hasGwr && (
          <section style={{ flex: "1 1 420px", minWidth: 0 }} aria-label="GWR local effects">
            <p className="inc-caption" style={{ padding: "0 4px" }}>
              <b>Where each factor bears (GWR, by exit, south to north).</b> {active.label}: change in the daily incident rate {active.unit}. Faded bars are not significant at that exit.
            </p>
            <DashboardChart option={gwrOption} height={300} themeTweak={liftDarkText} />
            <div className="inc-table-wrap">
              <table className="inc-table">
                <thead>
                  <tr>
                    <th>Factor</th>
                    <th>Positive at</th>
                    <th>Significant at</th>
                    <th>Strongest</th>
                  </tr>
                </thead>
                <tbody>
                  {(gwr?.summary ?? []).map((s) => (
                    <tr key={s.key}>
                      <td>{s.label}</td>
                      <td>
                        {s.positive} of {s.n} exits
                      </td>
                      <td>
                        {s.significant} ({s.sigPositive} up, {s.sigNegative} down)
                      </td>
                      <td>{s.strongest ? `${s.strongest.exitName}, ${fmtSigned(pctEffect(s.strongest.coefficient))}` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {gwrLoocv != null && bestBaseline && bestBaselineMae != null && (
              <p className="inc-caption" style={{ padding: "6px 4px 0" }}>
                Leaving one exit out, the GWR misses by {gwrLoocv.toFixed(2)} incidents a day on average; the best simple baseline ({bestBaseline.replace(/ \(baseline\)$/, "").toLowerCase()}) by{" "}
                {bestBaselineMae.toFixed(2)}.{" "}
                {metrics?.loocv_beats_best_baseline === false || gwrLoocv > bestBaselineMae
                  ? "The GWR does not beat it, so read the bars as a description of the record, not a prediction."
                  : "The GWR beats it."}
                {spatial?.trainedAt ? ` Trained ${spatial.trainedAt.slice(0, 10)}.` : ""}
              </p>
            )}
          </section>
        )}

        {shownFeatures.length > 0 && (
          <section style={{ flex: "1 1 420px", minWidth: 0 }} aria-label="Forecast feature importance">
            <p className="inc-caption" style={{ padding: "0 4px" }}>
              <b>What the daily forecast leans on{champion ? ` (${champion})` : ""}.</b> Top {shownFeatures.length} of {features.length} inputs, share of total importance.
              {isForest || !champion ? " Importance has no sign: it shows how much an input was used, not which way it pushes." : ""}
            </p>
            <DashboardChart option={featOption} height={shownFeatures.length * 30 + 12} themeTweak={liftDarkText} />
            {predictive?.modelInfo?.trainedAt && (
              <p className="inc-caption" style={{ padding: "6px 4px 0" }}>Trained {predictive.modelInfo.trainedAt.slice(0, 10)}.</p>
            )}
          </section>
        )}
      </div>

      {(access || topFeature) && (
        <CardInsight
          lead={
            access
              ? `Access points at the exit: the GWR's local effect is positive at ${access.positive} of ${access.n} exits and significant at ${access.significant} (${access.sigPositive} up, ${access.sigNegative} down).`
              : `The forecast leans most on ${featureLabel(topFeature!.feature).toLowerCase()}.`
          }
        >
          {[
            access?.strongest ? `Strongest at ${access.strongest.exitName}, ${fmtSigned(pctEffect(access.strongest.coefficient))} per extra access point.` : null,
            volume ? `Traffic volume is positive at ${volume.positive} of ${volume.n} and significant at ${volume.significant}.` : null,
            access && topFeature ? `Day to day, the forecast leans most on ${featureLabel(topFeature.feature).toLowerCase()} (${topFeature.pct.toFixed(1)}% of its importance).` : null,
          ]
            .filter(Boolean)
            .join(" ")}
        </CardInsight>
      )}
    </article>
  );
}
