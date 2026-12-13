"use client";

/* Response strategies (Specific Objective 1): under the live recommendation, the operator asks the sandbox to try
 * every response it can simulate for the situation on this carriageway now, and gets them ranked against doing
 * nothing, with the recommended one first. The engine work is in strategies.ts; this is the card and its pump. */
import { useEffect, useRef, useState } from "react";
import { ListChecks } from "lucide-react";
import InfoTooltip from "../../../../components/dashboard/InfoTooltip";
import type { DirectionApi } from "../useDirectionSim";
import { DIRECTION_NAME } from "./DirectionPill";
import {
  buildStrategies,
  evaluateStrategies,
  pickStrategy,
  verdict,
  type Situation,
  type StrategyResult,
} from "../strategies";

type Direction = "NB" | "SB";
const RUNS = 5;
const SECONDS = 300;

const VERDICT_TEXT = { better: "Better", worse: "Worse", "no-difference": "No clear difference", reference: "Reference" } as const;
const MINE_TEXT = { better: "better than doing nothing", worse: "worse than doing nothing", "no-difference": "no clear difference from doing nothing", reference: "the reference" } as const;

/** What the result was computed on; a different value means the road changed and the result is stale. */
function signatureOf(d: DirectionApi): string {
  return [d.runSetup.laneCount, d.runSetup.length, Math.round(d.inflow), d.interventionSummary, d.activeScenarioText, d.scenarioEvents.length].join("|");
}

function situationOf(d: DirectionApi, other: DirectionApi | null): Situation | null {
  const sim = d.simRef.current;
  if (!sim) return null;
  return {
    cfg: { ...d.runSetup, inflowVehPerHour: d.inflow },
    // The road as it is at this moment, timed events included at the phase they are in now.
    iv: sim.interventions,
    other: other ? { inflowVehPerHour: other.inflow, laneCount: other.runSetup.laneCount } : null,
    operatorSpeedLimit: d.speedLimit != null,
  };
}

