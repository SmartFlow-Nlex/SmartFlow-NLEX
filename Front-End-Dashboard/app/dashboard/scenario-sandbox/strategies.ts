/* Response strategies: the sandbox's answer to Specific Objective 1 ("evaluate response strategies ... to minimize
 * expressway downtime and maximize vehicle throughput during incidents or demand surges").
 *
 * The live recommendation (recommendation.ts) reads ONE run and says what it sees. This module answers a different
 * question: given the situation on the road now, which of the responses this sandbox can actually simulate would
 * serve the most traffic with the least breakdown, and is the difference real?
 *
 *   1. The situation is a snapshot of the carriageway as it stands: its road, demand and every closure, incident,
 *      speed zone and rain in force at this moment (timed events included, at the phase they are in now).
 *   2. buildStrategies() lists the responses that apply to it. Each is a change to that snapshot that the engine
 *      models mechanically; nothing here assumes how drivers would react to an advisory.
 *   3. evaluateStrategies() runs every candidate, and "do nothing" with it, on the same seeds (common random
 *      numbers), so each strategy is compared with doing nothing run by run: a 95% interval of the paired difference
 *      says whether a gain is real or the luck of the draw.
 *   4. pickStrategy() recommends the response with the largest real gain in throughput (or, at equal throughput, in
 *      demand turned away). Clearing the blockage is reported apart, as the value of clearing faster, because it is
 *      the outcome operators work towards, not a lever they can pull at once.
 *
 * Throughput is the trips the stretch serves per minute (maximise). Downtime is measured as what the blockage costs
 * the traffic that is on the road: the mean time to cross the stretch, the longest queue, and the demand that could
 * not get on at all and waits upstream (minimise each).
 */
import { TrafficSim, type Interventions, type SimConfig } from "./simulation";
import { crossoverM } from "./zipper";
import { ASSUMPTIONS } from "./scenarios/assumptions";

export type StrategyId = "as-is" | "operator" | "slow-approach" | "reopen-one" | "harmonise" | "lend-lane" | "clear";

export type Strategy = {
  readonly id: StrategyId;
  /** Short name, as the operator would say it. */
  readonly name: string;
  /** What the strategy changes on the road. */
  readonly what: string;
  /** Where in the sandbox (or on the road) the operator does it. */
  readonly how: string;
  /** A cost or condition the numbers do not show. */
  readonly caveat?: string;
  readonly cfg: Omit<SimConfig, "seed">;
  readonly iv: Interventions;
};

export type Situation = {
  readonly cfg: Omit<SimConfig, "seed">;
  readonly iv: Interventions;
  /** The opposite carriageway, for a lane lent from it; null when it is not known. */
  readonly other: { readonly inflowVehPerHour: number; readonly laneCount: number } | null;
  /** True when the operator has set a speed limit by hand (Interventions → Speed limit). It sits in the primary
   *  speed slot, iv.speedLimitKmh: an event's limit goes to speedZones while a hand-set one is on (adapter.ts). */
  readonly operatorSpeedLimit?: boolean;
};

/* The operator's own response, taken out of the situation so it can be judged like any other strategy. What the
 * operator enters by hand as a RESPONSE is a speed limit and a lane borrowed from the other carriageway (the lane
 * reallocation). Lane closures, incidents and events are the PROBLEM and stay in the situation: a closure set by
 * hand is how roadworks or a blocked lane are put on the road. Returns null when nothing was entered by hand. */
function splitOperatorResponse(sit: Situation): { base: { cfg: Omit<SimConfig, "seed">; iv: Interventions }; label: string } | null {
  const parts: string[] = [];
  let cfg = sit.cfg;
  let iv = copyIv(sit.iv);
  if (sit.operatorSpeedLimit && iv.speedLimitKmh != null) {
    parts.push(`a ${iv.speedLimitKmh} km/h limit over ${(Math.abs(iv.speedZone[1] - iv.speedZone[0]) / 1000).toFixed(2)} km`);
    iv = { ...iv, speedLimitKmh: null };
  }
  const lent = cfg.borrowed?.lanes ?? 0;
  if (lent > 0) {
    parts.push(lent === 1 ? "a lane borrowed from the other carriageway" : `${lent} lanes borrowed from the other carriageway`);
    // The lent lanes are engine lanes 0..lent-1: drop them and move every other lane back.
    iv = {
      ...iv,
      closedLanes: iv.closedLanes.slice(lent),
      incidents: iv.incidents.filter((i) => i.lane >= lent).map((i) => ({ ...i, lane: i.lane - lent })),
      closures: (iv.closures ?? []).map((c) => ({ ...c, lanes: c.lanes.slice(lent) })),
    };
    cfg = { ...cfg, laneCount: cfg.laneCount - lent, borrowed: undefined };
  }
  return parts.length ? { base: { cfg, iv }, label: parts.join(" and ") } : null;
}

