"use client";

/**
 * "View validation details" for the two incident forecasts that had none (user, 5 Dec 2026): Predicted Incident
 * Hotspots and Expected Breakdown Response Time. Both cards already receive their test results from the API
 * (/api/incident/spatial -> metadata.spatial_lstm.metrics, metadata.gwr.metrics; /api/incident/breakdown-response ->
 * metadata.{xgboost, cox_ph, baselines, selection}); this only shows them, in the same evidence window and numbered
 * steps as the volume, congestion and event cards. Nothing is computed here beyond formatting.
 */
import { useState, type ReactNode } from "react";
import { ChevronRight, ShieldCheck } from "lucide-react";
import EvidenceModal from "./EvidenceModal";
import EvBlock from "./EvBlock";

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const f2 = (v: number | null) => (v == null ? "—" : v.toFixed(2));
const dt = (iso: unknown) =>
  typeof iso === "string" && iso
    ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" })
    : "—";

function ValidationButton({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" className="cg-ev-btn" aria-haspopup="dialog" onClick={onOpen}>
      <ShieldCheck size={16} aria-hidden="true" className="cg-ev-icon" />
      <span className="cg-ev-title">View validation details</span>
      <ChevronRight size={16} aria-hidden="true" className="cg-ev-chev" />
    </button>
  );
}

/* ── Predicted Incident Hotspots ─────────────────────────────────────────── */

type HotspotModelScore = { score?: number; "d1-7"?: number; "d8-14"?: number; "d15-28"?: number };
type HotspotMetrics = {
  by_model?: Record<string, HotspotModelScore>;
  champion?: string;
  test_window?: [string, string];
  origins?: string[];
  n_exits?: number;
  n?: number;
  selection?: { note?: string; champion_is_baseline?: boolean; best_baseline?: string };
};
type GwrMetrics = {
  loocv_comparison?: Record<string, number>;
  loocv_beats_best_baseline?: boolean;
  loocv_best_baseline?: string;
  loocv_n?: number;
};

const hotspotLabel = (name: string) => name.replace(/^Baseline: /, "").replace(/^./, (c) => c.toUpperCase());

