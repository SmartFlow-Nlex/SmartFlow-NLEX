"use client";

/* Operator decisions (panel revision Z4, Dec 2026): what operators decided on the prescriptive cards, and KPI K12,
 * acceptance rate = accepted ÷ (accepted + modified + rejected), for the page's Insights window.
 *
 * Every figure comes from GET /api/audit-log/decisions (Back-End/src/services/decision-log.service.ts), which reads
 * the audit log's "decision" entries: each operator's latest verdict on each recommendation counts once, and
 * Sandbox Commands applied are listed but kept out of K12. */

import { useEffect, useMemo, useState } from "react";
import { authedJson } from "../../../../lib/api";
import InfoTooltip from "../../../../components/dashboard/InfoTooltip";
import CustomSelect from "../../../../components/dashboard/CustomSelect";
import StateNote from "../../../../components/stage/StateNote";
import s from "./auditExtras.module.css";

const BACKEND = process.env.NEXT_PUBLIC_BACKEND_URL ?? "http://localhost:4000";

type Counts = { accepted: number; modified: number; rejected: number };
type DecisionItem = {
  id: number;
  at: string;
  user: string;
  role: string | null;
  action: string;
  card: string | null;
  decision: string | null;
  card_title: string | null;
  page: string | null;
  note: string | null;
  recommendation: string | null;
  values: Record<string, unknown> | null;
  context: Record<string, unknown> | null;
  actions: string[] | null;
  command: string | null;
  superseded: boolean | null;
};
type DecisionLog = {
  days: number;
  summary: Counts & { decided: number; acceptanceRate: number | null; recorded: number; operators: number; sandboxApplied: number };
  byCard: (Counts & { card: string; title: string | null; acceptanceRate: number | null })[];
  items: DecisionItem[];
  definitions: Record<string, string>;
};

const ROLE_LABEL: Record<string, string> = {
  "data-analyst": "Data analyst",
  "tcc-operator": "TCC operator",
  "incident-operator": "Incident operator",
};
const PAGE_LABEL: Record<string, string> = {
  "/dashboard/traffic": "Traffic › Prescriptive",
  "/dashboard/incident": "Incidents › Prescriptive",
  "/dashboard/sustainability": "Emissions › Prescriptive",
  "/dashboard/scenario-sandbox": "Agent-Based Simulation Sandbox",
};
const VERB: Record<string, string> = { accepted: "Accepted", modified: "Modified", rejected: "Rejected" };

const n = (v: number) => v.toLocaleString("en-US");
const pct = (r: number | null) => (r === null ? "—" : `${(r * 100).toFixed(1)}%`);
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" });

/** Where and when the recommendation applied, as the card sent it: "Balintawak · 17:00–19:00 · NB". */
function contextLine(c: Record<string, unknown> | null): string {
  if (!c) return "";
  return ["exit", "segment", "direction", "window", "range", "model", "runAt"]
    .map((k) => (typeof c[k] === "string" && c[k] ? (k === "runAt" ? `run ${c[k]}` : String(c[k])) : null))
    .filter(Boolean)
    .join(" · ");
}