/* Proponent values, stated where they are used:
 *  - the slow-approach zone is 60 km/h over the 500 m before the blockage (a typical work-zone approach limit);
 *  - speed harmonisation in a surge is 80 km/h over the whole stretch;
 *  - a lane carries about 1,935 veh/h on an open road in this engine (measured, see recommendation.ts), the figure
 *    used to say whether the other carriageway can spare one. */
const APPROACH_KMH = 60;
const APPROACH_M = 500;
const HARMONISE_KMH = 80;
const OPEN_LANE_VEH_H = 1935;

const copyIv = (iv: Interventions): Interventions => ({
  ...iv,
  closedLanes: [...iv.closedLanes],
  incidents: iv.incidents.map((i) => ({ ...i })),
  speedZone: [iv.speedZone[0], iv.speedZone[1]],
  closures: (iv.closures ?? []).map((c) => ({ ...c, lanes: [...c.lanes] })),
  speedZones: [...(iv.speedZones ?? [])],
  showClosurePreview: false,
  closureDraft: null,
});

/** Where the first blockage starts (m), or null when nothing blocks a lane. */
function blockageStart(iv: Interventions): number | null {
  const xs: number[] = [];
  if (iv.closedLanes.some(Boolean)) xs.push(iv.closurePoint);
  for (const c of iv.closures ?? []) if (c.lanes.some(Boolean)) xs.push(c.from);
  for (const i of iv.incidents) if (!i.secondary) xs.push(i.x);
  return xs.length ? Math.min(...xs) : null;
}

/** Lanes closed at the blockage that has the most of them. */
function mostLanesClosed(iv: Interventions): number {
  const counts = [iv.closedLanes.filter(Boolean).length, ...(iv.closures ?? []).map((c) => c.lanes.filter(Boolean).length)];
  return Math.max(0, ...counts);
}