export function HotspotValidation({ metrics, gwr, leading }: { metrics: HotspotMetrics | null | undefined; gwr?: GwrMetrics | null; leading?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const byModel = metrics?.by_model;
  if (!metrics || !byModel || Object.keys(byModel).length === 0) return leading ? <div className="brk-foot inc-val-foot">{leading}</div> : null;
  const champ = metrics.champion ?? "";
  const rows = Object.entries(byModel)
    .map(([name, s]) => ({ name, score: num(s.score), d1: num(s["d1-7"]), d2: num(s["d8-14"]), d3: num(s["d15-28"]), base: name.startsWith("Baseline") }))
    .filter((r) => r.score != null && r.name !== "Baseline: zero")
    .sort((a, b) => (a.score ?? 99) - (b.score ?? 99));
  const isBaseline = metrics.selection?.champion_is_baseline ?? champ.startsWith("Baseline");
  const bestModel = rows.find((r) => !r.base);
  const champRow = rows.find((r) => r.name === champ);
  const origins = metrics.origins?.length ?? null;
  const gwrRows = gwr?.loocv_comparison ? Object.entries(gwr.loocv_comparison).sort((a, b) => a[1] - b[1]) : [];

  return (
    <>
      {/* Beside Generate report, in one row (user, 5 Dec 2026). */}
      <div className="brk-foot inc-val-foot">
        {leading}
        <ValidationButton onOpen={() => setOpen(true)} />
      </div>
      <EvidenceModal
        subtitle="How the hotspot forecast was tested, and why the method shown on the card is the one served."
        hideTrigger
        open={open}
        onOpenChange={setOpen}
      >
        <div className="nct-evidence nct-ev-blocks ev-evidence">
          <EvBlock n={1} title="Which method is used">
            <p className="ev-lead">
              {isBaseline ? (
                <>
                  No model beat the best simple method, so the card serves <b>{hotspotLabel(champ)}</b>: each exit&apos;s
                  usual incident count for that weekday over the past year.
                  {bestModel && champRow?.score != null && bestModel.score != null && (
                    <> The best model, {bestModel.name}, missed by {f2(bestModel.score)} incidents an exit a day, against {f2(champRow.score)} for it.</>
                  )}
                </>
              ) : (
                <>The card serves <b>{champ}</b>, the method with the lowest error in the test below.</>
              )}
            </p>
            <table className="nct-table ev-table">
              <thead>
                <tr><th>Method</th><th>Error (incidents an exit a day)</th><th>Days 1–7</th><th>Days 8–14</th><th>Days 15–28</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.name} className={r.name === champ ? "is-used" : undefined}>
                    <td>
                      {hotspotLabel(r.name)}
                      {r.base && <span className="ev-tag"> · simple method</span>}
                      {r.name === champ && <span className="pill purple ev-used">used</span>}
                    </td>
                    <td>{f2(r.score)}</td><td>{f2(r.d1)}</td><td>{f2(r.d2)}</td><td>{f2(r.d3)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </EvBlock>

          <EvBlock n={2} title="How it was tested">
            <p className="ev-note">
              {origins ?? "Several"} forecast start dates, one every 14 days from {dt(metrics.test_window?.[0])} to {dt(metrics.test_window?.[1])}.
              From each, every method forecast the next 28 days for each of the {metrics.n_exits ?? 20} exits, using only the
              days before the start, exactly as the card does (rain set to none and traffic held at the last week&apos;s level,
              since neither is known ahead). The error is the average miss in incidents per exit per day (MAE), averaged
              over days 1–7, 8–14 and 15–28; lower is better. A model is served only if it beats the best simple method.
            </p>
          </EvBlock>

          {gwrRows.length > 0 && (
            <EvBlock n={3} title="What explains the differences between exits">
              <p className="ev-note">
                The exit details on the card come from a spatial model (geographically weighted regression) of why some exits
                see more incidents: corridor position, number of access points and typical traffic. Tested by leaving out one
                exit at a time ({gwr?.loocv_n ?? 20} exits),
                {gwr?.loocv_beats_best_baseline
                  ? " it predicted the left-out exit better than the simple methods."
                  : ` it did not predict a left-out exit better than ${gwr?.loocv_best_baseline ? hotspotLabel(gwr.loocv_best_baseline).toLowerCase() : "the best simple method"}, so it is used to describe the exits, not to forecast them.`}
              </p>
              <table className="nct-table ev-table">
                <thead><tr><th>Method</th><th>Error on the left-out exit</th></tr></thead>
                <tbody>
                  {gwrRows.map(([name, v]) => (
                    <tr key={name}><td>{hotspotLabel(name.replace(/ \(baseline\)$/, ""))}{/baseline/i.test(name) && <span className="ev-tag"> · simple method</span>}</td><td>{f2(v)}</td></tr>
                  ))}
                </tbody>
              </table>
            </EvBlock>
          )}
        </div>
      </EvidenceModal>
    </>
  );
}

/* ── Expected Breakdown Response Time ────────────────────────────────────── */

type ResponseMeta = {
  champion?: string;
  xgboost?: { mae_minutes?: number; concordance_index?: number; n?: number };
  cox_ph?: { mae_minutes?: number; concordance_index?: number };
  baselines?: Record<string, { mae_minutes?: number; concordance_index?: number }>;
  selection?: {
    champion?: string; n_scored?: number; scored_window?: [string, string]; best_baseline?: string;
    vs_baseline_ci?: [number, number]; vs_baseline_significant?: boolean; champion_is_baseline?: boolean;
  };
};
type GroupRow = { group: string; n: number; actualMedianMin: number | null; predictedMedianMin: number | null };

export function ResponseValidation({ meta, byService, byCause, leading }: { meta: ResponseMeta | null | undefined; byService?: GroupRow[]; byCause?: GroupRow[]; leading?: ReactNode }) {
  const [open, setOpen] = useState(false);
  if (!meta) return leading ? <div className="brk-foot inc-val-foot">{leading}</div> : null;
  const sel = meta.selection ?? {};
  const champ = sel.champion ?? meta.champion ?? "";
  const rows: { name: string; mae: number | null; c: number | null; base: boolean }[] = [
    { name: "XGBoost", mae: num(meta.xgboost?.mae_minutes), c: num(meta.xgboost?.concordance_index), base: false },
    { name: "Cox proportional hazards", mae: num(meta.cox_ph?.mae_minutes), c: num(meta.cox_ph?.concordance_index), base: false },
    ...Object.entries(meta.baselines ?? {}).map(([name, b]) => ({ name: name.replace(/ \(baseline\)$/, ""), mae: num(b.mae_minutes), c: num(b.concordance_index), base: true })),
  ].filter((r) => r.mae != null).sort((a, b) => (a.mae ?? 99) - (b.mae ?? 99));
  if (rows.length === 0) return leading ? <div className="brk-foot inc-val-foot">{leading}</div> : null;
  const champRow = rows.find((r) => r.name === champ || (champ === "XGBoost" && r.name === "XGBoost"));
  const bestBase = rows.find((r) => r.base);
  const ci = sel.vs_baseline_ci;
  const groups = [...(byService ?? []).map((g) => ({ ...g, kind: "Service" })), ...(byCause ?? []).map((g) => ({ ...g, kind: "Cause" }))]
    .filter((g) => g.actualMedianMin != null && g.predictedMedianMin != null && g.n >= 30);

  return (
    <>
      {/* Beside Generate report, in one row (user, 5 Dec 2026). */}
      <div className="brk-foot inc-val-foot">
        {leading}
        <ValidationButton onOpen={() => setOpen(true)} />
      </div>
      <EvidenceModal
        subtitle="How the response-time model was tested on dispatches it never saw."
        hideTrigger
        open={open}
        onOpenChange={setOpen}
      >
        <div className="nct-evidence nct-ev-blocks ev-evidence">
          <EvBlock n={1} title="Which method is used">
            <p className="ev-lead">
              The card serves <b>{champ}</b>
              {champRow?.mae != null && <>, which missed the actual wait by {champRow.mae.toFixed(1)} minutes on average</>}
              {bestBase?.mae != null && <> against {bestBase.mae.toFixed(1)} for the best simple method ({bestBase.name.toLowerCase()})</>}.
              {ci && !sel.vs_baseline_significant && (
                <> The difference is not statistically clear (95% range {ci[0].toFixed(2)} to {ci[1] >= 0 ? "+" : ""}{ci[1].toFixed(2)} minutes):
                response time depends mostly on things not in the record, such as where the nearest unit is, so no method does much
                better than the usual time for that kind of call.</>
              )}
            </p>
            <table className="nct-table ev-table">
              <thead><tr><th>Method</th><th>Average miss (minutes)</th><th>Ranking agreement (C-index)</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.name} className={r === champRow ? "is-used" : undefined}>
                    <td>
                      {r.name}
                      {r.base && <span className="ev-tag"> · simple method</span>}
                      {r === champRow && <span className="pill purple ev-used">used</span>}
                    </td>
                    <td>{r.mae != null ? r.mae.toFixed(2) : "—"}</td>
                    <td>{r.c != null ? r.c.toFixed(3) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="ev-note">
              The C-index is how often a method puts the longer of two waits first (0.5 = no better than a coin toss, 1 = always right).
            </p>
          </EvBlock>

          <EvBlock n={2} title="How it was tested">
            <p className="ev-note">
              {sel.n_scored != null ? sel.n_scored.toLocaleString() : "All"} breakdown dispatches from {dt(sel.scored_window?.[0])} to{" "}
              {dt(sel.scored_window?.[1])} that the methods were not fitted on. Each method predicted the wait for each dispatch from what
              was known when it was called in (service, cause, time and place), and the prediction was compared with the recorded
              response. A model is served only if it is at least as accurate as the best simple method.
            </p>
          </EvBlock>

          {groups.length > 0 && (
            <EvBlock n={3} title="Predicted against actual, by service and cause">
              <table className="nct-table ev-table">
                <thead><tr><th>Group</th><th>Dispatches</th><th>Actual median</th><th>Predicted median</th></tr></thead>
                <tbody>
                  {groups.map((g) => (
                    <tr key={`${g.kind}-${g.group}`}>
                      <td>{g.group}<span className="ev-tag"> · {g.kind.toLowerCase()}</span></td>
                      <td>{g.n.toLocaleString()}</td>
                      <td>{g.actualMedianMin != null ? `${g.actualMedianMin.toFixed(0)} min` : "—"}</td>
                      <td>{g.predictedMedianMin != null ? `${g.predictedMedianMin.toFixed(1)} min` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </EvBlock>
          )}
        </div>
      </EvidenceModal>
    </>
  );
}
