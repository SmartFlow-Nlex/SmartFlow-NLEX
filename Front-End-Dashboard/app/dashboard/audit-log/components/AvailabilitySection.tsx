"use client";

/* System availability (panel revision M1, Dec 2026): SmartFlow's own uptime, outages, MTBF, MTTR, API error rate,
 * response-time percentiles, database health and pipeline freshness, over the last 7 or 30 days.
 *
 * Every figure comes from GET /api/audit-log/availability (Back-End/src/services/availability.service.ts): hourly
 * rollups and outage records the server's monitor writes to public.system_availability, plus the answering server's
 * own figures kept in memory. Each tile's ⓘ shows the formula the backend used. */

import { useEffect, useState } from "react";
import { authedJson } from "../../../../lib/api";
import InfoTooltip from "../../../../components/dashboard/InfoTooltip";
import CustomSelect from "../../../../components/dashboard/CustomSelect";
import StateNote from "../../../../components/stage/StateNote";
import s from "./auditExtras.module.css";

const BACKEND = process.env.NEXT_PUBLIC_BACKEND_URL ?? "http://localhost:4000";

type Outage = { kind: "db_outage" | "backend_down"; start: string; end: string; minutes: number; ongoing: boolean; host: string | null };
type Availability = {
  days: number;
  environment: string;
  generatedAt: string;
  storage: { state: string; table: string; migration: string; message: string | null };
  coverage: { windowMinutes: number; recordedMinutes: number; coveragePct: number | null; firstRecordAt: string | null };
  metrics: {
    availabilityPct: number | null; dbAvailabilityPct: number | null;
    observedMinutes: number; dbUpMinutes: number; dbDownMinutes: number; backendDownMinutes: number;
    outages: number; dbOutages: number; backendDowns: number; ongoing: boolean;
    mtbfMinutes: number | null; mttrMinutes: number | null;
    requests: number; errors5xx: number; errors4xx: number; aborted: number; errorRatePct: number | null;
    p50Ms: number | null; p95Ms: number | null; p99Ms: number | null;
  };
  outages: Outage[];
  database: {
    now: { db: "up" | "down" | "not_configured"; dbMs?: number; dbError?: string };
    checkedAt: string;
    monitor: { running: boolean; lastCheck: { at: string; up: boolean; dbMs: number | null } | null; consecutiveFailures: number } | null;
  };
  pipeline: {
    waze: { newestAt: string | null; ageMinutes: number | null; stale: boolean } | null;
    hourlyRefresh: { hoursPublished: number; failed: number; last: { at: string; outcome: string } | null } | null;
    weeklyRetrain: { lastStartedAt: string | null; lastFinishedAt: string | null; status: string | null; nextAt: string };
  };
  server: { environment: string; host: string; startedAt: string; monitorRunning: boolean };
  environments: { environment: string; hours: number; lastAt: string | null }[];
  definitions: Record<string, string>;
};

const n = (v: number) => v.toLocaleString("en-US");
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" }) : "—";
/** 40 s, 12 min, 5.3 h, 2.1 d from minutes. */
function dur(min: number | null | undefined): string {
  if (min === null || min === undefined || !Number.isFinite(min)) return "—";
  if (min < 1) return `${Math.round(min * 60)} s`;
  if (min < 120) return `${min < 10 ? min.toFixed(1) : Math.round(min)} min`;
  if (min < 48 * 60) return `${(min / 60).toFixed(1)} h`;
  return `${(min / 1440).toFixed(1)} d`;
}
const ms = (v: number | null) => (v === null ? "—" : v < 10 ? v.toFixed(1) : n(Math.round(v)));
const pct = (v: number | null, d = 2) => (v === null ? "—" : `${v.toFixed(d)}%`);
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

function Tile({ label, tip, value, sub, tone, keyTile }: { label: string; tip?: string; value: string; sub?: string; tone?: "good" | "warn" | "bad"; keyTile?: boolean }) {
  return (
    <article className={`${s.tile}${keyTile ? ` ${s.isKey}` : ""}${tone ? ` ${s[tone]}` : ""}`}>
      <span className={s.tileLabel}>
        {label}
        {tip && <InfoTooltip text={tip} />}
      </span>
      <span className={s.tileValue}>{value}</span>
      {sub && <span className={s.tileSub}>{sub}</span>}
    </article>
  );
}