export function buildStrategies(sit: Situation): Strategy[] {
  const op = splitOperatorResponse(sit);
  // Every strategy, the operator's included, is built on the situation WITHOUT the operator's response.
  const { cfg, iv } = op ? op.base : sit;
  const out: Strategy[] = [
    {
      id: "as-is",
      name: "Do nothing",
      what: op ? `The situation without your response (${op.label}).` : "Leave the road as it is now.",
      how: "The reference every other strategy is compared with.",
      cfg,
      iv: copyIv(iv),
    },
  ];
  if (op) {
    out.push({
      id: "operator",
      name: "Your setup",
      what: `Your response as set: ${op.label}.`,
      how: "What you entered in Simulation Controls, judged on the same runs as every other strategy.",
      cfg: sit.cfg,
      iv: copyIv(sit.iv),
    });
  }
  const blockX = blockageStart(iv);

  if (blockX != null) {
    /* Slow the approach: a lower limit before the blockage, so drivers merge out of the closed lane at a smaller
       speed difference instead of braking hard at the taper. */
    const s = copyIv(iv);
    s.speedZones = [...(s.speedZones ?? []), { from: Math.max(0, blockX - APPROACH_M), to: blockX, kmh: APPROACH_KMH }];
    out.push({
      id: "slow-approach",
      name: `${APPROACH_KMH} km/h approach zone`,
      what: `A ${APPROACH_KMH} km/h limit over the ${APPROACH_M} m before the blockage, so traffic merges at a lower speed.`,
      how: "Interventions → Speed limit, with the zone set ahead of the blockage; on the road, the variable message signs.",
      cfg,
      iv: s,
    });

    /* Reopen one lane: a blockage holding two or more lanes is reduced to one, as when vehicles are moved to the
       shoulder or a roadworks crew narrows its closure. */
    if (mostLanesClosed(iv) >= 2) {
      const r = copyIv(iv);
      if (r.closedLanes.filter(Boolean).length >= 2) {
        const last = r.closedLanes.lastIndexOf(true);
        r.closedLanes[last] = false;
      } else {
        const k = (r.closures ?? []).findIndex((c) => c.lanes.filter(Boolean).length >= 2);
        if (k >= 0 && r.closures) {
          const lanes = [...r.closures[k].lanes];
          lanes[lanes.lastIndexOf(true)] = false;
          r.closures = r.closures.map((c, j) => (j === k ? { ...c, lanes } : c));
        }
      }
      out.push({
        id: "reopen-one",
        name: "Reopen one lane",
        what: "Reduce the blockage to one lane: move the vehicles aside or narrow the work zone.",
        how: "Interventions → Lanes (untick one closed lane); on the road, the responders on scene.",
        cfg,
        iv: r,
      });
    }
  } else {
    /* No blockage: the problem, if any, is demand. Harmonise speeds so the lanes run at a steadier flow. */
    const h = copyIv(iv);
    h.speedZones = [...(h.speedZones ?? []), { from: 0, to: cfg.length, kmh: HARMONISE_KMH }];
    out.push({
      id: "harmonise",
      name: `${HARMONISE_KMH} km/h speed harmonisation`,
      what: `A ${HARMONISE_KMH} km/h limit over the whole stretch, to keep the lanes flowing evenly in heavy demand.`,
      how: "Interventions → Speed limit over the whole stretch; on the road, the variable message signs.",
      cfg,
      iv: h,
    });
  }

  /* Lend a lane from the other carriageway: one of its innermost lanes, coned off past the median, as the lane
     reallocation control does. Only where the engine can run it (the stretch is the road, up to 3 km) and the
     other side keeps at least the minimum number of lanes. */
  const z = ASSUMPTIONS.ZIPPER_LANES.value;
  const o = sit.other;
  if (!cfg.borrowed && !sit.cfg.borrowed && o && o.laneCount - 1 >= z.minLanes && cfg.laneCount + 1 <= z.maxLanes && cfg.length <= 3000) {
    const l = copyIv(iv);
    // The lent lane is engine lane 0; every existing lane moves one index out.
    l.closedLanes = [false, ...l.closedLanes];
    l.incidents = l.incidents.map((i) => ({ ...i, lane: i.lane + 1 }));
    l.closures = (l.closures ?? []).map((c) => ({ ...c, lanes: [false, ...c.lanes] }));
    const donorUse = o.inflowVehPerHour / ((o.laneCount - 1) * OPEN_LANE_VEH_H);
    out.push({
      id: "lend-lane",
      name: "Borrow a lane from the other side",
      what: "Open one lane of the opposite carriageway to this direction, coned off past the median.",
      how: "Simulation Controls → Lane reallocation; on the road, a contraflow lane set up by the TCC.",
      caveat:
        donorUse >= 0.85
          ? `The other carriageway would run at about ${Math.round(donorUse * 100)}% of its remaining lanes, so it may congest instead.`
          : `The other carriageway would use about ${Math.round(donorUse * 100)}% of its remaining lanes.`,
      cfg: { ...cfg, laneCount: cfg.laneCount + 1, borrowed: { lanes: 1, crossM: crossoverM(cfg.length) } },
      iv: l,
    });
  }

  if (blockX != null) {
    const c = copyIv(iv);
    c.closedLanes = c.closedLanes.map(() => false);
    c.closures = [];
    c.incidents = [];
    out.push({
      id: "clear",
      name: "Clear the blockage",
      what: "Every blocked lane reopened: what the road gains for each minute the clearance is shortened.",
      how: "Incidents → Clearance Response Protocol (escalate long incidents); on the road, tow and responders.",
      cfg,
      iv: c,
    });
  }
  return out;
}

export type Stat = { mean: number; lo: number; hi: number };
export type StrategyResult = {
  readonly strategy: Strategy;
  readonly throughputPerMin: Stat;
  readonly avgSpeedKmh: Stat;
  readonly unmetVehPerHour: Stat;
  readonly longestQueueM: Stat;
  /** Mean time to cross the stretch, seconds. */
  readonly travelTimeS: Stat;
  /** Paired difference from "do nothing", run by run (null for "do nothing" itself). */
  readonly vsNothing: { throughput: Stat; unmet: Stat; travelTime: Stat; queue: Stat } | null;
};

const T95: Record<number, number> = { 1: 12.706, 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447, 7: 2.365, 8: 2.306, 9: 2.262, 10: 2.228, 15: 2.131, 20: 2.086, 30: 2.042 };
const tCrit = (df: number) => {
  if (df <= 0) return 0;
  if (T95[df]) return T95[df];
  for (const k of Object.keys(T95).map(Number).sort((a, b) => a - b)) if (df < k) return T95[k];
  return 1.96;
};
function stat(xs: number[]): Stat {
  const n = xs.length;
  const mean = n ? xs.reduce((a, b) => a + b, 0) / n : 0;
  if (n < 2) return { mean, lo: mean, hi: mean };
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  const h = tCrit(n - 1) * (sd / Math.sqrt(n));
  return { mean, lo: mean - h, hi: mean + h };
}