const sign = (x: number, dp = 1) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(dp)}`;

/** The measure that decided the verdict, so "Worse −0.1/min" never shows when it was the crossing time that decided. */
function decidedBy(r: StrategyResult): string {
  const v = r.vsNothing!;
  const real = (x: { lo: number; hi: number }) => x.lo > 0 || x.hi < 0;
  if (real(v.throughput)) return `${sign(v.throughput.mean)}/min`;
  if (real(v.travelTime)) return `${sign(v.travelTime.mean, 0)} s to cross`;
  if (real(v.unmet)) return `${sign(v.unmet.mean, 0)} veh/h turned away`;
  return `${sign(v.throughput.mean)}/min`;
}

/** Whether a carriageway has a lane blocked now (a closure, a closed lane or an incident). */
function blocked(d: DirectionApi | null): boolean {
  const iv = d?.simRef.current?.interventions;
  if (!iv) return false;
  return iv.closedLanes.some(Boolean) || (iv.closures ?? []).some((c) => c.lanes.some(Boolean)) || iv.incidents.some((i) => !i.secondary);
}

export default function ResponseStrategies({ d, other, direction }: { d: DirectionApi; other: DirectionApi | null; direction: Direction }) {
  const [results, setResults] = useState<StrategyResult[] | null>(null);
  const [ranOn, setRanOn] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ frac: number; label: string } | null>(null);
  const cancel = useRef(false);
  const sig = signatureOf(d);

  // A result belongs to the carriageway it was run on.
  useEffect(() => {
    cancel.current = true;
    setResults(null);
    setRanOn(null);
    setProgress(null);
  }, [direction]);
  useEffect(() => () => { cancel.current = true; }, []);

  const warm = !!d.metrics?.warm;
  const run = () => {
    if (progress) { cancel.current = true; setProgress(null); return; }
    const sit = situationOf(d, other);
    if (!sit) return;
    cancel.current = false;
    setResults(null);
    const list = buildStrategies(sit);
    const gen = evaluateStrategies(list, { runs: RUNS, secondsPerRun: SECONDS });
    const at = signatureOf(d);
    setProgress({ frac: 0, label: "Starting" });
    const pump = () => {
      if (cancel.current) return;
      const t0 = performance.now();
      while (performance.now() - t0 < 25) {
        const step = gen.next();
        if (step.done) {
          setResults(step.value);
          setRanOn(at);
          setProgress(null);
          return;
        }
        setProgress({ frac: step.value.done / step.value.total, label: step.value.label });
      }
      setTimeout(pump, 0);
    };
    setTimeout(pump, 0);
  };

  const pick = results ? pickStrategy(results) : null;
  const clear = results?.find((r) => r.strategy.id === "clear") ?? null;
  const mine = results?.find((r) => r.strategy.id === "operator") ?? null;
  const mineVerdict = mine ? verdict(mine) : null;
  const stale = results != null && ranOn !== sig;
  // Doing nothing already serves everyone: no blockage response was offered, nobody is turned away, no queue.
  const nothing = results?.find((r) => r.strategy.id === "as-is") ?? null;
  const calm = !!nothing && !clear && nothing.unmetVehPerHour.mean < 50 && nothing.longestQueueM.mean < 30;

  return (
    <section className="sandbox-strat" data-strategies={direction}>
      <header className="sandbox-strat-head">
        <span className="sandbox-note-icon" aria-hidden="true"><ListChecks size={18} strokeWidth={2.2} /></span>
        <b>Response strategies</b>
        <InfoTooltip
          text={`Tries every response the sandbox can simulate for the situation on ${DIRECTION_NAME[direction]} now (closures, incidents and demand as they stand), ${RUNS} runs of ${SECONDS / 60} minutes each on the same seeds, and ranks them against doing nothing by throughput, crossing time, queue and demand turned away. A strategy counts as better only when the 95% interval of its run-by-run difference from doing nothing is clear of zero.`}
        />
        <button type="button" className="btn-primary sandbox-strat-run" onClick={run} disabled={!warm && !progress}>
          {progress ? "Stop" : results ? "Re-evaluate" : "Evaluate"}
        </button>
      </header>

      {!progress && !blocked(d) && blocked(other) && (
        <p className="sandbox-reps-warn" data-strategies-other>
          The blockage is on {DIRECTION_NAME[direction === "NB" ? "SB" : "NB"]}, not {DIRECTION_NAME[direction]}: choose{" "}
          {direction === "NB" ? "SB" : "NB"} above to evaluate the responses to it.
        </p>
      )}

      {!results && !progress && (
        <p className="sandbox-strat-hint">
          {warm
            ? "Set up the incident, closure or surge, and your own response if you have one (a speed limit or a borrowed lane), then evaluate which response serves the most traffic."
            : "Available once the road has filled."}
        </p>
      )}

      {progress && (
        <div className="sandbox-strat-prog" role="status">
          <div className="bar"><i style={{ transform: `scaleX(${progress.frac.toFixed(3)})` }} /></div>
          <span>{Math.round(progress.frac * 100)}% · {progress.label}</span>
        </div>
      )}

      {results && (
        <>
          {stale && (
            <p className="sandbox-reps-warn" data-strategies-stale>
              The road has changed since this evaluation; evaluate again to rank the responses for it.
            </p>
          )}
          <div className={`sandbox-strat-pick ${pick ? "good" : "neutral"}`} data-strategy-pick={pick?.strategy.id ?? "none"}>
            {pick ? (
              <>
                <span className="k">Recommended response</span>
                <b>{pick.strategy.name}</b>
                <p>
                  {pick.strategy.what} It serves {sign(pick.vsNothing!.throughput.mean)} veh/min more than doing nothing
                  (95%: {sign(pick.vsNothing!.throughput.lo)} to {sign(pick.vsNothing!.throughput.hi)}), and vehicles cross in{" "}
                  {sign(pick.vsNothing!.travelTime.mean, 0)} s.
                </p>
                <p className="how">How: {pick.strategy.how}</p>
                {pick.strategy.caveat && <p className="caveat">{pick.strategy.caveat}</p>}
              </>
            ) : (
              <>
                <span className="k">Recommended response</span>
                <b>{clear ? "Clear the blockage as fast as possible" : calm ? "No response needed" : "Keep the current configuration"}</b>
                <p>
                  {clear
                    ? "None of the responses available while the blockage stands is clearly better than doing nothing, so the only lever is clearing it sooner."
                    : calm
                      ? "At the demand on the road now nothing is blocked, every vehicle gets on and no queue forms, so no response would serve more traffic. Add an incident, a closure or more demand to test a response."
                      : "None of the responses is clearly better than doing nothing for this situation."}
                </p>
              </>
            )}
            {mine && mine.vsNothing && mineVerdict && (
              <p className="mine" data-strategy-mine={mineVerdict}>
                Your setup ({mine.strategy.what.replace(/^Your response as set: /, "").replace(/\.$/, "")}):{" "}
                <b className={`sandbox-strat-verdict ${mineVerdict}`}>{MINE_TEXT[mineVerdict]}</b>,{" "}
                {sign(mine.vsNothing.throughput.mean)} veh/min (95%: {sign(mine.vsNothing.throughput.lo)} to {sign(mine.vsNothing.throughput.hi)})
                {pick && pick.strategy.id !== "operator" && verdict(pick) === "better" ? `; ${pick.strategy.name.toLowerCase()} would do better.` : "."}
              </p>
            )}
            {clear && clear.vsNothing && (
              <p className="clear">
                Value of clearing: reopening every blocked lane would serve {sign(clear.vsNothing.throughput.mean)} veh/min, about{" "}
                {Math.max(0, Math.round(clear.vsNothing.throughput.mean))} more vehicles for every minute the clearance is shortened.
              </p>
            )}
          </div>

          {/* A list, not a table: the card sits in the narrow Recommendations column, where six columns overflowed. */}
          <ol className="sandbox-strat-list">
            {results.map((r) => {
              const v = verdict(r);
              return (
                <li key={r.strategy.id} data-strategy={r.strategy.id} className={pick?.strategy.id === r.strategy.id ? "is-pick" : undefined} title={r.strategy.what}>
                  <div className="row1">
                    <span className="name">{r.strategy.name}</span>
                    <span className={`sandbox-strat-verdict ${v}`}>
                      {VERDICT_TEXT[v]}
                      {r.vsNothing && <i> {decidedBy(r)}</i>}
                    </span>
                  </div>
                  <div className="row2">
                    {r.throughputPerMin.mean.toFixed(1)} veh/min · {Math.round(r.travelTimeS.mean)} s to cross · {Math.round(r.longestQueueM.mean)} m queue
                    {r.unmetVehPerHour.mean >= 50 ? ` · ${Math.round(r.unmetVehPerHour.mean).toLocaleString()} veh/h turned away` : ""}
                  </div>
                </li>
              );
            })}
          </ol>
          <p className="sandbox-reps-note">
            {RUNS} runs × {SECONDS / 60} min per strategy on {DIRECTION_NAME[direction]}, the same seeds for every strategy, first minute
            discarded as warm-up. Simulated results: an estimate to compare responses, not a measured outcome.
          </p>
        </>
      )}
    </section>
  );
}
