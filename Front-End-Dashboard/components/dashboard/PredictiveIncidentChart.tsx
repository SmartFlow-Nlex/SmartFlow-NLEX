"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useThemeTokens, zoneTints } from "./useThemeTokens";
import { useRouter } from "next/navigation";
import type { EChartsOption } from "echarts";
import DashboardChart from "./DashboardChart";
import InfoTooltip from "./InfoTooltip";
import StateNote from "../stage/StateNote";
import { withAlpha } from "../../lib/chart-kit";
import { aggregateSeries } from "./aggregateSeries";
import IncidentNarrative, { metricHintFor, modelHintFor } from "./IncidentNarrative";
import EvidenceModal from "./EvidenceModal";
import { GenerateReportButton } from "./NarrativePanel";
import { BarChart3, CloudRain, ShieldCheck, Siren } from "lucide-react";
import { EvidenceHeading } from "./WeatherEvidencePanel";
import {
  META,
  MODELS,
  RAIN_COLOR,
  fmtDate,
  fmtDateFull,
  fmtInt,
  fmtNum,
  fmtTrainedAt,
  type ModelKey,
  type PredictiveData,
} from "./incidentPredictive.shared";

const BACKEND = process.env.NEXT_PUBLIC_BACKEND_URL ?? "http://localhost:4000";

// ModelKey, MODELS, META, the response types and the formatters all live in
// ./incidentPredictive.shared so this chart, the narrative and the visual
// analysis panels cannot disagree about a model's label or hue.

// Driven by the Range/Weather strip on the incident page so the Predictive tab
// answers to the same controls the Descriptive tab does.
type Props = {
  months?: "3" | "12" | "all";
  from?: string;
  to?: string;
  weather?: "all" | "dry" | "wet";
  // Fired whenever a response lands, so the page can lift dataBounds into its
  // own state and pass minDate/maxDate down to the Range control's date
  // picker. The page has no other way to know these — they come from the API,
  // not from anything computed client-side.
  onDataBoundsChange?: (bounds: { minDate: string; maxDate: string }) => void;
  // Fired alongside onDataBoundsChange with the same response's
  // weatherApplicable, so the page can disable the Weather chips when the
  // current Range has nothing for them to filter.
  onWeatherApplicableChange?: (applicable: boolean) => void;
  /** When given, the card shows its own Range control (19 Nov 2026, as Traffic's Volume Forecast): it is the only
   *  chart on the Predictive tab the Range affects, so the page drops its filter bar there. */
  onMonthsChange?: (m: "3" | "12" | "all") => void;
};

const zoneLabel = (text: string, show: boolean, color: string) => ({
  show,
  position: "insideTop" as const,
  color,
  fontSize: 11,
  fontWeight: 600 as const,
  formatter: text,
});

// Below this fraction of the chart's total width, a band's "Past"/"Present"/
// "Future" label collides with its neighbors rather than reading as a label —
// at 12mo the Present band can be ~90 days wide against ~450 total, which
// still renders legibly, but a custom range can squeeze it much narrower.
const MIN_ZONE_LABEL_FRACTION = 0.06;

// How far into the Future band to draw, matching the traffic chart's own
// Ahead control exactly (2wk/1mo/2mo/3mo) — `d` counts days from the first
// forecast row, and the control only ever trims what is already on the
// response — it cannot ask the API for a longer horizon, because the
// horizon is whatever the training run wrote into ml_predictive_incidents.
//
// train_incident_models.py now writes 90 forecast days (FUTURE_DAYS), the
// same depth traffic's own retrain_honest.py + extend_future_volume.py
// write to gold.ml_predictive_volume, so every preset below is backed by a
// real forecast the same way traffic's is. A preset wider than what's
// actually on the response still renders disabled rather than hidden,
// exactly as before — the ceiling is stated, not hidden, if a future
// retrain ever writes fewer days again.
const FUTURE_PRESETS = [
  { label: "2 wk", d: 14 },
  { label: "1 mo", d: 28 },
  { label: "2 mo", d: 60 },
  { label: "3 mo", d: 90 },
] as const;