export type EvalProgress = { readonly done: number; readonly total: number; readonly label: string };

/* Runs every strategy `runs` times. Run r of every strategy uses the same seed, so the drivers, their mix and their
 * arrivals are the same and the only difference between two runs is the strategy. Yields between simulated seconds
 * so the page stays responsive (the same pump as the confidence run). */
export function* evaluateStrategies(
  strategies: readonly Strategy[],
  opts: { runs?: number; secondsPerRun?: number; dt?: number; sampleEvery?: number; seed?: number } = {},
): Generator<EvalProgress, StrategyResult[], void> {
  const runs = opts.runs ?? 5;
  const secondsPerRun = opts.secondsPerRun ?? 300;
  const dt = opts.dt ?? 0.05;
  const sampleEvery = opts.sampleEvery ?? 5;
  const seed0 = opts.seed ?? 12345;
  const total = strategies.length * runs;
  type Runs = { thr: number[]; spd: number[]; unm: number[]; q: number[]; tt: number[] };
  const per: Runs[] = strategies.map(() => ({ thr: [], spd: [], unm: [], q: [], tt: [] }));

  for (let s = 0; s < strategies.length; s++) {
    const st = strategies[s];
    for (let r = 0; r < runs; r++) {
      const sim = new TrafficSim({ ...st.cfg, seed: seed0 + r * 7919 }, copyIv(st.iv));
      const warmupS = st.cfg.warmupS ?? 60;
      const thr: number[] = [], spd: number[] = [], unm: number[] = [], q: number[] = [], tt: number[] = [];
      let next = warmupS + sampleEvery;
      const steps = Math.round(secondsPerRun / dt);
      for (let i = 0; i < steps; i++) {
        sim.step(dt);
        if (sim.time >= next) {
          next += sampleEvery;
          const m = sim.metrics();
          if (m.warm) {
            thr.push(m.throughputPerMin); spd.push(m.avgSpeedKmh); unm.push(m.unmetVehPerHour); q.push(m.longestQueueM);
            if (m.avgTravelTimeS > 0) tt.push(m.avgTravelTimeS);
          }
        }
        if (i % Math.round(1 / dt) === 0) {
          yield { done: s * runs + r + i / steps, total, label: `${st.name}: run ${r + 1} of ${runs}` };
        }
      }
      const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
      per[s].thr.push(avg(thr)); per[s].spd.push(avg(spd)); per[s].unm.push(avg(unm)); per[s].q.push(avg(q));
      per[s].tt.push(avg(tt));
    }
  }

  const base = per[0];
  return strategies.map((strategy, s) => {
    const p = per[s];
    const diff = (a: number[], b: number[]) => a.map((x, i) => x - b[i]);
    return {
      strategy,
      throughputPerMin: stat(p.thr),
      avgSpeedKmh: stat(p.spd),
      unmetVehPerHour: stat(p.unm),
      longestQueueM: stat(p.q),
      travelTimeS: stat(p.tt),
      vsNothing:
        s === 0
          ? null
          : { throughput: stat(diff(p.thr, base.thr)), unmet: stat(diff(p.unm, base.unm)), travelTime: stat(diff(p.tt, base.tt)), queue: stat(diff(p.q, base.q)) },
    };
  });
}

/** Whether a strategy is really better than doing nothing: more throughput, or (without losing throughput) less
 *  demand turned away or a shorter crossing, each with a 95% interval clear of zero. */
export function verdict(r: StrategyResult): "better" | "worse" | "no-difference" | "reference" {
  const v = r.vsNothing;
  if (!v) return "reference";
  if (v.throughput.hi < 0) return "worse";
  if (v.throughput.lo > 0) return "better";
  if (v.unmet.hi < 0 || v.travelTime.hi < 0) return "better";
  if (v.unmet.lo > 0 || v.travelTime.lo > 0) return "worse";
  return "no-difference";
}

/** The recommended response: the "better" strategy with the largest throughput gain (clearing excluded, it is
 *  reported as the value of clearing faster), or null when none is really better than doing nothing. */
export function pickStrategy(results: readonly StrategyResult[]): StrategyResult | null {
  const candidates = results.filter((r) => r.strategy.id !== "clear" && verdict(r) === "better");
  if (!candidates.length) return null;
  return candidates.reduce((a, b) =>
    b.vsNothing!.throughput.mean > a.vsNothing!.throughput.mean ||
    (b.vsNothing!.throughput.mean === a.vsNothing!.throughput.mean && b.vsNothing!.unmet.mean < a.vsNothing!.unmet.mean)
      ? b
      : a,
  );
}