export default function AvailabilitySection() {
  const [days, setDays] = useState<7 | 30>(7);
  const [env, setEnv] = useState<string>("");
  const [data, setData] = useState<Availability | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    authedJson<{ success: boolean; message?: string; error?: string; data: Availability }>(
      `${BACKEND}/api/audit-log/availability?days=${days}${env ? `&env=${env}` : ""}`,
    )
      .then((json) => {
        if (!live) return;
        if (!json.success) throw new Error(json.message ?? json.error ?? "Request failed");
        setData(json.data);
      })
      .catch((e) => live && setError(e instanceof Error ? e.message : "Failed to load"))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [days, env]);

  const d = data?.definitions ?? {};
  const m = data?.metrics;
  const envs = [...new Set([data?.environment, data?.server.environment, ...(data?.environments ?? []).map((e) => e.environment)].filter(Boolean) as string[])];
  const dbNow = data?.database.now;
  const waze = data?.pipeline.waze;
  const hr = data?.pipeline.hourlyRefresh;
  const wr = data?.pipeline.weeklyRetrain;

  return (
    <section className={s.block} aria-labelledby="audit-availability-title" data-audit-section="availability">
      <header className={s.head}>
        <h2 id="audit-availability-title">
          System availability
          <InfoTooltip text="SmartFlow's own uptime: the server checks its database once a minute (the /api/health check), times every API request, and stores one summary per hour. Each tile's ⓘ gives its formula." />
        </h2>
        <span className={s.headSub}>
          {data ? `${cap(data.environment)} · last ${data.days} days · as of ${when(data.generatedAt)}` : `last ${days} days`}
        </span>
        <span className={s.headGap} />
        {envs.length > 1 && (
          <CustomSelect
            value={env || data?.environment || ""}
            onChange={setEnv}
            prefix="Server"
            options={envs.map((e) => ({ label: cap(e), value: e }))}
          />
        )}
        <div className={s.segmented} role="group" aria-label="Availability window">
          {([7, 30] as const).map((w) => (
            <button key={w} type="button" aria-pressed={days === w} onClick={() => setDays(w)}>
              {w} days
            </button>
          ))}
        </div>
      </header>

      {error ? (
        <StateNote kind="error" size={44}>Availability unavailable: {error}</StateNote>
      ) : !data || !m ? (
        <p className={s.note}>{loading ? "Loading availability…" : "No data."}</p>
      ) : (
        <>
          {data.storage.message && (
            <p className={s.notice} role="status">
              {data.storage.state === "table_missing" ? (
                <>
                  No data yet: the table <code>{data.storage.table}</code> has not been created. Run <code>{data.storage.migration}</code>{" "}
                  to start storing hourly figures.{" "}
                  {data.environment === data.server.environment
                    ? "Until then the tiles show this server's own figures since it started, kept in memory."
                    : `No ${data.environment} figures can be shown without it.`}
                </>
              ) : (
                data.storage.message
              )}
            </p>
          )}

          <div className={s.tiles}>
            <Tile
              keyTile
              label="Availability"
              tip={d.availability}
              value={pct(m.availabilityPct, 2)}
              sub={data.coverage.recordedMinutes > 0 ? `${dur(m.dbUpMinutes)} up of ${dur(data.coverage.recordedMinutes)} recorded` : "Nothing recorded yet"}
              tone={m.availabilityPct === null ? undefined : m.availabilityPct >= 99 ? "good" : m.availabilityPct >= 95 ? "warn" : "bad"}
            />
            <Tile
              label="Outages"
              tip={d.outages}
              value={n(m.outages)}
              sub={`${n(m.dbOutages)} database · ${n(m.backendDowns)} backend down${m.ongoing ? " · one ongoing" : ""}`}
              tone={m.ongoing ? "bad" : m.outages > 0 ? "warn" : undefined}
            />
            <Tile label="MTBF" tip={d.mtbf} value={dur(m.mtbfMinutes)} sub={m.outages > 0 ? `${dur(m.dbUpMinutes)} up ÷ ${n(m.outages)} ${m.outages === 1 ? "outage" : "outages"}` : "No outage in the window"} />
            <Tile label="MTTR" tip={d.mttr} value={dur(m.mttrMinutes)} sub={m.mttrMinutes === null ? "No finished outage" : "Mean outage duration"} />
            <Tile
              label="API error rate"
              tip={d.errorRate}
              value={pct(m.errorRatePct, 2)}
              sub={m.requests > 0 ? `${n(m.errors5xx)} 5xx of ${n(m.requests)} requests` : "No API requests recorded"}
              tone={m.errorRatePct === null ? undefined : m.errorRatePct > 1 ? "bad" : m.errorRatePct > 0.1 ? "warn" : "good"}
            />
            <Tile
              label="Response time"
              tip={d.latency}
              value={m.p95Ms === null ? "—" : `${ms(m.p95Ms)} ms`}
              sub={m.p50Ms === null ? "p95; no requests yet" : `p95 · p50 ${ms(m.p50Ms)} ms · p99 ${ms(m.p99Ms)} ms`}
            />
            <Tile
              label="Database now"
              tip={d.databaseHealth}
              value={dbNow?.db === "up" ? "Up" : dbNow?.db === "down" ? "Down" : "Not configured"}
              sub={`${dbNow?.db === "up" && dbNow.dbMs != null ? `${n(dbNow.dbMs)} ms round trip · ` : ""}checked ${when(data.database.checkedAt)}`}
              tone={dbNow?.db === "up" ? "good" : dbNow?.db === "down" ? "bad" : undefined}
            />
            <Tile
              label="Coverage"
              tip={d.coverage}
              value={pct(data.coverage.coveragePct, 1)}
              sub={data.coverage.firstRecordAt ? `Recorded since ${when(data.coverage.firstRecordAt)}` : "Nothing stored yet"}
            />
          </div>

          <div className={s.grid}>
            <article className="audit-card">
              <h3>Pipeline freshness</h3>
              <dl className="audit-kv">
                <div className={waze?.stale ? "is-warn" : undefined}>
                  <dt>
                    Live Waze feed {d.wazeFreshness && <InfoTooltip text={d.wazeFreshness} />}
                  </dt>
                  <dd>
                    <b>{waze?.ageMinutes != null ? `${dur(waze.ageMinutes)} old` : "—"}</b>
                    <small>{waze?.newestAt ? `newest report ${when(waze.newestAt)}${waze.stale ? " · stale" : ""}` : "no reading"}</small>
                  </dd>
                </div>
                <div className={hr && (hr.hoursPublished < 20 || hr.failed > 0) ? "is-warn" : undefined}>
                  <dt>
                    Forecast refresh {d.hourlyRefresh && <InfoTooltip text={d.hourlyRefresh} />}
                  </dt>
                  <dd>
                    <b>{hr ? `${hr.hoursPublished} of 24 h${hr.failed > 0 ? ` · ${hr.failed} failed` : ""}` : "—"}</b>
                    <small>{hr?.last ? `last ${when(hr.last.at)}` : "no refresh in the last 24 h"}</small>
                  </dd>
                </div>
                {/* gold.ml_batch_runs.status: running | no new data | retrained | needs attention | interrupted | failed. */}
                <div className={wr?.status && ["needs attention", "interrupted", "failed"].includes(wr.status) ? "is-warn" : undefined}>
                  <dt>
                    Weekly retrain {d.weeklyRetrain && <InfoTooltip text={d.weeklyRetrain} />}
                  </dt>
                  <dd>
                    <b>{wr?.status ? cap(wr.status) : "none yet"}</b>
                    <small>
                      {wr?.lastStartedAt ? `started ${when(wr.lastStartedAt)}${wr.lastFinishedAt ? `, finished ${when(wr.lastFinishedAt)}` : ""} · ` : ""}
                      next {when(wr?.nextAt ?? null)}
                    </small>
                  </dd>
                </div>
                <div>
                  <dt>
                    Database availability {d.dbAvailability && <InfoTooltip text={d.dbAvailability} />}
                  </dt>
                  <dd>
                    <b>{pct(m.dbAvailabilityPct, 2)}</b>
                    <small>{`${dur(m.dbDownMinutes)} failed checks of ${dur(m.observedMinutes)} checked`}</small>
                  </dd>
                </div>
              </dl>
              <p className="audit-note audit-muted">
                Answered by the {data.server.environment} server {data.server.host} (up since {when(data.server.startedAt)}; monitor{" "}
                {data.server.monitorRunning ? "running" : "not running"}).
                {m.backendDownMinutes > 0 && ` Backend down ${dur(m.backendDownMinutes)} in the window.`}
              </p>
            </article>

            <article className="audit-card">
              <h3>Outages</h3>
              {data.outages.length === 0 ? (
                <p className="audit-empty">
                  {data.coverage.recordedMinutes > 0 ? `No outages recorded in the last ${data.days} days.` : "Nothing recorded yet."}
                </p>
              ) : (
                <div className={s.tableWrap}>
                  <table className={s.table}>
                    <thead>
                      <tr>
                        <th>Kind</th>
                        <th>Start</th>
                        <th>End</th>
                        <th style={{ textAlign: "right" }}>Duration</th>
                        <th>Server</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.outages.map((o) => (
                        <tr key={`${o.kind}|${o.start}`}>
                          <td className={s.nowrap}>
                            <span className={`${s.pill} ${o.kind === "db_outage" ? s.db : s.backend}`}>
                              {o.kind === "db_outage" ? "Database outage" : "Backend down"}
                            </span>
                          </td>
                          <td className={s.nowrap}>{when(o.start)}</td>
                          <td className={s.nowrap}>{o.ongoing ? "ongoing" : when(o.end)}</td>
                          <td className={s.num}>{dur(o.minutes)}</td>
                          <td>{o.host ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </article>
          </div>
        </>
      )}
    </section>
  );
}