// No defaults: with nothing passed the component sends no query params, so the
// API returns the same fixed-window payload it always did and the chart keeps
// its original shape.
export default function PredictiveIncidentChart({
  months,
  from,
  to,
  weather,
  onDataBoundsChange,
  onWeatherApplicableChange,
  onMonthsChange,
}: Props = {}) {
  const [data, setData] = useState<PredictiveData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Several models can be on screen at once; the list never empties so the
  // chart always has something to compare the ground truth against.
  const [selected, setSelected] = useState<ModelKey[]>([]);
  // null = "show the whole horizon the pipeline wrote", which is what the chart
  // did before this control existed. Kept as null rather than seeded to a
  // preset so a Range change never silently hides forecast days the previous
  // selection happened to be narrower than.
  // Opens on one month ahead, as Traffic's does (20 Nov 2026, user request); null would be the whole stored horizon.
  const [futureDays, setFutureDays] = useState<number | null>(28);
  // Exposure overlay, off by default: the chart's subject is the incident
  // forecast, and a second axis should be something the reader opts into rather
  // than something they have to clear away before they can read the lines.
  const [showVolume, setShowVolume] = useState(false);
  // Rainfall overlay, on by default: this is the chart's original behavior
  // (Rainfall always drawn), kept as the default so existing views don't
  // change until the user opts out — mirrors showVolume's off-by-default in
  // spirit, just with the opposite starting state since Rainfall used to be
  // unconditional.
  const [showWeather, setShowWeather] = useState(true);
  // Viewing aid only, same contract as PredictiveVolumeChart's granularity
  // control (see aggregateSeries.ts) — bucketed points are a MEAN of the days
  // inside them and never change what was scored or forecast. No Hourly here:
  // this chart's drill-down already opens the hourly breakdown from any Daily
  // point, so an Hourly granularity would offer nothing an Hourly button on
  // the traffic chart's own (decorative, always-disabled) control does either.
  // Weekly by default (19 Nov 2026, user request, as Traffic's Volume Forecast): a daily count swings too much to
  // read the trend from, and Daily is one click away.
  const [granularity, setGranularity] = useState<"Daily" | "Weekly" | "Monthly">("Weekly");
  // Accident/breakdown split view. Only offered when the dedicated accident
  // forecast exists (data.accidentSplit); off by default so the chart opens on
  // the same total-count view it always has.
  const [splitView, setSplitView] = useState(false);
  // The narrative report and the validation evidence both open from the card's
  // own controls (the foot's Generate Report button, the summary's evidence
  // button), the same way the Traffic Volume Forecast card does.
  const [reportOpen, setReportOpen] = useState(false);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  // The evidence table's secondary columns (Train R², Gap), behind a toggle as on Traffic's.
  const [showAllMetrics, setShowAllMetrics] = useState(false);
  // The chart fills the height the summary column gives the card, 450 px at least, as on Traffic (20 Nov 2026). The
  // split view lays its two panels out in pixels, so it reads the measured height.
  const [frameH, setFrameH] = useState(560);
  const frameObserver = useRef<ResizeObserver | null>(null);
  const frameRef = useCallback((el: HTMLDivElement | null) => {
    frameObserver.current?.disconnect();
    frameObserver.current = null;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => setFrameH(Math.max(300, Math.round(entry.contentRect.height))));
    ro.observe(el);
    frameObserver.current = ro;
  }, []);

  /* ECharts resolves no CSS, so every colour inside `option` below has to be a
     real string. The surrounding DOM uses var() directly. Both come from the
     same tokens, which is what keeps the chart and its card in step when the
     theme flips. */
  const T = useThemeTokens();
  const ZONE = zoneTints(T.isDark);
  // Guards the one-time "open on the champion" default against filter refetches.
  const seededRef = useRef(false);
  const router = useRouter();

  const toggleModel = useCallback((key: ModelKey) => {
    setSelected((prev) => {
      if (!prev.includes(key)) return MODELS.filter((m) => m.key === key || prev.includes(m.key)).map((m) => m.key);
      if (prev.length === 1) return prev; // keep at least one line on the chart
      return prev.filter((k) => k !== key);
    });
  }, []);

  useEffect(() => {
    // A half-filled custom range would query a nonsense window — wait until
    // both dates are picked. Mirrors the same gate on the traffic chart
    // (PredictiveVolumeChart): `from` only ever arrives set once Custom is
    // active, so its presence is what signals "a custom range is in play".
    if (from !== undefined && (!from || !to)) return;

    let cancelled = false;
    setLoading(true);
    setError(null);

    const qs = new URLSearchParams();
    if (months) qs.set("months", months);
    if (weather) qs.set("weather", weather);
    if (from) qs.set("from", from);
    if (to) qs.set("to", to);
    // Which trained variant (primary / volume-free / weather-free) the
    // accuracy metrics table is scored against — must travel with the request
    // so the table the API returns matches the lines this render is about to
    // plot from d.models/modelsNoVolume/modelsNoWeather below. Omitted at the
    // default ("on") so an unrelated caller's URL doesn't grow for no reason.
    if (!showVolume) qs.set("volumeToggle", "off");
    if (!showWeather) qs.set("weatherToggle", "off");
    const url = qs.size > 0
      ? `${BACKEND}/api/incident/predictive?${qs}`
      : `${BACKEND}/api/incident/predictive`;

    fetch(url, { cache: "no-store" })
      .then(async (res) => {
        const json = await res.json();
        if (cancelled) return;
        // A non-2xx (e.g. 503 when the DB is unreachable or the pipeline
        // hasn't run yet) still has a parseable body — check success, not
        // just res.ok, so the message from the API reaches the UI.
        if (!json.success) throw new Error(json.message ?? "Request failed");
        const payload = json.data as PredictiveData;
        setData(payload);
        onDataBoundsChange?.(payload.dataBounds);
        onWeatherApplicableChange?.(payload.weatherApplicable);

        // Open on the champion so the default view matches the headline metrics,
        // but only on first load — re-seeding on every filter change would throw
        // away a model comparison the user had set up. `selected` isn't a fetch
        // dependency (below), so this can't trigger a redundant refetch.
        if (!seededRef.current) {
          const champ = MODELS.find((m) => m.key === payload.summary.championModel)?.key;
          setSelected([champ ?? MODELS[0].key]);
          seededRef.current = true;
        }
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Failed to load predictive forecast");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [months, from, to, weather, showVolume, showWeather, onDataBoundsChange, onWeatherApplicableChange]);

  // Only blank the card on the very first load. Changing Range or Weather
  // refetches, and swapping the whole chart out for a spinner each time made the
  // filter strip feel like it was resetting the page.
  if (loading && !data) {
    return (
      <article className="chart-card wide inc-card" style={{ height: "480px", justifyContent: "center" }}>
        <div className="inc-loading" role="status">Loading ML forecast from AWS…</div>
      </article>
    );
  }

  if (error || !data) {
    return (
      <article className="chart-card wide inc-card" style={{ minHeight: "300px", justifyContent: "center" }}>
        <StateNote kind="error" role="alert" title="Predictive analytics unavailable">
          {error ?? "Database not reachable"}
        </StateNote>
      </article>
    );
  }

  const { daily: fullDaily, modelMetrics, modelInfo } = data;

  // Trim the tail of the forecast horizon to the selected width. Past and
  // Present sit entirely before the first future row, so cutting rows off the
  // end leaves every earlier index untouched — which is why the zone
  // boundaries below need none of the index rebasing PredictiveVolumeChart
  // does, since that chart trims its head as well.
  const rawFullFutureStart = fullDaily.findIndex((d) => d.predictionType === "future");
  const fullFutureStart = rawFullFutureStart === -1 ? fullDaily.length : rawFullFutureStart;
  const futureAvailable = fullDaily.length - fullFutureStart;
  // Clamped, so a selection made while a wide Range was loaded cannot outrun a
  // narrower window's shorter horizon and slice past the end of the array.
  const effectiveFutureDays = Math.min(futureDays ?? futureAvailable, futureAvailable);
  const daily = fullDaily.slice(0, fullFutureStart + effectiveFutureDays);
  const dates = daily.map((d) => fmtDateFull(d.date));

  // Drill-down: any point on any series maps back to its day by dataIndex, since
  // every series here is plotted against the same effective (possibly
  // aggregated) date array. Every day navigates regardless of which band it
  // falls in — the hourly view is driven by recorded weather, which exists
  // for the whole window including the forecast horizon, and that page states
  // when a day's incident log hasn't caught up rather than drawing zeros for
  // it. Disabled once bucketed (below): a point is a period there, not a
  // single day, mirroring PredictiveVolumeChart's openDay.
  const openDay = (i: number) => {
    if (isAggregated) return;
    if (i < 0 || i >= effIso.length) return;
    // Carry the current Range/Weather along so the drill-down's "Back to daily"
    // can restore the exact view it was opened from, rather than dropping the
    // user back on the default 12-month window.
    const qs = new URLSearchParams({ date: effIso[i] });
    if (months) qs.set("months", months);
    if (from) qs.set("from", from);
    if (to) qs.set("to", to);
    if (weather) qs.set("weather", weather);
    router.push(`/dashboard/incident/hourly?${qs}`);
  };
  // x-axis labels are click targets too (xAxis.triggerEvent below) — a wider
  // hit area than the line symbols, mirroring PredictiveVolumeChart's onChartClick.
  const onChartClick = (p: { componentType?: string; dataIndex?: number; value?: string }) => {
    if (p.componentType === "xAxis") return openDay(effDates.indexOf(String(p.value)));
    if (typeof p.dataIndex === "number") openDay(p.dataIndex);
  };
  const actualData = daily.map((d) => d.actual);

  // Only offer toggles for models the pipeline actually stored a series for.
  const availableModels = MODELS.filter((m) => daily.some((d) => d.models?.[m.key] != null));

  // Whether this table carries a volume-free twin. When it does, the Volume
  // toggle switches the forecast itself — volume ON shows the volume-aware fit,
  // OFF shows what the same models predict having never seen volume. When it
  // does not (a table written before the twins existed), the toggle governs the
  // overlay alone and the caption below says so, rather than implying a change
  // to the lines that isn't happening.
  const hasVolumeFreeTwin = daily.some((d) => d.modelsNoVolume != null);
  // Same idea for rain_mm: when the pipeline stored a weather-free twin, the
  // Weather toggle can switch the forecast itself the same way Volume's does.
  const hasWeatherFreeTwin = daily.some((d) => d.modelsNoWeather != null);
  /* Whether a Future day's forecast read any weather (17 Nov 2026): it did where the weather-aware line differs
     from its weather-free twin. A day with no real weather forecast at training time is forecast weather-free
     (train_incident_models.py), and in the 15 Nov run that was all 90. Recorded rain on those days is something
     the forecast never saw, so it is not drawn over the Future band. With no twin stored there is no telling,
     so the bars stay. */
  const readsWeather = (d: (typeof fullDaily)[number]) =>
    d.predictionType !== "future" ||
    !d.modelsNoWeather ||
    Object.entries(d.modelsNoWeather).some(([k, v]) => {
      const withWx = d.models?.[k as ModelKey];
      return v != null && withWx != null && Math.abs(withWx - v) > 1e-6;
    });
  const futureDayCount = fullDaily.length - fullFutureStart;
  const futureWeatherDays = fullDaily.filter((d) => d.predictionType === "future" && d.modelsNoWeather && readsWeather(d)).length;
  // Recorded rain on every day, the Future band included, as Traffic's Volume Forecast draws it (19 Nov 2026, user
  // request): it is context, what fell. Whether the forecast read any weather is the Weather switch's to say.
  const rainShown = (d: (typeof daily)[number]) => d.rainfallMm;
  const shown = selected.filter((k) => availableModels.some((m) => m.key === k));
  const activeModels = shown.length > 0 ? shown : availableModels.slice(0, 1).map((m) => m.key);

  // Zone boundaries: found by scanning `daily` for its own predictionType,
  // the same way PredictiveVolumeChart finds holdoutStart/futureStart via
  // rows.findIndex(v => v.is_holdout) / (v => v.is_future) — a per-row flag
  // on the query's own (already Range-bounded) result set, not a lookup for a
  // specific boundary *date*. That self-clamps for free: if the resolved
  // window starts after validationStart (true for "3 mo" whenever the window
  // is narrower than the ~90-day holdout — windowStart=2026-05-01 vs
  // validationStart=2026-04-27 today), the excluded early validation rows
  // just aren't in `daily`, and this finds whatever the first *included*
  // validation row is — index 0 if the whole visible window is inside the
  // holdout, exactly matching pastStart=max(windowStart,validationStart).
  // An earlier version of this looked up windowBounds.validationStart as a
  // literal date via indexOf; that date can be absent from a narrow window's
  // result entirely, which made hasZones false and hid Present/Future along
  // with Past — the bug this replaces. windowBounds stays on the response as
  // documented, request-scoped metadata (still useful for a caption etc.);
  // it just isn't what positions these bands any more.
  const rawFutureStart = daily.findIndex((d) => d.predictionType === "future");
  const futureStart = rawFutureStart === -1 ? daily.length : rawFutureStart;

  const rawValidationStart = daily.findIndex((d) => d.predictionType === "validation");
  // Explicit Math.min against futureStart, not a sequential "fall back to
  // futureStart, else daily.length" chain — a fallback chain still has a path
  // where a later value ends up past futureStart if a third case is ever
  // added, which would let Past invert into Future again the way it did
  // before. Math.min makes "Past can never end past Future" true by
  // construction regardless of how validationStart was derived.
  const validationStart = Math.min(rawValidationStart === -1 ? futureStart : rawValidationStart, futureStart);

  // The scored window itself never moves — only how much of it is drawn — so
  // this is computed off the raw daily boundaries, before any Future trim or
  // aggregation below, the same way PredictiveVolumeChart's toolbar caption
  // reads its untrimmed chartData.holdoutStart/futureStart rather than the
  // (possibly cut/bucketed) render-local ones.
  const presentScoredDays = futureStart - validationStart;

  // Aggregation: a viewing aid only, same contract as PredictiveVolumeChart
  // (see aggregateSeries.ts) — a bucket carries the MEAN of the days inside
  // it and cannot change what was scored or forecast. Volume rides along as
  // an extra "model" column so it gets the same mean-and-majority-zone
  // treatment as everything else without a second aggregation pass.
  type AggKey = ModelKey | "__volume" | "__volumeF" | "__accA" | "__accP" | "__bdA" | "__bdP";
  const modelsFlat = Object.fromEntries(
    availableModels.map((m) => [
      m.key,
      daily.map((d) => {
        if (d.predictionType !== "validation" && d.predictionType !== "future") return null;
        // Same twin-selection rule the model-line series below applies — kept
        // in sync by hand since both need to answer the current toggle state
        // identically before either one aggregates or draws anything.
        const source =
          showVolume && showWeather ? d.models
          : !showVolume && showWeather ? (d.modelsNoVolume ?? d.models)
          : showVolume && !showWeather ? (d.modelsNoWeather ?? d.models)
          : (d.modelsNoVolume ?? d.modelsNoWeather ?? d.models);
        return source?.[m.key] ?? null;
      }),
    ])
  ) as Record<ModelKey, (number | null)[]>;

  // Accident/breakdown split. Accidents come from their own trained model.
  // Breakdowns are NOT a second model: a dedicated breakdown model measured no
  // better than the blended fit, so they are derived as (blended champion
  // forecast - accident forecast) and (actual total - actual accidents), which
  // reconstructs the total exactly. Forecasts use the champion's PRIMARY
  // series; the Volume/Weather twins only switch the overlay in this view.
  const split = data.accidentSplit;
  const splitOn = splitView && split != null;
  const accByDate = new Map((split?.daily ?? []).map((r) => [r.date, r]));
  const isForecastRow = (d: (typeof daily)[number]) => d.predictionType === "validation" || d.predictionType === "future";
  const accA = daily.map((d) => accByDate.get(d.date)?.actual ?? null);
  const accP = daily.map((d) => (isForecastRow(d) ? accByDate.get(d.date)?.predicted ?? null : null));
  const bdA = daily.map((d, i) => (d.actual != null && accA[i] != null ? d.actual - (accA[i] as number) : null));
  const bdP = daily.map((d, i) =>
    isForecastRow(d) && d.predicted != null && accP[i] != null ? Math.max(d.predicted - (accP[i] as number), 0) : null
  );

  const agg =
    granularity === "Daily"
      ? null
      : aggregateSeries<AggKey>({
          granularity,
          isoDates: daily.map((d) => d.date),
          baseActual: actualData,
          models: {
            ...modelsFlat,
            __volume: daily.map((d) => d.volume ?? null),
            __volumeF: daily.map((d) => (d.predictionType === "future" ? d.volumeForecast ?? null : null)),
            __accA: accA, __accP: accP, __bdA: bdA, __bdP: bdP,
          },
          rainfall: daily.map(rainShown),
          holdoutStart: validationStart,
          futureStart,
        });

  const isAggregated = agg != null;
  const effDates = agg ? agg.dates : dates;
  const effIso = agg ? agg.isoDates : daily.map((d) => d.date);
  const effActual = agg ? agg.baseActual : actualData;
  const effRainfall = agg ? agg.rainfall : daily.map(rainShown);
  const effModels: Record<AggKey, (number | null)[]> = agg ? agg.models : (modelsFlat as Record<AggKey, (number | null)[]>);
  const effAccA = agg ? agg.models.__accA : accA;
  const effAccP = agg ? agg.models.__accP : accP;
  const effBdA = agg ? agg.models.__bdA : bdA;
  const effBdP = agg ? agg.models.__bdP : bdP;
  const effHoldoutStart = agg ? agg.holdoutStart : validationStart;
  const effFutureStart = agg ? agg.futureStart : futureStart;
  const effLastIndex = effDates.length - 1;
  /* Volume is drawn wherever the volume-aware models read it (19 Oct 2026, testers IN-10). It used to stop at
     the end of Past, which left the Present predictions depending on an input the chart did not show and read
     as a modelling inconsistency. What the models actually take (train_incident_models.py): the recorded day's
     volume through Past and Present, since Present is held-out history; the traffic module's volume forecast
     across Future (FUTURE_VOLUME_SQL, sent as volumeForecast). So recorded volume runs solid to the forecast
     origin and the forecast input runs dashed after it, the same solid/dashed rule the incident lines follow. */
  const rawEffVolume = effModels.__volume ?? daily.map((d) => d.volume ?? null);
  const effVolume = rawEffVolume.map((v, i) => (i < effFutureStart ? v : null));
  const rawEffVolumeF = effModels.__volumeF ?? daily.map((d) => (d.predictionType === "future" ? d.volumeForecast ?? null : null));
  // Starts on the last recorded point so the dashed line continues the solid one instead of floating free.
  const effVolumeF = rawEffVolumeF.map((v, i) =>
    i >= effFutureStart ? v : i === effFutureStart - 1 && rawEffVolumeF[effFutureStart] != null ? effVolume[i] : null
  );
  const hasVolumeForecast = effVolumeF.some((v, i) => v != null && i >= effFutureStart);

  const showPast = effHoldoutStart > 0;
  const showPresent = effFutureStart > effHoldoutStart;
  const showFuture = effFutureStart < effDates.length;

  // A band's label is suppressed once it's too narrow to read on its own —
  // "Present" and "Future" are the ones that collide in practice, since the
  // forecast horizon here is short (~a week) against a Range that can be a
  // year wide. If every rendered band is that narrow, the widest of them
  // still gets a label rather than leaving the chart with none.
  const totalPoints = Math.max(effDates.length, 1);
  const zoneFraction: Record<"Past" | "Present" | "Future", number> = {
    Past: showPast ? effHoldoutStart / totalPoints : 0,
    Present: showPresent ? (effFutureStart - effHoldoutStart) / totalPoints : 0,
    Future: showFuture ? (effDates.length - effFutureStart) / totalPoints : 0,
  };

  // Dev-only invariant: the three bands must partition the axis without
  // overlapping, so their fractions can never sum past 100% (a float epsilon
  // guards against rounding noise, not a real violation). This exact check
  // would have caught both the "windowStart > validationStart" bug and the
  // "no validation row in view at all" bug that followed it — cheaper to
  // assert it here than to rediscover it by eyeballing a rendered chart again.
  if (process.env.NODE_ENV !== "production") {
    const total = zoneFraction.Past + zoneFraction.Present + zoneFraction.Future;
    if (total > 1 + 1e-6) {
      console.warn(
        "[PredictiveIncidentChart] Past/Present/Future band fractions sum to " +
          `${(total * 100).toFixed(2)}% (> 100%) — bands overlap. ` +
          `holdoutStart=${effHoldoutStart} futureStart=${effFutureStart} dates.length=${effDates.length}`
      );
    }
  }

  const shownZones = (["Past", "Present", "Future"] as const).filter(
    (z) => (z === "Past" && showPast) || (z === "Present" && showPresent) || (z === "Future" && showFuture)
  );
  const widestZone = shownZones.reduce<(typeof shownZones)[number] | null>(
    (a, b) => (a === null || zoneFraction[b] > zoneFraction[a] ? b : a),
    null
  );
  /* A narrow band keeps its label unless a neighbouring band is narrow too (20 Nov 2026, user report). Two weekly
     points of Future beside a wide Present lost "Future" to the width rule, though nothing was near it to collide
     with; Traffic labels every band. Labels sit centred on their band, so only two narrow neighbours can collide. */
  const ZONE_NEIGHBOURS: Record<keyof typeof zoneFraction, (keyof typeof zoneFraction)[]> = {
    Past: ["Present"],
    Present: ["Past", "Future"],
    Future: ["Present"],
  };
  const showZoneLabel = (zone: keyof typeof zoneFraction) =>
    zoneFraction[zone] >= MIN_ZONE_LABEL_FRACTION ||
    zone === widestZone ||
    ZONE_NEIGHBOURS[zone].every((n) => !shownZones.includes(n) || zoneFraction[n] >= MIN_ZONE_LABEL_FRACTION);

  // Built as an explicitly-typed tuple array (rather than conditional array
  // literals inline in `option`) because TS infers markArea.data as pairs of
  // exactly two points — spreading `showX ? [[a, b]] : []` per band inline
  // loses that tuple shape and widens each pair to a plain array, which
  // ECharts' MarkArea2DDataItemOption type then rejects.
  type ZoneMarkAreaPoint = { xAxis: number; itemStyle?: { color: string }; label?: ReturnType<typeof zoneLabel> };
  const markAreaData: [ZoneMarkAreaPoint, ZoneMarkAreaPoint][] = [];
  if (showPast) {
    markAreaData.push([
      { xAxis: 0, itemStyle: { color: ZONE.past }, label: zoneLabel("Past", showZoneLabel("Past"), T.textMuted) },
      { xAxis: Math.max(effHoldoutStart - 1, 0) },
    ]);
  }
  if (showPresent) {
    markAreaData.push([
      { xAxis: effHoldoutStart, itemStyle: { color: ZONE.present }, label: zoneLabel("Present", showZoneLabel("Present"), T.textMuted) },
      { xAxis: Math.max(effFutureStart - 1, 0) },
    ]);
  }
  if (showFuture) {
    markAreaData.push([
      { xAxis: effFutureStart, itemStyle: { color: ZONE.future }, label: zoneLabel("Future", showZoneLabel("Future"), T.textMuted) },
      { xAxis: effLastIndex },
    ]);
  }
  // A divider only at a boundary where both neighboring bands are actually
  // drawn — a line at validationStart with no Past band to its left (or at
  // futureStart with nothing to its left) would be a stray mark, not a divider.
  type MarkLineItem = {
    xAxis: number;
    lineStyle?: { type?: "dashed" | "solid"; color?: string; width?: number; opacity?: number };
    label?: { show: boolean; position?: "insideEndTop" | "end"; formatter?: string; color?: string; fontSize?: number; fontWeight?: 600 | 700; backgroundColor?: string; padding?: [number, number]; borderRadius?: number };
  };
  const markLineData: MarkLineItem[] = [];
  if (showPast && showPresent) markLineData.push({ xAxis: effHoldoutStart });
  // The Present/Future boundary is where the published forecast begins: the
  // chart kit's "now" marker (a thin solid ink line), labelled FORECAST rather
  // than NOW because the forecast origin is the pipeline's last scored day,
  // not today's date.
  if (showFuture && (showPast || showPresent))
    markLineData.push({
      xAxis: effFutureStart,
      lineStyle: { type: "solid", color: T.textPrimary, width: 1, opacity: 0.85 },
      label: { show: false },
    });

  // Period dividers (W1/W3/… or M1/M3/…) at Weekly/Monthly granularity --
  // same feature and the same thinning/tagging rules as
  // PredictiveVolumeChart's own markLine (see its doc comment: unthinned,
  // a long Monthly range drew two dozen unlabelled lines that read as noise
  // rather than as boundaries). Indexed into effDates rather than matched by
  // date-label string, consistent with how this file's own zone dividers
  // above already address positions by index, not by label text.
  const weeklyPeriods: { weekNum: number; startIdx: number }[] = [];
  for (let i = 0, weekNum = 1; i < effDates.length; i += granularity === "Weekly" ? 1 : 7, weekNum++) {
    weeklyPeriods.push({ weekNum, startIdx: i });
  }
  const monthlyPeriods: { monthNum: number; startIdx: number }[] = [];
  {
    let currentMonth = "";
    let monthNum = 0;
    for (let i = 0; i < effDates.length; i++) {
      const monthName = (effDates[i] || "").split(" ")[0];
      if (monthName !== currentMonth) {
        monthNum++;
        monthlyPeriods.push({ monthNum, startIdx: i });
        currentMonth = monthName;
      }
    }
  }
  const periodDividers: MarkLineItem[] = (() => {
    const periods =
      granularity === "Weekly" ? weeklyPeriods.map((w) => ({ idx: w.startIdx, tag: `W${w.weekNum}` }))
      : granularity === "Monthly" ? monthlyPeriods.map((m) => ({ idx: m.startIdx, tag: `M${m.monthNum}` }))
      : [];
    if (periods.length === 0) return [];
    const stride = Math.max(1, Math.ceil(periods.length / 12));
    const tint = T.textMuted;
    const ink = T.textSecondary;
    const wash = T.tooltipBg;
    return periods
      .filter((_, i) => i % stride === 0)
      .map((p) => ({
        xAxis: p.idx,
        lineStyle: { type: "dashed" as const, color: tint, width: 1, opacity: 0.45 },
        label: {
          show: true,
          position: "insideEndTop" as const,
          formatter: p.tag,
          color: ink,
          fontSize: 11,
          fontWeight: 600 as const,
          backgroundColor: wash,
          padding: [1, 3] as [number, number],
          borderRadius: 2,
        },
      }));
  })();
  markLineData.push(...periodDividers);

  /* Rainfall shaded by intensity, on the same scale and colours as Traffic's Volume Forecast (19 Nov 2026, user
     request): the day's rainfall in four bands, Light under 7.5 mm, Moderate 7.5-15, Heavy 15-30, Intense 30 and
     over; in Weekly and Monthly the bar takes its wettest day's band. It was shaded by the wettest HOUR on PAGASA's
     hourly classes (fix list A8), which left nearly every bar the same light blue and did not match Traffic. The
     bar's height is unchanged: the day's (or period's average daily) rainfall. */
  const RAIN_BANDS = [
    { max: 7.5, label: "Light", color: "rgba(56, 189, 248, 0.45)" },
    { max: 15, label: "Moderate", color: "rgba(14, 165, 233, 0.65)" },
    { max: 30, label: "Heavy", color: "rgba(2, 132, 199, 0.8)" },
    { max: Infinity, label: "Intense", color: "rgba(30, 64, 175, 0.9)" },
  ];
  const rainBand = (mm: number) => RAIN_BANDS.find((b) => mm < b.max) ?? RAIN_BANDS[RAIN_BANDS.length - 1];
  // Each bar's wettest day: the day itself, or the wettest of the days in a week or month (only days whose rain is drawn).
  const dayRainByDate = new Map(daily.map((d) => [d.date, rainShown(d)]));
  const effPeak: (number | null)[] = effIso.map((start, i) => {
    if (!isAggregated) return dayRainByDate.get(start) ?? null;
    const next = effIso[i + 1];
    let peak: number | null = null;
    for (const d of daily) {
      if (d.date < start || (next != null && d.date >= next)) continue;
      const mm = rainShown(d);
      if (mm != null && (peak == null || mm > peak)) peak = mm;
    }
    return peak;
  });

  // Zone bands + dividers, attached to whichever series is the ground truth.
  const bandProps =
    markAreaData.length > 0
      ? {
          markArea: { silent: true, data: markAreaData },
          markLine: {
            silent: true,
            symbol: "none" as const,
            label: { show: false },
            lineStyle: { type: "dashed" as const, color: ZONE.divider },
            data: markLineData,
          },
        }
      : {};

  // Accidents run roughly an order of magnitude below Breakdowns (see
  // split.daily above), so overlaying both on one shared axis used to
  // compress Accidents into a flat line near zero. Drawn as two stacked
  // panels instead, each on its own scale -- the same small-multiples fix
  // the Descriptive tab's Incident Trend chart uses (app/dashboard/incident/
  // page.tsx) -- and the same two series colours, so amber=Accidents /
  // magenta=Breakdowns carries between tabs.
  // Lane Signal (3 Oct 2026): amber and green now mean road state, so the
  // three series take the validated incident triple, violet / magenta / teal
  // (dataviz validator, all pairs, light and navy-dark surfaces).
  const ACCIDENT_COLOR = T.isDark ? "#8c7ff0" : "#4a3aa7";
  const BREAKDOWN_COLOR = T.isDark ? "#d55181" : "#c2185b";
  // Forecast reused the actual line's own colour before (a lightened tint of
  // it, before that reused it outright), distinguished only by the dashed
  // stroke -- a muted, de-emphasized line for the one thing this whole chart
  // ("Incident Walk-Forward Forecast") exists to show. One consistent green
  // across both panels instead, reusing the exact "this is the forward-
  // looking one" green this file already spends elsewhere -- the Future
  // zone/preset buttons and the "Champion" model badge below (T.isDark ?
  // "#4ade80" : "var(--color-success)") -- so Forecast reads as its own headline category
  // rather than a paler shade of whichever panel it's in.
  const FORECAST_COLOR = T.isDark ? "#169bb8" : "#0b8db0";
  const SPLIT_PANELS = [
    { name: "Accidents", actual: effAccA, forecast: effAccP, color: ACCIDENT_COLOR, forecastColor: FORECAST_COLOR },
    { name: "Breakdowns", actual: effBdA, forecast: effBdP, color: BREAKDOWN_COLOR, forecastColor: FORECAST_COLOR },
  ];
  const splitPanelLine = (name: string, data: (number | null)[], color: string, gridIdx: number, forecast: boolean) => ({
    name,
    type: "line" as const,
    xAxisIndex: gridIdx,
    yAxisIndex: gridIdx,
    data,
    smooth: true,
    connectNulls: false,
    symbol: "circle" as const,
    symbolSize: 4,
    z: forecast ? 3 : 4,
    lineStyle: { width: 2, color, type: forecast ? ("dashed" as const) : ("solid" as const) },
    itemStyle: { color },
    emphasis: { scale: 2 },
  });
  // Named "Actual"/"Forecast" (not "Actual Accidents" etc.) across both
  // panels on purpose: the panel title already says which series is which,
  // so one legend toggle hides/shows the actual (or forecast) line in both
  // panels together instead of four entries repeating that split.
  const SPLIT_PANEL_SERIES = SPLIT_PANELS.flatMap((p, i) => [
    { ...splitPanelLine("Actual", p.actual, p.color, i, false), ...bandProps },
    splitPanelLine("Forecast", p.forecast, p.forecastColor, i, true),
  ]);

  // Legend swatches for the split view: three short bars read as a dashed line, one long
  // bar as a solid one. The path's own bounding box is scaled to itemWidth x itemHeight
  // (28 x 3), so these stay thin lines rather than blocks.
  const SOLID_SWATCH = "path://M0,0h28v3h-28z";
  // Traffic's actual-line ink (19 Nov 2026): blue read as part of the sky-blue rain bars.
  const actualInk = T.isDark ? "#e8eefb" : "#0a1630";
  const VOLUME_FORECAST_NAME = "Volume forecast (model input)";
  const DASHED_SWATCH = "path://M0,0h8v3h-8zM10,0h8v3h-8zM20,0h8v3h-8z";
  const legendData: (string | { name: string; icon: string })[] = [
    ...(splitOn
      ? [
          { name: "Actual", icon: SOLID_SWATCH },
          { name: "Forecast", icon: DASHED_SWATCH },
        ]
      : [
          { name: "Actual Count", icon: SOLID_SWATCH },
          ...activeModels.map((k) => ({ name: `${META[k].label} Prediction`, icon: SOLID_SWATCH })),
        ]),
    // The bar/overlay entries keep a block-like icon (a 3px line would vanish).
    ...(showWeather ? [{ name: "Rainfall (mm)", icon: "roundRect" }] : []),
    ...(showVolume ? [{ name: "Vehicle Volume", icon: SOLID_SWATCH }] : []),
    ...(showVolume && hasVolumeForecast ? [{ name: VOLUME_FORECAST_NAME, icon: DASHED_SWATCH }] : []),
  ];

  // Shared by both layouts below and kept as one function so their tooltips
  // can't drift apart on formatting.
  const tooltipFormatter = (params: unknown) => {
    const items = params as { name: string; marker: string; seriesName: string; value: number | null }[];
    let tip = `<b>${items[0].name}</b><br/>`;
    // The dashed volume line starts on the last recorded day; that day reads once, as recorded.
    const hasRecordedVolume = items.some((p) => p.seriesName === "Vehicle Volume" && p.value != null);
    items.forEach((p) => {
      if (p.value == null) return;
      if (p.seriesName === VOLUME_FORECAST_NAME && hasRecordedVolume) return;
      const val =
        p.seriesName === "Rainfall (mm)"
          ? (() => {
              const pk = effPeak[(p as { dataIndex?: number }).dataIndex ?? -1];
              return isAggregated && pk != null
                ? `${fmtNum(Number(p.value), 1)} mm/day mean, wettest day ${fmtNum(pk, 1)} mm · ${rainBand(pk).label}`
                : `${fmtNum(Number(p.value), 1)} mm recorded · ${rainBand(Number(p.value)).label}`;
            })()
          : p.seriesName === "Vehicle Volume" || p.seriesName === VOLUME_FORECAST_NAME
            ? `${fmtInt(Number(p.value))} vehicles`
            : fmtInt(Number(p.value));
      tip += `${p.marker} ${p.seriesName}: <b>${val}</b><br/>`;
    });
    tip += `<span style="color:${T.textMuted};font-size:11px">${
      isAggregated ? "Switch to Daily to open a day" : "Click to view hourly breakdown"
    }</span>`;
    return tip;
  };

  // Rainfall/Volume overlays, parameterized on which grid+axis pair they
  // land on: the Total layout has one grid; the split layout has two, and
  // draws Volume on both panels but Rainfall on Accidents only (see the
  // comment on splitOption's yAxis below for why they're treated
  // differently rather than both simply following showWeather/showVolume).
  const rainfallSeries = (xAxisIndex: number, yAxisIndex: number) => ({
    name: "Rainfall (mm)",
    type: "bar" as const,
    xAxisIndex,
    yAxisIndex,
    data: effRainfall.map((mm, i) => (mm == null ? null : { value: mm, itemStyle: { color: rainBand(effPeak[i] ?? 0).color } })),
    barMaxWidth: 14,
    itemStyle: { borderRadius: [2, 2, 0, 0] },
    z: 1,
  });
  // Exposure overlay ink: a neutral from the theme, not amber, so the volume
  // line can never read as the "slow" road state. Legend and tooltip wording
  // ("Vehicle Volume", "{n} vehicles") are unchanged.
  const VOLUME_INK = T.textMuted;
  const volumeSeries = (xAxisIndex: number, yAxisIndex: number) => ({
    name: "Vehicle Volume",
    type: "line" as const,
    xAxisIndex,
    yAxisIndex,
    data: effVolume,
    smooth: true,
    symbol: "none" as const,
    connectNulls: false,
    z: 2,
    lineStyle: { width: 2, color: VOLUME_INK, type: "solid" as const },
    itemStyle: { color: VOLUME_INK },
    areaStyle: { color: VOLUME_INK, opacity: 0.08 },
  });
  // The Future days' volume input: dashed and unfilled, so a forecast input never passes for a count.
  const volumeForecastSeries = (xAxisIndex: number, yAxisIndex: number) => ({
    name: VOLUME_FORECAST_NAME,
    type: "line" as const,
    xAxisIndex,
    yAxisIndex,
    data: effVolumeF,
    smooth: true,
    symbol: "none" as const,
    connectNulls: false,
    z: 2,
    lineStyle: { width: 2, color: VOLUME_INK, type: "dashed" as const },
    itemStyle: { color: VOLUME_INK },
  });
  const volumeLayers = (xAxisIndex: number, yAxisIndex: number) =>
    hasVolumeForecast
      ? [volumeSeries(xAxisIndex, yAxisIndex), volumeForecastSeries(xAxisIndex, yAxisIndex)]
      : [volumeSeries(xAxisIndex, yAxisIndex)];

  // start/end pinned to 0/100 explicitly (not just omitted) on every build --
  // ECharts treats a dataZoom component's zoomed window as runtime state that
  // survives a setOption call even with notMerge:true, the same way legend
  // "selected" state does. Without an explicit value here, switching Range
  // from a wide window to a narrow one (or back) can leave the slider parked
  // on whatever fraction it last computed, silently showing a stale slice of
  // the new data instead of the full window the Range control just asked for.
  const dataZoomOf = (xAxisIndex: number | number[]) => [
    {
      type: "slider" as const,
      xAxisIndex,
      start: 0,
      end: 100,
      bottom: 30,
      height: 16,
      borderColor: "transparent",
      backgroundColor: withAlpha(T.textPrimary, 0.03),
      fillerColor: withAlpha(T.textPrimary, 0.1),
      dataBackground: { lineStyle: { color: withAlpha(T.textPrimary, 0.3) }, areaStyle: { color: withAlpha(T.textPrimary, 0.08) } },
      selectedDataBackground: { lineStyle: { color: withAlpha(T.textPrimary, 0.55) }, areaStyle: { color: withAlpha(T.textPrimary, 0.14) } },
      handleStyle: { color: T.textSecondary, borderColor: T.textSecondary },
      moveHandleStyle: { color: T.textSecondary },
      textStyle: { color: T.textMuted, fontSize: 11 },
      showDetail: false,
    },
    /* Wheel zoom only with Ctrl held (19 Oct 2026, testers IN-10). A plain wheel over the chart zoomed the axis
       instead of scrolling the page, so reading on past the card quietly narrowed the 3-month forecast to a
       couple of weeks. The slider above, drag-to-pan and Ctrl+wheel still zoom. */
    { type: "inside" as const, xAxisIndex, start: 0, end: 100, zoomOnMouseWheel: "ctrl" as const, moveOnMouseWheel: false },
  ];

  // Split layout: two stacked panels (Accidents on top, Breakdowns below),
  // each with its own y-axis -- see SPLIT_PANELS/SPLIT_PANEL_SERIES above.
  // Rainfall and Volume overlay each panel the same way they overlay the
  // Total view's single chart (own axis, same plot area) rather than getting
  // a separate panel of their own, so the split view reads as the Total
  // view's look applied twice.
  const SPLIT_CHART_HEIGHT = frameH;
  const SPLIT_TOP = 30;
  const SPLIT_BOTTOM = 96;
  const SPLIT_GAP = 34;
  const splitPanelH = Math.max(70, (SPLIT_CHART_HEIGHT - SPLIT_TOP - SPLIT_BOTTOM - SPLIT_GAP) / SPLIT_PANELS.length);
  const splitTopOf = (i: number) => SPLIT_TOP + i * (splitPanelH + SPLIT_GAP);
  const splitLastPanel = SPLIT_PANELS.length - 1;

  const splitOption: EChartsOption = {
    // One title per panel, in the series' own colour, same pattern as the
    // Descriptive tab's Incident Trend chart.
    title: SPLIT_PANELS.map((p, i) => ({
      text: p.name,
      left: 60,
      top: splitTopOf(i) - 19,
      textStyle: { fontSize: 11, fontWeight: 600 as const, color: p.color },
    })),
    // Both panels now carry the same possible right-side axes (Rainfall,
    // Volume), so both reserve the same margin for them.
    grid: SPLIT_PANELS.map((_, i) => ({
      left: 60,
      right: showVolume ? 90 : showWeather ? 48 : 24,
      top: splitTopOf(i),
      height: splitPanelH,
    })),
    dataZoom: dataZoomOf([0, 1]),
    tooltip: {
      trigger: "axis",
      // Links the two panels' hover pointers so pointing at a month in
      // Accidents marks the same month in Breakdowns.
      axisPointer: { link: [{ xAxisIndex: "all" }] },
      backgroundColor: T.tooltipBg,
      borderColor: T.border,
      textStyle: { color: T.tooltipText },
      formatter: tooltipFormatter,
    },
    legend: {
      /* One row that scrolls (4 Dec 2026): with every model switched on the legend wrapped to a second row, which sat
         under the range slider 30 px above it. A scrolling legend keeps one row at any width. */
      type: "scroll" as const,
      pageIconColor: T.textSecondary,
      pageIconInactiveColor: withAlpha(T.textPrimary, 0.2),
      pageTextStyle: { color: T.textMuted },
      data: legendData,
      bottom: 0,
      itemWidth: 28,
      itemHeight: 3,
      itemGap: 16,
      textStyle: { color: T.chartText },
    },
    xAxis: SPLIT_PANELS.map((_, i) => ({
      gridIndex: i,
      type: "category" as const,
      data: effDates,
      triggerEvent: true,
      axisLabel: i === splitLastPanel ? { color: T.chartText } : { show: false },
      axisLine: { show: i === splitLastPanel, lineStyle: { color: T.chartAxis } },
      axisTick: { show: false },
    })),
    yAxis: [
      {
        gridIndex: 0,
        type: "value",
        // Fitted to each panel's own data, as the single view is (20 Nov 2026, user: Breakdowns sat pressed to the top).
        // Breakdowns run about 80 to 130 a day, so a zero-based axis left its line in the top third.
        scale: true,
        splitNumber: 3,
        axisLabel: { color: T.chartText },
        splitLine: { lineStyle: { color: T.chartSplit } },
      },
      {
        gridIndex: 1,
        type: "value",
        scale: true,
        splitNumber: 3,
        axisLabel: { color: T.chartText },
        splitLine: { lineStyle: { color: T.chartSplit } },
      },
      // Rainfall on both panels now -- it's a plausible factor for
      // breakdowns too (water intrusion into electrical components, wet-road
      // stress interacting with an existing mechanical fault), even though
      // the correlation is less clean than accidents' (one NSW vehicle-
      // breakdown study found MORE rain correlated with FEWER breakdowns,
      // likely via reduced trip-taking) -- worth showing alongside the
      // series it might affect rather than only the one it more clearly does.
      {
        gridIndex: 0,
        type: "value",
        name: "Rainfall (mm)",
        nameLocation: "middle",
        nameGap: 34,
        min: 0,
        max: (value: { max: number }) => Math.ceil(value.max * 4) || 10, // rain stays a strip at the bottom, as in the single view
        position: "right",
        show: showWeather,
        axisLabel: { color: RAIN_COLOR },
        splitLine: { show: false },
      },
      {
        gridIndex: 1,
        type: "value",
        name: "Rainfall (mm)",
        nameLocation: "middle",
        nameGap: 34,
        min: 0,
        max: (value: { max: number }) => Math.ceil(value.max * 4) || 10, // rain stays a strip at the bottom, as in the single view
        position: "right",
        show: showWeather,
        axisLabel: { color: RAIN_COLOR },
        splitLine: { show: false },
      },
      {
        gridIndex: 0,
        type: "value",
        name: "Volume",
        nameLocation: "middle",
        nameGap: 42,
        position: "right",
        offset: 54,
        show: showVolume,
        scale: true,
        axisLabel: { color: VOLUME_INK, formatter: (v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : `${v}`) },
        axisLine: { show: true, lineStyle: { color: VOLUME_INK } },
        splitLine: { show: false },
      },
      {
        gridIndex: 1,
        type: "value",
        name: "Volume",
        nameLocation: "middle",
        nameGap: 42,
        position: "right",
        offset: 54,
        show: showVolume,
        scale: true,
        axisLabel: { color: VOLUME_INK, formatter: (v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : `${v}`) },
        axisLine: { show: true, lineStyle: { color: VOLUME_INK } },
        splitLine: { show: false },
      },
    ],
    series: [
      ...(showWeather ? [rainfallSeries(0, 2), rainfallSeries(1, 3)] : []),
      ...(showVolume ? [...volumeLayers(0, 4), ...volumeLayers(1, 5)] : []),
      ...SPLIT_PANEL_SERIES,
    ],
  };

  const totalOption: EChartsOption = {
    grid: { left: 60, right: 24, top: 28, bottom: 96 },
    // A scrub/zoom bar under the chart, same as PredictiveVolumeChart's —
    // useful specifically because Range can put hundreds of daily points on
    // screen at once; the slider lets a reader narrow in without switching
    // Range or Granularity. "inside" mirrors the slider for scroll/pinch.
    dataZoom: dataZoomOf(0),
    tooltip: {
      trigger: "axis",
      backgroundColor: T.tooltipBg,
      borderColor: T.border,
      textStyle: { color: T.tooltipText },
      formatter: tooltipFormatter,
    },
    // Names the statistic in Weekly and Monthly, as Traffic's Volume Forecast does (19 Nov 2026).
    graphic: isAggregated
      ? [{
          type: "text", left: 62, top: 6, silent: true,
          style: { text: `every point = ${granularity === "Weekly" ? "7-day" : "monthly"} mean`, fontSize: 11, fontWeight: 600, fill: T.textMuted },
        }]
      : [],
    legend: {
      /* One row that scrolls (4 Dec 2026): with every model switched on the legend wrapped to a second row, which sat
         under the range slider 30 px above it. A scrolling legend keeps one row at any width. */
      type: "scroll" as const,
      pageIconColor: T.textSecondary,
      pageIconInactiveColor: withAlpha(T.textPrimary, 0.2),
      pageTextStyle: { color: T.textMuted },
      data: legendData,
      bottom: 0,
      itemWidth: 28,
      itemHeight: 3,
      itemGap: 16,
      textStyle: { color: T.chartText },
    },
    xAxis: {
      type: "category",
      data: effDates,
      // Labels are click targets too — a wider hit area than the line symbols
      // (matches PredictiveVolumeChart's xAxis).
      triggerEvent: true,
      // The year on a second line ("May 27" over "2024"), as on Traffic's chart, so the labels stay short.
      axisLabel: { color: T.chartText, lineHeight: 15, formatter: (v: string) => v.replace(", ", "\n") },
      axisLine: { lineStyle: { color: T.chartAxis } },
    },
    yAxis: [
      {
        type: "value",
        name: isAggregated ? "Avg daily incidents" : "Incident Count",
        nameLocation: "middle",
        nameGap: 40,
        // Fitted to the data, as Traffic's Volume Forecast is (19 Nov 2026, user: the line sat high over an empty
        // band). Counts here run about 90 to 150 a day, so a zero-based axis spent two thirds of the plot on nothing.
        // The axis labels still give the real values.
        scale: true,
        nameTextStyle: { color: T.chartText },
        axisLabel: { color: T.chartText },
        splitLine: { lineStyle: { color: T.chartSplit } },
      },
      {
        type: "value",
        name: isAggregated ? "Avg daily rainfall, mm" : "Rainfall (mm)",
        nameLocation: "middle",
        nameGap: 40,
        min: 0,
        // Headroom of 4x the wettest bar, as on Traffic's Volume Forecast (19 Nov 2026): the rain stays a strip in
        // the bottom quarter instead of running up through the incident line. Only the headroom changed.
        max: (value: { max: number }) => Math.ceil(value.max * 4) || 10,
        position: "right",
        show: showWeather,
        axisLabel: { color: RAIN_COLOR },
        splitLine: { show: false },
      },
      // Volume rides its own axis because it is ~4 orders of magnitude above an
      // incident count; sharing either existing axis would flatten one series
      // into a straight line. Offset clears the rainfall axis, and the whole
      // axis hides with the series so no orphaned scale is left behind when the
      // overlay is off.
      {
        type: "value",
        name: "Vehicle Volume",
        nameLocation: "middle",
        nameGap: 62,
        position: "right",
        offset: 58,
        show: showVolume,
        // scale:true, unlike the other two: volume never approaches zero, so a
        // zero-based axis would compress every day into one flat band near the
        // top and hide exactly the variation the overlay is there to show.
        scale: true,
        axisLabel: {
          color: VOLUME_INK,
          formatter: (v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : `${v}`),
        },
        axisLine: { show: true, lineStyle: { color: VOLUME_INK } },
        splitLine: { show: false },
      },
    ],
    series: [
      // Weather overlay, same pattern as Volume below: an empty array when
      // off rather than a hidden series, so ECharts drops the bars and their
      // axis space entirely instead of just visually hiding them.
      ...(showWeather ? [rainfallSeries(0, 1)] : []),
      // Exposure. A line rather than a second bar set: rainfall already holds
      // the bars, and two bar series on one chart compete for the same visual
      // slot. Drawn under the incident lines (z:2) so it reads as context.
      // connectNulls stays FALSE deliberately — a gap in the warehouse should
      // look like a gap, not like a straight line drawn through missing days.
      ...(showVolume ? volumeLayers(0, 2) : []),
      {
        name: "Actual Count",
        type: "line" as const,
        data: effActual,
        smooth: true,
        symbol: "circle",
        symbolSize: 5,
        // Never bridged: a day with no log is a gap, not a straight line.
        connectNulls: false,
        z: 3,
        lineStyle: { width: 2, color: actualInk },
        itemStyle: { color: actualInk },
        emphasis: { scale: 2.2 },
        // The bands ride on the ground-truth series so they stay anchored
        // regardless of which models are toggled on. Each band is included
        // independently (not one hasZones on/off for all three) — a window
        // narrower than the holdout should still show Present+Future even
        // though Past has nothing to show. Coordinates are plain indices, not
        // dates[i] label strings — see the comment above showPast/etc. for why.
        ...bandProps,
      },
      ...activeModels.map((key) => ({
        name: `${META[key].label} Prediction`,
        type: "line" as const,
        // Model curves are drawn only across Present (validation) and Future —
        // modelsFlat above already nulls out Train rows and picks which of a
        // day's three stored series (primary / volume-free / weather-free)
        // answers the current toggle state, the same rule the backend's
        // pickPrediction applies when scoring modelMetrics, so the table
        // underneath never disagrees with what this line is plotting. Reading
        // from effModels here (rather than re-deriving per-day) is what lets
        // this line aggregate along with everything else under Weekly/Monthly.
        data: effModels[key] ?? [],
        smooth: true,
        connectNulls: false,
        symbol: "circle" as const,
        symbolSize: 5,
        // Solid, as on Traffic's Volume Forecast (19 Nov 2026): the colour and the legend tell it from the ink
        // actual line, and the Present and Future bands say which days are forecast.
        lineStyle: { width: 2, color: META[key].color },
        itemStyle: { color: META[key].color },
        emphasis: { scale: 2.2 },
      })),
    ],
  };

  const option: EChartsOption = splitOn ? splitOption : totalOption;

  // Which horizon-accuracy bucket covers the currently-selected Ahead
  // preset, so the caption row can quote the real measured error for THIS
  // stretch instead of the day-1 figure in modelInfo.metrics (see
  // measure_incident_horizon_accuracy.py — one-step-ahead validation cannot
  // describe a 90-day recursive run). Picks the bucket whose range contains
  // effectiveFutureDays; falls back to the widest stored bucket if the
  // selection sits past everything measured so far.
  const futureHorizonBucket =
    data.horizonAccuracy.find((b) => effectiveFutureDays >= b.hLo && effectiveFutureDays <= b.hHi) ??
    [...data.horizonAccuracy].sort((a, b) => b.hHi - a.hHi)[0] ??
    null;

  const modelToolbar = (
    <div className="inc-models" role="group" aria-label="Models">
      <span className="inc-subhead">Models</span>
      {/* Each chip carries its model's series colour, so the row doubles as the
          legend for the prediction lines. */}
      {availableModels.map((m) => {
        const on = activeModels.includes(m.key);
        const locked = on && activeModels.length === 1;
        return (
          <button
            key={m.key}
            onClick={() => toggleModel(m.key)}
            aria-pressed={on}
            title={locked ? "At least one model must stay selected" : `${on ? "Hide" : "Show"} ${m.label}`}
            className={`inc-model-chip${on ? " is-on" : ""}${locked ? " is-locked" : ""}`}
            style={{ ["--chip" as string]: m.color }}
          >
            {m.label}
          </button>
        );
      })}
    </div>
  );

  // The table is a read-out of what's plotted, not a static leaderboard — it
  // lists exactly the models toggled on, the same way the traffic chart does.
  const shownMetrics = modelMetrics.filter((m) => activeModels.includes(m.model as ModelKey));

  // Explains why 12mo and All can show byte-identical numbers (both fully
  // contain the same 90-day holdout, so both score the same days) and why a
  // Wet R² reads "—" (n visible in its own column makes that self-evident
  // instead of looking like a missing value) — without either fact, the
  // table reads as broken rather than as reporting what it actually scored.
  const scoringCaption = data.scoringWindow
    ? `Scored on ${data.scoringWindow.n} validation day${data.scoringWindow.n === 1 ? "" : "s"} (${fmtDateFull(data.scoringWindow.start)} – ${fmtDateFull(data.scoringWindow.end)})`
    : `Full-holdout metrics from the last training run (${fmtTrainedAt(modelInfo.trainedAt)})`;

  /* The rule the champion was chosen by (17 Nov 2026). The table scores days 1-14 only, where another model can
     have the lower error (XGBoost 14.41 against Random Forest 14.64 in the 15 Nov run), while the choice was made
     on the average over the whole 90-day range (16.39 against 16.82), so the badge states the rule. */
  const champScore = typeof modelInfo.metrics?.score_mae === "number" ? (modelInfo.metrics.score_mae as number) : null;
  const championTitle =
    "Chosen when the models were trained, on the average error over the whole 90-day forecast range (days 1–14, 15–30, 31–60 and 61–90" +
    (champScore != null ? `: ${champScore.toFixed(2)} incidents a day for this model` : "") +
    "), among models that beat the best simple baseline. This table scores days 1–14 only, so another model can show a lower error here. Not affected by the Range or Weather shown.";

  /* Validation evidence in Traffic's layout (20 Nov 2026, user request): a section card with an icon heading, the
     headline measures first (WMAPE, MASE, MAE, RMSE, R²) and the train/validation pair behind "Show secondary
     metrics". The figures are unchanged; only the order and the dress follow Traffic's table. */
  // Train R² and Gap come from the training run, which has not recorded them for these models; the columns show only
  // when a run does, rather than as a column of dashes.
  const hasTrainR2 = shownMetrics.some((m) => m.Train_R2 != null || m.Gap != null);
  const scoredHorizon = data.horizonAccuracy.find((b) => b.hLo === 1)?.hHi ?? null;
  const lastRecorded = [...daily].reverse().find((d) => d.actual != null)?.date ?? null;
  const bestBaseline = /Baseline:\s*([^,(]+?)\s*(?:,|\(|MAE)/i.exec(data.horizonAccuracy[0]?.note ?? "")?.[1] ?? null;
  const maseTitle =
    "Error relative to repeating last week on the same days; below 1 beats that forecast. " +
    `A model is chosen only if it beats the best simple baseline${bestBaseline ? ` (the ${bestBaseline} in this run)` : ""}.`;
  const metricsTable = (
    <div className="nct-ev-section">
      <div className="nct-ev-section-head">
        <EvidenceHeading icon={<BarChart3 size={14} strokeWidth={2.2} />} tint="var(--page-accent)" title="Held-out accuracy">
          <InfoTooltip text={`${scoringCaption}: real daily incident counts the models never trained on${scoredHorizon ? `, each forecast 1 to ${scoredHorizon} days ahead` : ""}. WMAPE is the headline error; MASE below 1 means the model beats repeating last week. Show secondary metrics adds MAPE, sMAPE and RMSSE${hasTrainR2 ? ", and the train/validation pair, which shows whether a model memorised its training days" : ""}.`} />
        </EvidenceHeading>
        <button type="button" className="nct-link-btn" onClick={() => setShowAllMetrics(!showAllMetrics)}>
          {showAllMetrics ? "Hide secondary metrics" : "Show secondary metrics"}
        </button>
      </div>
      <div className="nct-table-wrap">
        <table className="nct-table" style={{ minWidth: showAllMetrics ? 820 : 0 }}>
          <thead>
            <tr>
              <th className="nct-sticky">Model</th>
              <th className="num" title={metricHintFor("WMAPE")}>WMAPE</th>
              <th className="num" title={maseTitle}>MASE</th>
              <th className="num" title={metricHintFor("MAE")}>MAE (inc/day)</th>
              <th className="num" title={metricHintFor("RMSE")}>RMSE (inc/day)</th>
              <th className="num" title={metricHintFor("R² Score")}>R²</th>
              {showAllMetrics && (
                <>
                  <th className="num" title="Average percentage miss, over days with at least one incident">MAPE</th>
                  <th className="num" title="Symmetric percentage miss: the miss over the average of the actual and the forecast">sMAPE</th>
                  <th className="num" title="Like MASE with large misses weighted more: error relative to repeating last week, on the same days">RMSSE</th>
                  {hasTrainR2 && <th className="num" title={metricHintFor("Train R²")}>Train R²</th>}
                  {hasTrainR2 && <th className="num" title={metricHintFor("Gap")}>Gap</th>}
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {shownMetrics.map((m) => {
              const meta = META[m.model as ModelKey];
              const color = meta?.color ?? "var(--text-muted)";
              return (
                <tr key={m.model}>
                  <td className="nct-sticky">
                    <span className="nct-model-cell">
                      <span className="nct-swatch" style={{ background: color }} />
                      <b title={modelHintFor(m.model as ModelKey) || undefined}>{meta?.label ?? m.model}</b>
                      {m.isChampion && <span className="nct-ok" title={championTitle}>Champion</span>}
                      {m.source === "holdout" && (
                        <span className="nct-dim" title="No scored days in the current Range/Weather selection, so these are the pipeline's full-holdout numbers">
                          full holdout
                        </span>
                      )}
                    </span>
                  </td>
                  <td className="num strong">{m.WMAPE == null ? "—" : `${m.WMAPE.toFixed(2)}%`}</td>
                  <td className={`num strong ${m.MASE != null && isFinite(m.MASE) ? (m.MASE < 1 ? "nct-ok" : "nct-bad") : ""}`}>{fmtNum(m.MASE)}</td>
                  <td className="num">{fmtNum(m.MAE)}</td>
                  <td className="num">{fmtNum(m.RMSE)}</td>
                  <td className="num" title={m.R2 == null && m.n < 30 ? `R² is hidden below 30 scored days (${m.n} here)` : undefined}>{fmtNum(m.R2, 4)}</td>
                  {showAllMetrics && (
                    <>
                      <td className="num dim">{m.MAPE == null ? "—" : `${m.MAPE.toFixed(2)}%`}</td>
                      <td className="num dim">{m.sMAPE == null ? "—" : `${m.sMAPE.toFixed(2)}%`}</td>
                      <td className="num dim">{m.RMSSE == null ? "—" : m.RMSSE.toFixed(4)}</td>
                      {hasTrainR2 && <td className="num dim">{fmtNum(m.Train_R2, 4)}</td>}
                      {/* Coloured as on Traffic: a wide positive gap means the model fits its training days far
                          better than unseen ones. 0.15 is a reading aid, not a pass/fail the pipeline enforces. */}
                      {hasTrainR2 && <td className={`num ${m.Gap != null && isFinite(m.Gap) ? (m.Gap > 0.15 ? "strong nct-bad" : "strong nct-ok") : "dim"}`}>{fmtNum(m.Gap, 4)}</td>}
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );

  /* Weather split, the way the Traffic forecast card shows its weather evidence: inside the validation
     evidence, always there, rather than one half at a time behind a page filter (19 Oct 2026, user request).
     Every model is re-scored over only the dry, and only the wet, days of the same holdout window, so the
     reader can see whether the forecast holds up in the rain. */
  const ws = data.weatherSplit;
  const weatherPanel =
    ws == null ? null : (() => {
      const wetBy = new Map(ws.wet.models.map((m) => [m.model, m]));
      const rows = ws.dry.models.filter((m) => activeModels.includes(m.model as ModelKey));
      return (
        <div className="nct-ev-section">
          <div className="nct-ev-section-head">
            <EvidenceHeading icon={<CloudRain size={14} strokeWidth={2.2} />} tint="var(--page-accent)" title="Dry vs wet days">
              <InfoTooltip text="Each model's error on the same held-out window, split into dry days and wet days (a wet day averages over 0.3 mm of rain an hour along the expressway, about 7 mm over the day). MAE is the average miss in incidents per day; lower is better. Change is how much bigger (or smaller) the miss gets on wet days." />
            </EvidenceHeading>
            <span className="nct-dim">
              {ws.dry.days} dry · {ws.wet.days} wet of {modelInfo.scoredDays ?? "—"} holdout days
            </span>
          </div>
          {ws.dry.days === 0 || ws.wet.days === 0 ? (
            <p className="nct-dim">No {ws.wet.days === 0 ? "wet" : "dry"} days in the scored window, so there is nothing to compare.</p>
          ) : (
            <div className="nct-table-wrap">
              <table className="nct-table">
                <thead>
                  <tr>
                    <th className="nct-sticky">Model</th>
                    <th className="num">MAE, dry (inc/day)</th>
                    <th className="num">MAE, wet (inc/day)</th>
                    <th className="num">Change on wet days</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((m) => {
                    const meta = META[m.model as ModelKey];
                    const color = meta?.color ?? "var(--text-muted)";
                    const wet = wetBy.get(m.model);
                    const change = wet && m.MAE > 0 ? ((wet.MAE - m.MAE) / m.MAE) * 100 : null;
                    return (
                      <tr key={m.model}>
                        <td className="nct-sticky">
                          <span className="nct-model-cell">
                            <span className="nct-swatch" style={{ background: color }} />
                            <b>{meta?.label ?? m.model}</b>
                            {m.isChampion && <span className="nct-ok" title={championTitle}>Champion</span>}
                          </span>
                        </td>
                        <td className="num">{fmtNum(m.MAE)}</td>
                        <td className="num">{wet ? fmtNum(wet.MAE) : "—"}</td>
                        <td className={`num strong ${change == null ? "" : change > 0 ? "nct-bad" : "nct-ok"}`}>
                          {change == null ? "—" : `${change > 0 ? "+" : ""}${change.toFixed(1)}%`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      );
    })();

  // ---------- Forecast summary figures ----------
  // The headline figures the old trust strip carried (champion, scored window,
  // MASE against the naive last-week baseline, held-out error), now read out in
  // the summary column beside the chart; its button opens the full validation
  // evidence in the modal.
  const champ = modelMetrics.find((m) => m.isChampion) ?? null;
  const champKey = (champ?.model ?? data.summary.championModel ?? modelInfo.championModel) as ModelKey | null;
  const champLabel = champKey ? (META[champKey]?.label ?? champKey) : null;
  const champMase = champ?.MASE != null && isFinite(champ.MASE) ? champ.MASE : null;
  const futureFirst = futureAvailable > 0 ? fullDaily[fullFutureStart]?.date ?? null : null;
  const splitChampLabel = (() => {
    const raw = split?.championModel;
    if (!raw) return null;
    const [key, ...rest] = raw.split(" (");
    const base = META[key.trim() as ModelKey]?.label ?? key.replace(/_/g, " ");
    return rest.length ? `${base} (${rest.join(" (")}` : base;
  })();
  /* The accident model against its best simple baseline, from its own training run (17 Nov 2026). It was a fixed
     sentence from the 21 Sep run ("not clearly better than the historical average"), still shown after the 15 Nov
     run found the opposite. */
  const vsBase = (split?.metrics?.vs_baseline ?? null) as {
    baseline: string; championIsBaseline: boolean; significant: boolean | null;
    championScoreMae: number | null; baselineScoreMae: number | null; usesVolume: boolean; usesWeather: boolean;
  } | null;
  const accidentVerdict = (() => {
    if (!vsBase) return null;
    const base = vsBase.baseline.replace(/^Baseline:\s*/i, "");
    if (vsBase.championIsBaseline) return `No accident model beat the ${base}, so the ${base} is shown.`;
    const errs =
      vsBase.championScoreMae != null && vsBase.baselineScoreMae != null
        ? `: an average miss of ${vsBase.championScoreMae.toFixed(2)} accidents a day against ${vsBase.baselineScoreMae.toFixed(2)} over the 90-day range`
        : "";
    const inputs =
      !vsBase.usesVolume && !vsBase.usesWeather ? " It uses no traffic volume or weather."
        : !vsBase.usesVolume ? " It uses no traffic volume."
        : !vsBase.usesWeather ? " It uses no weather."
        : "";
    return vsBase.significant
      ? `The accident forecast beats the ${base}${errs}, a clear margin.${inputs}`
      : `The accident forecast's error is lower than the ${base}${errs}, but the gap is within chance.${inputs}`;
  })();
  // The model the summary names: the accident model in split view (the picker is off there), else the first line on the chart.
  /* The champion leads the summary whenever it is on the chart (3 Dec 2026, user: the Volume card headed its summary
     with a failed model because its button came first; this card did the same). Otherwise the first model shown. */
  const championShown = activeModels.find((k) => k === (modelMetrics.find((m) => m.isChampion)?.model ?? data.summary.championModel ?? modelInfo.championModel));
  const leadKey = championShown ?? activeModels[0] ?? null;
  const scoredDayCount = data.scoringWindow ? data.scoringWindow.n : presentScoredDays;
  // The headline: the forecast incidents per day over the Ahead window, from the same line the chart draws
  // (the toggles' twin series; the champion's total in split view), and its busiest day.
  const futVals = daily.slice(futureStart).map((d, i) =>
    splitOn ? d.predicted ?? null : leadKey ? modelsFlat[leadKey]?.[futureStart + i] ?? null : null
  );
  const futNums = futVals.filter((v): v is number => v != null && isFinite(v));
  const futAvg = futNums.length > 0 ? futNums.reduce((a, b) => a + b, 0) / futNums.length : null;
  const futPeakIdx = futNums.length > 0 ? futVals.indexOf(Math.max(...futNums)) : -1;
  const futPeakDate = futPeakIdx >= 0 ? daily[futureStart + futPeakIdx]?.date ?? null : null;
  const futShownLast = daily.length > futureStart ? daily[daily.length - 1]?.date ?? null : null;

  const fc2Sep = <span className="fc2-sep" aria-hidden="true" />;

  return (
    <article className="chart-card wide inc-card fc2">
      <div className="fc2-grid">
        {/* ---------- The graph, with its controls above and its key below (layout of the Traffic Volume Forecast) ---------- */}
        <div className="fc2-main">
          <header className="fc2-head">
            <h3 className="nct-title">
              Incident Walk-Forward Forecast
              <InfoTooltip text={`Daily incident forecast, scored against real held-out data. Past = training history, Present = the model's held-out accuracy check (never trained on), Future = the published forecast for the days after the last recorded one${lastRecorded ? ` (${fmtDateFull(lastRecorded)})` : ""}. Click any point to view that day's hourly breakdown.`} />
            </h3>
          </header>

          <div className="fc2-controls">
            <div className="fc2-row" style={{ minHeight: 36 }}>
              {/* The picker keeps its height in split view (saying why it doesn't apply)
                  so nothing below shifts when the view changes. */}
              {splitOn && split ? (
                <span className="inc-model-note">
                  Model picker off in this view: accidents use {splitChampLabel ?? "their own champion model"}; breakdowns = total − accidents.
                  <InfoTooltip
                    text={`Model picker not used in this view — the accident forecast is ${splitChampLabel ?? "its own champion model"}, fitted on accidents alone; breakdowns are derived as blended total minus accidents.`}
                  />
                </span>
              ) : (
                modelToolbar
              )}
            </div>
            <div className="fc2-row">
              {onMonthsChange && (
                <>
                  <div className="fc-group">
                    <span className="fc-label">Range</span>
                    <span className="inc-seg" role="group" aria-label="Range">
                      {([["3", "3 mo"], ["12", "12 mo"], ["all", "All"]] as const).map(([m, label]) => (
                        <button key={m} onClick={() => onMonthsChange(m)} aria-pressed={months === m}
                          title="How much history the chart shows before the validation period"
                          className={months === m ? "is-on" : ""}>
                          {label}
                        </button>
                      ))}
                    </span>
                  </div>
                  {fc2Sep}
                </>
              )}
              <div className="fc-group">
                <span className="fc-label">View</span>
                <span className="inc-seg">
                  {(["Daily", "Weekly", "Monthly"] as const).map((g) => (
                    <button
                      key={g}
                      onClick={() => {
                        setGranularity(g);
                        if (g === "Monthly" && effectiveFutureDays < 28 && futureAvailable >= 28) setFutureDays(28);
                      }}
                      aria-pressed={granularity === g}
                      className={granularity === g ? "is-on" : ""}
                      title={
                        g === "Daily"
                          ? "One point per day — the resolution the models actually forecast"
                          : `Averaged per ${g.replace("ly", "").toLowerCase()} — a viewing aid, not a separate forecast`
                      }
                    >
                      {g}
                    </button>
                  ))}
                </span>
              </div>
              {/* Hidden outright when the visible window has no Future band at all (a
                  custom range ending before the horizon starts), since there would be
                  nothing for the preset buttons to trim. */}
              {futureAvailable > 0 && (
                <>
                  {fc2Sep}
                  <div className="fc-group">
                    <span className="fc-label">Horizon</span>
                    <span className="inc-seg">
                      {FUTURE_PRESETS.map((item) => {
                        const tooShort = granularity === "Monthly" && item.d < 28;
                        const unavailable = item.d > futureAvailable || tooShort;
                        const active = effectiveFutureDays === item.d;
                        return (
                          <button
                            key={item.label}
                            onClick={() => setFutureDays(item.d)}
                            disabled={unavailable}
                            aria-pressed={active}
                            className={active ? "is-on" : ""}
                            title={
                              tooShort
                                ? "Monthly view needs at least one month ahead"
                                : unavailable
                                ? `The forecast only runs ${futureAvailable} day${futureAvailable === 1 ? "" : "s"} ahead — retrain the incident pipeline with a longer horizon to use this`
                                : `Show ${item.d} days of forecast`
                            }
                          >
                            {item.label}
                          </button>
                        );
                      })}
                    </span>
                  </div>
                </>
              )}
            </div>
            {/* Three rows (19 Nov 2026): the models; what to show over which window (Range, View, Ahead); and the
                series switches. Seven model chips leave no room for Range beside them, as Traffic's five do. */}
            <div className="fc2-row">
              {data.accidentSplit && (
                <>
                  <div className="fc-group">
                    <span className="fc-label">Show</span>
                    <div
                      className="inc-seg"
                      role="group"
                      aria-label="Forecast view"
                      title="Total: the blended forecast with every candidate model. Split: a dedicated accident forecast, with breakdowns derived as blended total minus accidents."
                    >
                      {([false, true] as const).map((on) => (
                        <button key={String(on)} onClick={() => setSplitView(on)} aria-pressed={splitView === on} className={splitView === on ? "is-on" : ""}>
                          {on ? "Accident / Breakdown" : "Total"}
                        </button>
                      ))}
                    </div>
                  </div>
                  {fc2Sep}
                </>
              )}
              {/* Exposure overlay. Switches the forecast itself when the pipeline stored a
                  volume-free twin, not merely the overlay. */}
              <label
                className="fc2-switch"
                title={
                  hasVolumeFreeTwin && !splitOn
                    ? showVolume
                      ? "Volume ON: forecasts fitted WITH traffic volume, overlay shown. Click to switch to the volume-free models."
                      : "Volume OFF: forecasts fitted WITHOUT traffic volume. Click to use the volume-aware models and show the overlay."
                    : showVolume
                      ? `Hide the volume overlay (${splitOn ? "in this view the lines are the accident model's, which does not change with Volume" : "this training run stored no volume-free models, so the forecast lines do not change"})`
                      : `Show the volume overlay (${splitOn ? "in this view the lines are the accident model's, which does not change with Volume" : "this training run stored no volume-free models, so the forecast lines do not change"})`
                }
              >
                <span className="fc-label">Volume</span>
                <input type="checkbox" checked={showVolume} onChange={() => setShowVolume(!showVolume)} />
                <span className="fc2-switch-track" aria-hidden="true"><span className="fc2-switch-thumb" /></span>
              </label>
              {/* Says what the line is, now that it runs the whole window (see effVolume's doc comment). Shown only
                  with the toggle on: there is nothing to explain about an overlay that isn't drawn. */}
              {showVolume && (
                <InfoTooltip text="The daily vehicle volume the volume-aware models read. Solid: recorded volume, through Past and Present (Present is held-out history, so the models saw the real day's traffic). Dashed: the traffic forecast the models were given for each Future day, from the traffic model chosen when they were trained. Turn Volume off to see the same models fitted without it." />
              )}
              {fc2Sep}
              {/* Rainfall, independent of Volume. Like Volume, it switches the forecast itself
                  when the pipeline stored a weather-free twin (has_weather_free_twin). */}
              <label
                className="fc2-switch"
                title={
                  hasWeatherFreeTwin && !splitOn
                    ? showWeather
                      ? `Weather ON: forecasts fitted WITH rainfall, with recorded rain shown, for the Past and Present. ${
                          futureDayCount === 0
                            ? ""
                            : futureWeatherDays === 0
                              ? "The Future band uses no weather in this run: no real weather forecast reached its days, so every future day is forecast by the weather-free model; the rain drawn there is what was recorded, for context. "
                              : `${futureWeatherDays} of the ${futureDayCount} future days had a real weather forecast; the rest are forecast without weather. The rain drawn there is what was recorded, for context. `
                        }No forecast is fed guessed rain. Click to switch to the weather-free models.`
                      : "Weather OFF: forecasts fitted WITHOUT rainfall. Click to use the weather-aware models and show the overlay."
                    : showWeather
                      ? `Hide the rainfall overlay (${splitOn ? "in this view the lines are the accident model's, which does not change with Weather" : "this training run stored no weather-free models, so the forecast lines do not change"})`
                      : `Show the rainfall overlay (${splitOn ? "in this view the lines are the accident model's, which does not change with Weather" : "this training run stored no weather-free models, so the forecast lines do not change"})`
                }
              >
                <span className="fc-label">Weather</span>
                <input type="checkbox" checked={showWeather} onChange={() => setShowWeather(!showWeather)} />
                <span className="fc2-switch-track" aria-hidden="true"><span className="fc2-switch-thumb" /></span>
              </label>
            </div>
          </div>

          <div ref={frameRef} className="inc-chart-frame fc2-chart">
            <DashboardChart option={option} height="100%" onEvents={{ click: onChartClick as (p: never) => void }} />
          </div>

          <div className="fc2-foot">
            {/* The report opens under the card; its button sits on the foot line, left, beside the rainfall key. */}
            {!reportOpen && shownMetrics.length > 0 && <GenerateReportButton onClick={() => setReportOpen(true)} />}
            {/* Without this key the rainfall bars are anonymous blue blocks. */}
            {showWeather && (
              <span className="fc2-rain-key">
                <span className="fc2-rain-title" title={isAggregated ? `Bar height is the ${granularity === "Weekly" ? "week" : "month"}'s mean rainfall; bar colour is its wettest single day.` : "Taller bar = wetter day."}>Rainfall</span>
                {RAIN_BANDS.map((b, i) => (
                  <span key={b.label} className="fc2-rain-item">
                    <i style={{ background: b.color }} aria-hidden="true" />
                    {b.label}{" "}
                    <span className="nct-key-dim">
                      {i === 0 ? `< ${b.max} mm` : b.max === Infinity ? `≥ ${RAIN_BANDS[i - 1].max} mm` : `${RAIN_BANDS[i - 1].max}–${b.max} mm`}
                    </span>
                  </span>
                ))}
              </span>
            )}
          </div>
        </div>

        {/* ---------- The summary beside it: the answer, then the evidence for it ---------- */}
        <aside className="fc2-side" aria-label="Forecast summary">
          <div className="fc2-side-head">
            <span className="fc2-side-icon" aria-hidden="true"><Siren size={18} /></span>
            <h4>Forecast Summary</h4>
          </div>
          {futAvg != null && futureFirst && futShownLast && (
            <div className="fc2-answer">
              <span className="fc2-answer-label">Forecast daily average · {effectiveFutureDays}-day window</span>
              <span className="fc2-answer-value">{fmtInt(Math.round(futAvg))}</span>
              <span className="fc2-answer-unit">
                incidents/day · {fmtDateFull(futureFirst)} – {fmtDateFull(futShownLast)}
                {futPeakDate && <> · busiest {fmtDate(futPeakDate)}</>}
              </span>
            </div>
          )}
          <div className="fc2-pair">
            <div title={futureHorizonBucket?.note ?? undefined}>
              <span className="fc2-k">
                {futureHorizonBucket ? `Error, days ${futureHorizonBucket.hLo}–${futureHorizonBucket.hHi} ahead` : "Typical error"}
                {futureHorizonBucket?.model && <> · {META[futureHorizonBucket.model as ModelKey]?.label ?? futureHorizonBucket.model}</>}
              </span>
              <span className="fc2-v">
                {futureHorizonBucket?.wmape != null ? `${futureHorizonBucket.wmape.toFixed(0)}%` : "n/a"}
              </span>
            </div>
            <div>
              <span className="fc2-k">{splitOn ? "Accident model" : "Selected model"}</span>
              {splitOn ? (
                <span className="fc2-v fc2-model">{splitChampLabel ?? "Champion"}</span>
              ) : leadKey ? (
                <span className="fc2-v fc2-model" title={activeModels.map((k) => META[k].label).join(", ")}>
                  <i style={{ background: META[leadKey].color }} />
                  {META[leadKey].label}
                  {activeModels.length > 1 && <span className="fc2-k">+{activeModels.length - 1}</span>}
                </span>
              ) : (
                <span className="fc2-v">—</span>
              )}
            </div>
          </div>
          {futureHorizonBucket && !futureHorizonBucket.usable && (
            <p className="fc2-note-warn">
              Days {futureHorizonBucket.hLo}–{futureHorizonBucket.hHi} ahead: no better than the {bestBaseline ?? "best simple baseline"} in the rolling test.
            </p>
          )}

          {splitOn && split && (
            <div className="fc2-evidence">
              <dl>
                {typeof split.metrics?.MAE === "number" && (
                  <div title={accidentVerdict ?? undefined}><dt>Accident MAE</dt><dd>{fmtNum(split.metrics.MAE as number)} /day</dd></div>
                )}
                {typeof split.metrics?.R2 === "number" && (
                  <div><dt>Accident R²</dt><dd>{fmtNum(split.metrics.R2 as number, 3)}</dd></div>
                )}
                <div><dt>Accident model trained</dt><dd>{fmtTrainedAt(split.trainedAt)}</dd></div>
                <div><dt>Breakdowns</dt><dd>blended − accidents</dd></div>
              </dl>
            </div>
          )}

          <div className="fc2-evidence">
            <div className="fc2-ev-head"><ShieldCheck size={17} aria-hidden="true" /><h5>Validation Evidence</h5></div>
            <dl>
              {champ?.WMAPE != null && (
                <div title={metricHintFor("WMAPE")}><dt>WMAPE</dt><dd>{champ.WMAPE.toFixed(2)}%</dd></div>
              )}
              {champ?.MAE != null && (
                <div title={metricHintFor("MAE")}><dt>MAE</dt><dd>{fmtNum(champ.MAE)} /day</dd></div>
              )}
              {champMase != null && (
                <div title={metricHintFor("MASE", champ)}>
                  <dt>MASE</dt>
                  <dd>
                    {champMase.toFixed(3)}
                    <span className={champMase < 1 ? "nct-ok" : "nct-bad"}>
                      {champMase < 1 ? " · beats last week" : " · does not beat last week"}
                    </span>
                  </dd>
                </div>
              )}
              <div><dt>Scored days</dt><dd>{fmtInt(scoredDayCount)}</dd></div>
              {champLabel && <div title={championTitle}><dt>Champion</dt><dd>{champLabel}</dd></div>}
            </dl>
            <button type="button" className="fc2-ev-btn" onClick={() => setEvidenceOpen(true)}>View validation details</button>
          </div>
        </aside>
      </div>

      {/* The full evidence (metrics table, dry vs wet) opens from the summary's button. */}
      <EvidenceModal
        subtitle="Daily incident forecast: every model's scores on days it never saw."
        hideTrigger
        open={evidenceOpen}
        onOpenChange={setEvidenceOpen}
      >
        <div className="nct-evidence">
          {metricsTable}
          {weatherPanel}
        </div>
      </EvidenceModal>

      <section id="incident-validation" className="inc-validation" tabIndex={-1} aria-label="Validation details">
        {/* Narrative is composed from the same modelMetrics rows that feed the
            metrics table (in the validation modal), so the prose can never
            drift away from the numbers. */}
        <IncidentNarrative
          selected={activeModels}
          metrics={shownMetrics}
          scoringCaption={scoringCaption}
          weather={weather ?? "all"}
          horizonDays={scoredHorizon ?? modelInfo.forecastHorizon}
          compact
          open={reportOpen}
          onOpenChange={setReportOpen}
        />
      </section>
    </article>
  );
}