export default function DecisionsSection({ days }: { days: number }) {
  const [data, setData] = useState<DecisionLog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [show, setShow] = useState("all");

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    authedJson<{ success: boolean; message?: string; error?: string; data: DecisionLog }>(`${BACKEND}/api/audit-log/decisions?days=${days}&limit=200`)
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
  }, [days]);

  const items = useMemo(() => {
    const all = data?.items ?? [];
    if (show === "all") return all;
    if (show === "applied") return all.filter((i) => i.action === "sandbox.command_applied");
    return all.filter((i) => i.action === "recommendation.decided" && i.decision === show);
  }, [data, show]);

  const d = data?.definitions ?? {};
  const sm = data?.summary;
  const maxCard = Math.max(1, ...(data?.byCard ?? []).map((c) => c.accepted + c.modified + c.rejected));

  return (
    <section className={s.block} aria-labelledby="audit-decisions-title" data-audit-section="decisions">
      <header className={s.head}>
        <h2 id="audit-decisions-title">
          Operator decisions
          <InfoTooltip text="Accept, Modify and Reject recorded on the prescriptive cards (Traffic, Incidents and Emissions › Prescriptive, and the Agent-Based Simulation Sandbox's Recommendations), with the Sandbox Commands applied. Each entry keeps what the card showed at that moment." />
        </h2>
        <span className={s.headSub}>KPI K12 · last {days} days{sm ? ` · ${n(sm.operators)} ${sm.operators === 1 ? "operator" : "operators"}` : ""}</span>
      </header>

      {error ? (
        <StateNote kind="error" size={44}>Decisions unavailable: {error}</StateNote>
      ) : !sm ? (
        <p className={s.note}>{loading ? "Loading decisions…" : "No data."}</p>
      ) : (
        <>
          <div className={s.tiles}>
            <article className={`${s.tile} ${s.isKey}`}>
              <span className={s.tileLabel}>
                Acceptance rate (K12)
                <InfoTooltip text={d.acceptanceRate ?? "accepted ÷ (accepted + modified + rejected)"} />
              </span>
              <span className={s.tileValue}>{pct(sm.acceptanceRate)}</span>
              <span className={s.tileSub}>
                {sm.decided > 0 ? `${n(sm.accepted)} accepted ÷ ${n(sm.decided)} decided` : "No decisions in this window yet"}
              </span>
            </article>
            {(["accepted", "modified", "rejected"] as const).map((k) => (
              <article key={k} className={`${s.tile} ${sm[k] > 0 ? (k === "accepted" ? s.good : k === "modified" ? s.warn : s.bad) : ""}`}>
                <span className={s.tileLabel}>
                  {VERB[k]}
                  {d[k] && <InfoTooltip text={d[k]} />}
                </span>
                <span className={s.tileValue}>{n(sm[k])}</span>
                <span className={s.tileSub}>{sm.decided > 0 ? `${((sm[k] / sm.decided) * 100).toFixed(1)}% of decisions` : "—"}</span>
              </article>
            ))}
            <article className={s.tile}>
              <span className={s.tileLabel}>
                Sandbox commands applied
                {d.sandboxApplied && <InfoTooltip text={d.sandboxApplied} />}
              </span>
              <span className={s.tileValue}>{n(sm.sandboxApplied)}</span>
              <span className={s.tileSub}>Not part of K12</span>
            </article>
          </div>

          <div className={s.grid}>
            <article className="audit-card">
              <h3>By card</h3>
              {data!.byCard.length === 0 ? (
                <p className="audit-empty">No decisions recorded in the last {days} days.</p>
              ) : (
                <ul className="audit-bars">
                  {data!.byCard.map((c) => {
                    const total = c.accepted + c.modified + c.rejected;
                    return (
                      <li key={c.card}>
                        <span className="audit-bar-label" title={`${c.title ?? c.card}: ${c.accepted} accepted, ${c.modified} modified, ${c.rejected} rejected`}>
                          {c.title ?? c.card}
                        </span>
                        <span className="audit-bar-track"><span className="audit-bar-fill" style={{ width: `${(total / maxCard) * 100}%` }} /></span>
                        <span className="audit-bar-value">{`${c.accepted}/${c.modified}/${c.rejected} · ${pct(c.acceptanceRate)}`}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="audit-note audit-muted">
                Per card: accepted / modified / rejected · its acceptance rate.
                {sm.recorded > sm.decided && ` ${n(sm.recorded - sm.decided)} earlier ${sm.recorded - sm.decided === 1 ? "decision was" : "decisions were"} replaced by the same operator's newer one and ${sm.recorded - sm.decided === 1 ? "is" : "are"} not counted again.`}
              </p>
            </article>

            <article className="audit-card">
              <div className={s.cardHead}>
                <h3>Decision log</h3>
                <CustomSelect
                  value={show}
                  onChange={setShow}
                  options={[
                    { label: "All decisions", value: "all" },
                    { label: "Accepted", value: "accepted" },
                    { label: "Modified", value: "modified" },
                    { label: "Rejected", value: "rejected" },
                    { label: "Sandbox commands", value: "applied" },
                  ]}
                />
              </div>
              {items.length === 0 ? (
                <p className="audit-empty">
                  {data!.items.length === 0
                    ? "Nothing recorded yet. Use Accept, Modify or Reject at the foot of a prescriptive card."
                    : "No entries of this kind in the window."}
                </p>
              ) : (
                <div className={s.tableWrap}>
                  <table className={s.table}>
                    <thead>
                      <tr>
                        <th>Time</th>
                        <th>User</th>
                        <th>Card</th>
                        <th>Decision</th>
                        <th>Note</th>
                        <th>What the card showed</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((i) => {
                        const applied = i.action === "sandbox.command_applied";
                        const shown = applied ? (i.actions ?? []).join(" · ") : i.recommendation ?? "";
                        const ctx = applied ? (i.command ? `Typed: “${i.command}”` : "") : contextLine(i.context);
                        return (
                          <tr key={i.id} className={i.superseded ? s.superseded : undefined}>
                            <td className={s.nowrap}>{when(i.at)}</td>
                            <td>
                              {i.user}
                              {i.role && <span className={s.sub}>{ROLE_LABEL[i.role] ?? i.role}</span>}
                            </td>
                            <td>
                              {i.card_title ?? i.card ?? "—"}
                              {i.page && <span className={s.sub}>{PAGE_LABEL[i.page] ?? i.page}</span>}
                            </td>
                            <td className={s.nowrap}>
                              {applied ? (
                                <span className={`${s.pill} ${s.applied}`}>Applied</span>
                              ) : (
                                <span className={`${s.pill} ${s[i.decision ?? ""] ?? ""}`}>{VERB[i.decision ?? ""] ?? i.decision ?? "—"}</span>
                              )}
                              {i.superseded && <span className={s.tag} title="The same operator recorded a newer decision on this recommendation; only the newest counts in K12.">replaced</span>}
                            </td>
                            <td>{i.note ? i.note : <span className={s.sub}>—</span>}</td>
                            <td>
                              <span className={s.shown} title={shown}>{shown || "—"}</span>
                              {ctx && <span className={s.sub}>{ctx}</span>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {data!.items.length >= 200 && <p className="audit-note audit-muted">Showing the newest 200 entries; the counts above cover the whole window.</p>}
            </article>
          </div>
        </>
      )}
    </section>
  );
}
