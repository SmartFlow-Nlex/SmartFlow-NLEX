/**
 * Z3 worked example: how the sandbox evaluates a response strategy the operator enters by hand.
 *
 * Panel comment Z3 asks how the system evaluates strategies the operator enters manually. In the sandbox every
 * manual control (lane toggles + closure km range, speed-limit zone + km range, inflow slider) and every Command-box
 * action sets the same per-carriageway state, and the same three things then judge it:
 *
 *   1. the Confidence run: replicate() in simulation.ts, called by page.tsx:1603-1648 with
 *      { ...runSetup, inflowVehPerHour } and the interventions as set, { runs, secondsPerRun: 300 };
 *   2. the Before/After verdict: compareVerdict() in page.tsx:5143-5161 (±1 per KPI that moves by 3% or more,
 *      20 m for the queue; tone = sign of the sum);
 *   3. the live recommendation: getRecommendation() in recommendation.ts, called at page.tsx:2973-2976.
 *
 * This harness runs all three headless on the manuscript's worked example (Ch4 Tables 4.2.25 / 4.2.26: Bocaue Barrier,
 * weekday 5 p.m., 3,620 veh/h, 2 km, four lanes, forecast mix 77.7 / 13.9 / 8.3 %, 60 s warm-up + 300 s measured,
 * 10 seeded runs).
 *
 *   Stage A  reproduces the manuscript's three rows with the manuscript's own set-up (recovered verbatim from the
 *            22 Oct 2026 session that produced them; see RESULTS.md), on the CURRENT engine.
 *   Stage B  takes "two lanes blocked over 300 m" as the incident with no response and evaluates operator-entered
 *            responses the sandbox can represent on one carriageway, each through the same replicate() call the
 *            Confidence run makes, with the difference against the incident (Welch 95% CI), the verdict exactly as
 *            the page computes it, and what getRecommendation() says.
 *
 * Nothing here changes app code, touches the database or uses the network. compareVerdict() is not exported (a page
 * module may export only the page), so its source is read out of page.tsx at run time and compiled with esbuild:
 * the verdict below is the page's own function, not a re-typed copy, and the line range and SHA-256 of what was
 * evaluated are printed.
 *
 * Run from Back-End (it owns tsx and esbuild):
 *   cd Back-End
 *   ./node_modules/.bin/tsx ../smartflow_scripts/4_studies_audits/panel_revisions_2026-12/z3_worked_example/z3_worked_example.ts
 *
 * Writes, next to this file: z3_runs_raw.csv (one row per scenario x run), z3_summary.csv (one row per scenario x
 * KPI), z3_reproduction.csv, z3_tables.md (the tables RESULTS.md quotes), z3_run_log.txt.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
// Resolved through Back-End's install, as validate_sandbox.ts does for pg: this script lives outside any package.
import { transformSync } from "../../../../Back-End/node_modules/esbuild/lib/main.js";
import {
  replicate,
  TrafficSim,
  type Interventions,
  type Metrics,
  type ReplicationResult,
  type RepStat,
  type SimConfig,
} from "../../../../Front-End-Dashboard/app/dashboard/scenario-sandbox/simulation";
import {
  getRecommendation,
  type Recommendation,
  type RoadInView,
  type Supply,
} from "../../../../Front-End-Dashboard/app/dashboard/scenario-sandbox/recommendation";

const HERE = path.dirname(path.resolve(process.argv[1]));
const SANDBOX = path.resolve(HERE, "../../../../Front-End-Dashboard/app/dashboard/scenario-sandbox");
const LOG: string[] = [];
const log = (s = "") => {
  LOG.push(s);
  console.log(s);
};

/* ── The set-up ────────────────────────────────────────────────────────────── */

const L = 2000; // m
const LANES = 4;
const INFLOW = 3620; // veh/h, Bocaue Barrier weekday 5 p.m. (manuscript p. 469)
const SHARES = { 1: 0.777, 2: 0.139, 3: 0.083 } as const; // forecast mix (manuscript p. 468)
const CLOSE_FROM = L * 0.5; // 1,000 m, as the 22 Oct 2026 script (closurePoint: L * 0.5)
const CLOSE_TO = L * 0.65; // 1,300 m (closureEnd: L * 0.65): a 300 m closure
const RUNS = 10;
const SECONDS_PER_RUN = 300; // page.tsx:1630
const DT = 0.05; // replicate() default
const SAMPLE_EVERY = 5; // replicate() default
const BASE_SEED = 12345; // replicate() default when cfg.seed is absent (the page passes none)
const SEED_STEP = 7919; // replicate(): seed = (cfg.seed ?? 12345) + r * 7919
const SEEDS = Array.from({ length: RUNS }, (_, r) => BASE_SEED + r * SEED_STEP);
const UI_ZONE_DEFAULT: [number, number] = [L * 0.3, L * 0.8]; // useDirectionSim.ts:720-721 (inert while the limit is off)

type Cfg = Omit<SimConfig, "seed"> & { seed?: number };

/** The 22 Oct 2026 script's config, verbatim: shares only, so CO2 factors are the engine defaults. */
const octCfg = (): Cfg => ({ length: L, laneCount: LANES, inflowVehPerHour: INFLOW, warmupS: 60, classProfile: { 1: { share: SHARES[1] }, 2: { share: SHARES[2] }, 3: { share: SHARES[3] } } });
const octIv = (closed: boolean[]): Partial<Interventions> => ({ closedLanes: [...closed], closurePoint: CLOSE_FROM, closureEnd: CLOSE_TO, incidents: [], speedLimitKmh: null, speedZone: [0, 0] });

/** What the page's Confidence run passes (page.tsx:1617 with useDirectionSim.ts:626-638): runSetup plus the inflow.
 *  The window here has no ramps, plazas or lent lanes, as in the manuscript's plain 2 km segment. */
const uiCfg = (inflow: number): Cfg => ({
  length: L,
  laneCount: LANES,
  classProfile: { 1: { share: SHARES[1] }, 2: { share: SHARES[2] }, 3: { share: SHARES[3] } },
  ramps: [],
  facilities: [],
  warmupS: 60,
  secondaryIncidents: true,
  borrowed: undefined,
  inflowVehPerHour: inflow,
});
/** The interventions object exactly as page.tsx:1620-1629 builds it. */
const uiIv = (closed: boolean[], from: number, to: number, limit: number | null, zone: [number, number]): Partial<Interventions> => ({
  closedLanes: [...closed],
  closurePoint: from,
  closureEnd: to,
  incidents: [],
  speedLimitKmh: limit,
  speedZone: [zone[0], zone[1]],
  weather: null,
});

const OPEN: boolean[] = [false, false, false, false];
const OUTER: boolean[] = [false, false, false, true]; // L4 (lane index 3 = the outermost; index 0 = L1, the fast lane)
const TWO: boolean[] = [false, false, true, true]; // L3 + L4

type Scenario = {
  id: string;
  name: string;
  /** What the operator sets in the UI, in the UI's own terms. */
  ui: string;
  inflow: number;
  closed: boolean[];
  from: number;
  to: number;
  limit: number | null;
  zone: [number, number];
};

const km = (m: number) => (m / 1000).toFixed(2);
/* Fixed before any strategy was run. Demand levels are what the Inflow slider (step 100, page.tsx:4022) and the
 * Command box (rounds to 100, Back-End sandbox-command.service.ts:1033) can reach: 3,300 and 2,900 veh/h, i.e.
 * -8.8% and -19.9% of 3,620 (exact -10% / -20%, 3,258 / 2,896, cannot be entered). */
const SCENARIOS: Scenario[] = [
  { id: "C0", name: "Clear road (reference)", ui: "No lane closed", inflow: INFLOW, closed: OPEN, from: CLOSE_FROM, to: CLOSE_TO, limit: null, zone: UI_ZONE_DEFAULT },
  { id: "I0", name: "Incident, no response", ui: `L3+L4 closed, Km +${km(CLOSE_FROM)} to +${km(CLOSE_TO)} (300 m)`, inflow: INFLOW, closed: TWO, from: CLOSE_FROM, to: CLOSE_TO, limit: null, zone: UI_ZONE_DEFAULT },
  { id: "R1", name: "60 km/h zone, 1 km upstream", ui: `I0 + Speed limit zone 60, zone Km +0.00 to +${km(CLOSE_FROM)}`, inflow: INFLOW, closed: TWO, from: CLOSE_FROM, to: CLOSE_TO, limit: 60, zone: [0, CLOSE_FROM] },
  { id: "R2", name: "80 km/h zone, 1 km upstream", ui: `I0 + Speed limit zone 80, zone Km +0.00 to +${km(CLOSE_FROM)}`, inflow: INFLOW, closed: TWO, from: CLOSE_FROM, to: CLOSE_TO, limit: 80, zone: [0, CLOSE_FROM] },
  { id: "R3", name: "Diversion advisory, demand -8.8%", ui: "I0 + Inflow 3,300 veh/h", inflow: 3300, closed: TWO, from: CLOSE_FROM, to: CLOSE_TO, limit: null, zone: UI_ZONE_DEFAULT },
  { id: "R4", name: "Diversion advisory, demand -19.9%", ui: "I0 + Inflow 2,900 veh/h", inflow: 2900, closed: TWO, from: CLOSE_FROM, to: CLOSE_TO, limit: null, zone: UI_ZONE_DEFAULT },
  { id: "R5", name: "Faster partial clearance: 150 m blocked", ui: `L3+L4 closed, Km +${km(CLOSE_FROM)} to +${km(CLOSE_FROM + 150)} (150 m)`, inflow: INFLOW, closed: TWO, from: CLOSE_FROM, to: CLOSE_FROM + 150, limit: null, zone: UI_ZONE_DEFAULT },
  { id: "R6", name: "Reopen one lane (L3)", ui: `L4 only closed, Km +${km(CLOSE_FROM)} to +${km(CLOSE_TO)}`, inflow: INFLOW, closed: OUTER, from: CLOSE_FROM, to: CLOSE_TO, limit: null, zone: UI_ZONE_DEFAULT },
  { id: "R7", name: "80 km/h zone + demand -8.8%", ui: `I0 + zone 80 (Km +0.00 to +${km(CLOSE_FROM)}) + Inflow 3,300`, inflow: 3300, closed: TWO, from: CLOSE_FROM, to: CLOSE_TO, limit: 80, zone: [0, CLOSE_FROM] },
];

/* ── Statistics ────────────────────────────────────────────────────────────── */

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const variance = (xs: number[]) => {
  const m = mean(xs);
  return xs.length > 1 ? xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1) : 0;
};

// Student t quantile for a fractional df (Welch), via the regularised incomplete beta function.
function lnGamma(x: number): number {
  const g = 7;
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lnGamma(1 - x);
  x -= 1;
  let a = c[0];
  const t = x + g + 0.5;
  for (let i = 1; i < g + 2; i++) a += c[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}
function betaCf(a: number, b: number, x: number): number {
  const EPS = 1e-14;
  const FPMIN = 1e-300;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}
function iBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (bt * betaCf(a, b, x)) / a : 1 - (bt * betaCf(b, a, 1 - x)) / b;
}
const tCdf = (t: number, df: number) => {
  const p = 0.5 * iBeta(df / (df + t * t), df / 2, 0.5);
  return t > 0 ? 1 - p : p;
};
function tQuantile975(df: number): number {
  let lo = 0;
  let hi = 1000;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (tCdf(mid, df) < 0.975) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

type Diff = { diff: number; half: number; df: number | null; lo: number; hi: number; excludesZero: boolean };
/** Welch's unequal-variance 95% interval on mean(a) - mean(b). */
function welch(a: number[], b: number[]): Diff {
  const va = variance(a) / a.length;
  const vb = variance(b) / b.length;
  const diff = mean(a) - mean(b);
  const se2 = va + vb;
  if (se2 === 0) return { diff, half: 0, df: null, lo: diff, hi: diff, excludesZero: diff !== 0 };
  const df = se2 ** 2 / ((va > 0 ? va ** 2 / (a.length - 1) : 0) + (vb > 0 ? vb ** 2 / (b.length - 1) : 0));
  const half = tQuantile975(df) * Math.sqrt(se2);
  return { diff, half, df, lo: diff - half, hi: diff + half, excludesZero: diff - half > 0 || diff + half < 0 };
}

/* ── The page's own compareVerdict, read out of page.tsx ───────────────────── */

type VerdictBase = { avgSpeedKmh: number; throughputPerMin: number; longestQueueM: number; co2RatePerMin: number };
type VerdictNow = { speed: number; flow: number; queue: number; co2: number };
type Verdict = { text: string; tone: "good" | "bad" | "flat" };

function loadCompareVerdict(): { fn: (b: VerdictBase, now: VerdictNow) => Verdict; lines: string; sha256: string } {
  const file = path.join(SANDBOX, "page.tsx");
  const src = fs.readFileSync(file, "utf8");
  const head = src.search(/\r?\nfunction compareVerdict\(/);
  if (head < 0) throw new Error("compareVerdict not found in page.tsx");
  const startIdx = src.indexOf("function compareVerdict(", head);
  const close = /\r?\n\}\r?\n/g;
  close.lastIndex = startIdx;
  const m = close.exec(src);
  if (!m) throw new Error("end of compareVerdict not found");
  const body = src.slice(startIdx, m.index + m[0].length);
  const firstLine = src.slice(0, startIdx).split("\n").length;
  const lastLine = firstLine + body.trimEnd().split("\n").length - 1;
  const js = transformSync(body, { loader: "ts" }).code;
  const fn = new Function(`${js}\nreturn compareVerdict;`)() as (b: VerdictBase, now: VerdictNow) => Verdict;
  return { fn, lines: `page.tsx:${firstLine}-${lastLine}`, sha256: crypto.createHash("sha256").update(body.replace(/\r\n/g, "\n")).digest("hex") };
}

/** The per-KPI votes behind a verdict, by the thresholds in compareVerdict (3%; 20 m for the queue). Checked against
 *  the page's function on every call, so a change to it shows up as a failed check, not a silently wrong column. */
function votes(b: VerdictBase, now: VerdictNow): { speed: number; flow: number; queue: number; co2: number; sum: number } {
  const pct = (was: number, is: number) => (was > 0 ? ((is - was) / was) * 100 : 0);
  const sp = pct(b.avgSpeedKmh, now.speed);
  const fl = pct(b.throughputPerMin, now.flow);
  const dq = now.queue - b.longestQueueM;
  const co = pct(b.co2RatePerMin, now.co2);
  const v = {
    speed: Math.abs(sp) >= 3 ? (sp > 0 ? 1 : -1) : 0,
    flow: Math.abs(fl) >= 3 ? (fl > 0 ? 1 : -1) : 0,
    queue: Math.abs(dq) >= 20 ? (dq < 0 ? 1 : -1) : 0,
    co2: Math.abs(co) >= 3 ? (co < 0 ? 1 : -1) : 0,
  };
  return { ...v, sum: v.speed + v.flow + v.queue + v.co2 };
}

/* ── Recommendation rules ──────────────────────────────────────────────────── */

/** Which branch of getRecommendation produced a text (recommendation.ts line of the branch). */
function ruleOf(text: string): string {
  if (text.startsWith("Every lane is closed")) return "all-closed (:118)";
  if (text.startsWith("An incident is holding back")) return "incident-queue (:124)";
  if (text.startsWith("Demand is beyond")) return "demand-turned-away (:136)";
  if (text.includes("flow has collapsed")) return "closure-collapse (:144)";
  if (text.startsWith("Congestion is building")) return "congestion-building (:150)";
  if (text.includes("The closure is absorbed")) return "closure-absorbed (:158)";
  if (text.includes("zone is holding flow smooth")) return "zone-stable (:174)";
  if (text.startsWith("Flow is stable")) return "stable (:180)";
  if (text.startsWith("Advice follows")) return "warming-up (:93)";
  return "other";
}

/** The inputs page.tsx:2973-2976 gives getRecommendation, for this set-up. */
function recommend(s: Scenario, m: Metrics, baseSpeed: number | null): Recommendation {
  // inflowFrom: the stretch's recorded flow ("record") unless the operator moved the slider off it (useDirectionSim.ts:528-533).
  const supply: Supply = { inflow: s.inflow, inflowFrom: s.inflow === INFLOW ? "record" : "operator", anchor: INFLOW };
  // roadInView (page.tsx:2964-2972) on a window with no ramps and no plazas.
  const road: RoadInView = { onRamps: 0, tollPlazas: 0, rampInflowVehPerHour: 0 };
  // eff.closedLanes, effIncidentCount (a lane closure is not an incident: 0), eff.speedLimitKmh.
  return getRecommendation(m, baseSpeed == null ? null : { avgSpeedKmh: baseSpeed }, [...s.closed], 0, s.limit, supply, road);
}

/* ── Running ───────────────────────────────────────────────────────────────── */

/** The Confidence run's own call: the replicate() generator, drained (page.tsx pumps it in 25 ms slices). */
function confidenceRun(cfg: Cfg, iv: Partial<Interventions>): { result: ReplicationResult; ms: number } {
  const t0 = performance.now();
  const gen = replicate(cfg, iv, { runs: RUNS, secondsPerRun: SECONDS_PER_RUN });
  let step = gen.next();
  while (!step.done) step = gen.next();
  return { result: step.value, ms: performance.now() - t0 };
}

type RunOut = {
  seed: number;
  speed: number; flow: number; queue: number; co2: number; tt: number; unmet: number; stopped: number;
  end: Metrics;
  ms: number;
};
/** One replication, step for step as replicate() runs it (same seed rule, dt, sampling and warm-up filter), keeping the
 *  per-run figures replicate() folds into its summary, plus the end-of-run Metrics the live page would be showing. */
function runOne(cfg: Cfg, iv: Partial<Interventions>, seed: number): RunOut {
  const t0 = performance.now();
  const warmupS = cfg.warmupS ?? 60;
  const sim = new TrafficSim({ ...cfg, seed } as SimConfig, iv);
  const s: number[] = [], t: number[] = [], q: number[] = [], c: number[] = [], a: number[] = [], u: number[] = [], st: number[] = [];
  let nextSample = warmupS + SAMPLE_EVERY;
  const steps = Math.round(SECONDS_PER_RUN / DT);
  for (let i = 0; i < steps; i++) {
    sim.step(DT);
    if (sim.time >= nextSample) {
      nextSample += SAMPLE_EVERY;
      const m = sim.metrics();
      if (!m.warm) continue;
      s.push(m.avgSpeedKmh); t.push(m.throughputPerMin); q.push(m.longestQueueM);
      c.push(m.co2RatePerMin); a.push(m.avgTravelTimeS); u.push(m.unmetVehPerHour); st.push(m.stoppedCount);
    }
  }
  const avg = (xs: number[]) => (xs.length ? xs.reduce((p, n) => p + n, 0) / xs.length : 0);
  return { seed, speed: avg(s), flow: avg(t), queue: avg(q), co2: avg(c), tt: avg(a), unmet: avg(u), stopped: avg(st), end: sim.metrics(), ms: performance.now() - t0 };
}

const KPIS = [
  ["avgSpeedKmh", "speed", "Avg speed", "km/h", 1],
  ["throughputPerMin", "flow", "Throughput", "veh/min", 1],
  ["longestQueueM", "queue", "Longest queue", "m", 0],
  ["co2RatePerMin", "co2", "CO2 rate", "kg/min", 2],
  ["avgTravelTimeS", "tt", "Travel time", "s", 0],
  ["unmetVehPerHour", "unmet", "Unmet demand", "veh/h", 0],
] as const;
type KpiKey = (typeof KPIS)[number][0];
type RunKey = (typeof KPIS)[number][1];

/** replicate()'s summary must be exactly what its per-run figures give, or the per-run mirror is not the same run. */
function checkMirror(id: string, rep: ReplicationResult, runs: RunOut[]): void {
  for (const [k, rk] of KPIS) {
    const xs = runs.map((r) => r[rk]);
    const m = mean(xs);
    const sd = Math.sqrt(variance(xs));
    const st = rep[k] as RepStat;
    if (Math.abs(m - st.mean) > 1e-9 * Math.max(1, Math.abs(m)) || Math.abs(sd - st.sd) > 1e-9 * Math.max(1, sd)) {
      throw new Error(`${id} ${k}: per-run mirror (${m}, ${sd}) differs from replicate() (${st.mean}, ${st.sd})`);
    }
  }
}

const sign = (x: number, dp: number) => `${x > 0 ? "+" : x < 0 ? "−" : "±"}${Math.abs(x).toFixed(dp)}`;
const csvCell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const writeCsv = (file: string, rows: unknown[][]) => fs.writeFileSync(path.join(HERE, file), rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n");

/* ── Stage A: reproduce the manuscript's three rows ────────────────────────── */

const MANUSCRIPT = [
  { row: "No closure", closed: OPEN, speed: [90.9, 0.6], flow: [59.1, 1.5], queue: [0, 0], co2: [33.17, 0.85], tt: 86, unmet: 14, s10: 5.5 },
  { row: "Outer lane closed (300 m)", closed: OUTER, speed: [86.2, 1.3], flow: [58.4, 1.2], queue: [2, 2], co2: [32.73, 1.45], tt: 90, unmet: 13, s10: 5.6 },
  { row: "Two lanes closed (300 m)", closed: TWO, speed: [53.2, 1.7], flow: [43.8, 1.8], queue: [380, 21], co2: [30.34, 0.5], tt: 93, unmet: 13, s10: 7.3 },
] as const;

function main(): void {
  const cv = loadCompareVerdict();
  const started = new Date();
  log(`Z3 worked example — ${started.toISOString()}`);
  log(`Node ${process.version}, ${os.cpus()[0]?.model.trim()} (${os.cpus().length} logical CPUs), ${os.platform()} ${os.release()}`);
  log(`Engine: ${path.join(SANDBOX, "simulation.ts")} (sha256 ${crypto.createHash("sha256").update(fs.readFileSync(path.join(SANDBOX, "simulation.ts"), "utf8").replace(/\r\n/g, "\n")).digest("hex").slice(0, 16)}…)`);
  log(`compareVerdict evaluated from ${cv.lines} (sha256 ${cv.sha256.slice(0, 16)}…)`);
  log(`Seeds (replicate(): 12345 + 7919 r): ${SEEDS.join(", ")}`);
  log(`t(0.975, 9) by this script's quantile function: ${tQuantile975(9).toFixed(4)} (engine table: 2.262)`);
  log("");

  log("Stage A — manuscript set-up (22 Oct 2026 script, verbatim) on the current engine");
  const repro: unknown[][] = [["row", "kpi", "manuscript_mean", "manuscript_ci95", "current_mean", "current_ci95", "current_sd", "n", "wall_s_10_runs_current", "wall_s_10_runs_manuscript"]];
  const reproRes: { row: string; r: ReplicationResult; ms: number }[] = [];
  for (const m of MANUSCRIPT) {
    const { result: r, ms } = confidenceRun(octCfg(), octIv(m.closed));
    reproRes.push({ row: m.row, r, ms });
    const pairs: [string, readonly [number, number] | number, RepStat][] = [
      ["avgSpeedKmh", m.speed, r.avgSpeedKmh], ["throughputPerMin", m.flow, r.throughputPerMin], ["longestQueueM", m.queue, r.longestQueueM],
      ["co2RatePerMin", m.co2, r.co2RatePerMin], ["avgTravelTimeS", m.tt, r.avgTravelTimeS], ["unmetVehPerHour", m.unmet, r.unmetVehPerHour],
    ];
    for (const [k, man, st] of pairs) {
      const [mm, mc] = typeof man === "number" ? [man, ""] : man;
      repro.push([m.row, k, mm, mc, st.mean.toFixed(4), st.ci95.toFixed(4), st.sd.toFixed(4), st.n, (ms / 1000).toFixed(2), m.s10]);
    }
    log(`  ${m.row.padEnd(26)} speed ${r.avgSpeedKmh.mean.toFixed(1)} ± ${r.avgSpeedKmh.ci95.toFixed(1)} (ms ${m.speed[0]} ± ${m.speed[1]})  flow ${r.throughputPerMin.mean.toFixed(1)} ± ${r.throughputPerMin.ci95.toFixed(1)} (ms ${m.flow[0]} ± ${m.flow[1]})  queue ${r.longestQueueM.mean.toFixed(0)} ± ${r.longestQueueM.ci95.toFixed(0)} (ms ${m.queue[0]} ± ${m.queue[1]})  CO2 ${r.co2RatePerMin.mean.toFixed(2)} ± ${r.co2RatePerMin.ci95.toFixed(2)} (ms ${m.co2[0]} ± ${m.co2[1]})  TT ${r.avgTravelTimeS.mean.toFixed(0)} (ms ${m.tt})  unmet ${r.unmetVehPerHour.mean.toFixed(0)} (ms ${m.unmet})  ${(ms / 1000).toFixed(1)} s (ms ${m.s10} s)`);
  }
  writeCsv("z3_reproduction.csv", repro);
  log("");

  /* ── Stage B ── */
  log("Stage B — manual responses to the incident, through the Confidence run's own call");
  type Res = { s: Scenario; rep: ReplicationResult; ms: number; runs: RunOut[] };
  const res: Record<string, Res> = {};
  for (const s of SCENARIOS) {
    const cfg = uiCfg(s.inflow);
    const iv = uiIv(s.closed, s.from, s.to, s.limit, s.zone);
    const { result: rep, ms } = confidenceRun(cfg, iv);
    const runs = SEEDS.map((seed) => runOne(cfg, uiIv(s.closed, s.from, s.to, s.limit, s.zone), seed));
    checkMirror(s.id, rep, runs);
    res[s.id] = { s, rep, ms, runs };
    log(`  ${s.id} ${s.name.padEnd(40)} 10 runs ${(ms / 1000).toFixed(2)} s; speed ${rep.avgSpeedKmh.mean.toFixed(1)} ± ${rep.avgSpeedKmh.ci95.toFixed(1)}, flow ${rep.throughputPerMin.mean.toFixed(1)} ± ${rep.throughputPerMin.ci95.toFixed(1)}, queue ${rep.longestQueueM.mean.toFixed(0)} ± ${rep.longestQueueM.ci95.toFixed(0)}, CO2 ${rep.co2RatePerMin.mean.toFixed(2)} ± ${rep.co2RatePerMin.ci95.toFixed(2)}, TT ${rep.avgTravelTimeS.mean.toFixed(0)} ± ${rep.avgTravelTimeS.ci95.toFixed(0)}, unmet ${rep.unmetVehPerHour.mean.toFixed(0)}`);
  }

  // The page's config vs the 22 Oct one on the three shared rows: secondaryIncidents, weather: null, empty ramps and
  // plazas and the inert default zone should change nothing when no incident object is on the road.
  const same = (a: ReplicationResult, b: ReplicationResult) => KPIS.every(([k]) => (a[k] as RepStat).mean === (b[k] as RepStat).mean && (a[k] as RepStat).sd === (b[k] as RepStat).sd);
  const uiVsOct = [["C0", 0], ["R6", 1], ["I0", 2]].map(([id, i]) => `${id}=${same(res[id as string].rep, reproRes[i as number].r) ? "identical" : "DIFFERENT"}`);
  log(`  Page config vs 22 Oct config on the shared rows: ${uiVsOct.join(", ")}`);
  log("");

  const I0 = res.I0;
  const C0 = res.C0;
  const kpiVals = (r: Res, rk: RunKey) => r.runs.map((x) => x[rk]);
  const verdictBaseOf = (r: Res): VerdictBase => ({ avgSpeedKmh: r.rep.avgSpeedKmh.mean, throughputPerMin: r.rep.throughputPerMin.mean, longestQueueM: r.rep.longestQueueM.mean, co2RatePerMin: r.rep.co2RatePerMin.mean });
  const verdictNowOf = (r: Res): VerdictNow => ({ speed: r.rep.avgSpeedKmh.mean, flow: r.rep.throughputPerMin.mean, queue: r.rep.longestQueueM.mean, co2: r.rep.co2RatePerMin.mean });

  const raw: unknown[][] = [[
    "scenario", "scenario_name", "run", "seed", "inflow_veh_h", "closed_lanes", "closure_from_m", "closure_to_m", "speed_limit_kmh", "zone_from_m", "zone_to_m",
    "avg_speed_kmh", "throughput_veh_min", "longest_queue_m", "co2_kg_min", "travel_time_s", "unmet_veh_h", "stopped_mean",
    "end_speed_kmh", "end_throughput_veh_min", "end_queue_m", "end_stopped", "end_unmet_veh_h", "run_wall_ms",
    "verdict_vs_I0_same_seed_tone", "verdict_vs_I0_same_seed_text",
    "rec_vs_clear_rule", "rec_vs_clear_tone", "rec_vs_incident_rule", "rec_vs_incident_tone", "rec_vs_incident_text",
  ]];
  const summary: unknown[][] = [["scenario", "scenario_name", "kpi", "unit", "mean", "sd", "ci95_student_t", "n", "diff_vs_I0", "diff_ci95_welch", "welch_df", "diff_lo", "diff_hi", "ci_excludes_zero", "wall_s_10_runs"]];
  const table: string[] = [];
  const recTable: string[] = [];
  const timing: string[] = [];

  table.push("| ID | Strategy | Set in the UI | Avg speed (km/h) | Throughput (veh/min) | Longest queue (m) | CO₂ (kg/min) | Travel time (s) | Unmet demand (veh/h) | Verdict votes S/F/Q/C → tone (vs I0) | Recommendation (rule, runs) |");
  table.push("|---|---|---|---|---|---|---|---|---|---|---|");
  recTable.push("| ID | Rule on the replicated means, baseline = clear road | Rule on the replicated means, baseline = incident | Per-run end-of-run rule tally, baseline = incident (10 runs) | Text (replicated means, baseline = incident for R*, clear road for C0/I0) |");
  recTable.push("|---|---|---|---|---|");
  timing.push("| ID | 10 runs, replicate() wall time (s) | Mean single run (s) | Max single run (s) |");
  timing.push("|---|---|---|---|");

  for (const s of SCENARIOS) {
    const r = res[s.id];
    // Verdict on the replicated means, the incident's as Before.
    const vb = verdictBaseOf(I0);
    const vn = verdictNowOf(r);
    const verdict = cv.fn(vb, vn);
    const vt = votes(vb, vn);
    const expectTone = vt.sum > 0 ? "good" : vt.sum < 0 ? "bad" : "flat";
    const anyVote = vt.speed !== 0 || vt.flow !== 0 || vt.queue !== 0 || vt.co2 !== 0;
    if ((anyVote ? expectTone : "flat") !== verdict.tone) throw new Error(`${s.id}: votes ${JSON.stringify(vt)} disagree with compareVerdict tone ${verdict.tone}`);

    // Recommendation on the replicated means (a Metrics object with the means put in), both baselines.
    const meanMetrics = (): Metrics => ({
      ...r.runs[0].end,
      warm: true,
      avgSpeedKmh: r.rep.avgSpeedKmh.mean,
      throughputPerMin: r.rep.throughputPerMin.mean,
      longestQueueM: r.rep.longestQueueM.mean,
      co2RatePerMin: r.rep.co2RatePerMin.mean,
      avgTravelTimeS: r.rep.avgTravelTimeS.mean,
      unmetVehPerHour: r.rep.unmetVehPerHour.mean,
      stoppedCount: Math.round(mean(r.runs.map((x) => x.stopped))),
    });
    const recClear = recommend(s, meanMetrics(), C0.rep.avgSpeedKmh.mean);
    const recInc = recommend(s, meanMetrics(), I0.rep.avgSpeedKmh.mean);
    const tally = new Map<string, number>();
    const perSeedTones = { good: 0, bad: 0, flat: 0 };

    r.runs.forEach((run, i) => {
      const recC = recommend(s, run.end, C0.runs[i].speed);
      const recI = recommend(s, run.end, I0.runs[i].speed);
      const key = `${ruleOf(recI.text)} [${recI.tone}]`;
      tally.set(key, (tally.get(key) ?? 0) + 1);
      const vs = cv.fn(
        { avgSpeedKmh: I0.runs[i].speed, throughputPerMin: I0.runs[i].flow, longestQueueM: I0.runs[i].queue, co2RatePerMin: I0.runs[i].co2 },
        { speed: run.speed, flow: run.flow, queue: run.queue, co2: run.co2 },
      );
      perSeedTones[vs.tone] += 1;
      raw.push([
        s.id, s.name, i + 1, run.seed, s.inflow, s.closed.map((c, k) => (c ? `L${k + 1}` : "")).filter(Boolean).join("+") || "none", s.from, s.to, s.limit ?? "", s.limit == null ? "" : s.zone[0], s.limit == null ? "" : s.zone[1],
        run.speed.toFixed(4), run.flow.toFixed(4), run.queue.toFixed(4), run.co2.toFixed(4), run.tt.toFixed(4), run.unmet.toFixed(4), run.stopped.toFixed(3),
        run.end.avgSpeedKmh.toFixed(4), run.end.throughputPerMin.toFixed(4), run.end.longestQueueM.toFixed(4), run.end.stoppedCount, run.end.unmetVehPerHour.toFixed(4), run.ms.toFixed(0),
        vs.tone, vs.text,
        ruleOf(recC.text), recC.tone, ruleOf(recI.text), recI.tone, recI.text,
      ]);
    });

    const cells: string[] = [];
    for (const [k, rk, , unit, dp] of KPIS) {
      const st = r.rep[k] as RepStat;
      const d = welch(kpiVals(r, rk), kpiVals(I0, rk));
      summary.push([s.id, s.name, k, unit, st.mean.toFixed(4), st.sd.toFixed(4), st.ci95.toFixed(4), st.n, d.diff.toFixed(4), d.half.toFixed(4), d.df == null ? "" : d.df.toFixed(2), d.lo.toFixed(4), d.hi.toFixed(4), s.id === "I0" ? "" : d.excludesZero, (r.ms / 1000).toFixed(2)]);
      const own = `${st.mean.toFixed(dp)} ± ${st.ci95.toFixed(dp)}`;
      cells.push(s.id === "I0" ? `**${own}**` : `${own}<br>Δ ${sign(d.diff, dp)} ± ${d.half.toFixed(dp)}${d.excludesZero ? "" : " (n.s.)"}`);
    }
    const v = (x: number) => (x > 0 ? "+1" : x < 0 ? "−1" : "0");
    const verdictCell = s.id === "I0" ? "— (this is Before)" : `${v(vt.speed)} / ${v(vt.flow)} / ${v(vt.queue)} / ${v(vt.co2)} → **${verdict.tone}**<br>per seed: ${perSeedTones.good} good, ${perSeedTones.bad} bad, ${perSeedTones.flat} flat`;
    const shown = s.id === "C0" || s.id === "I0" ? recClear : recInc;
    const topRule = [...tally.entries()].sort((a, b) => b[1] - a[1]);
    table.push(`| ${s.id} | ${s.name} | ${s.ui} | ${cells.join(" | ")} | ${verdictCell} | ${ruleOf(shown.text)} [${shown.tone}]; end-of-run ${topRule[0][1]}/10 ${topRule[0][0].split(" (")[0]} |`);
    recTable.push(`| ${s.id} | ${ruleOf(recClear.text)} [${recClear.tone}] | ${ruleOf(recInc.text)} [${recInc.tone}] | ${topRule.map(([k2, n]) => `${n}× ${k2}`).join("; ")} | ${shown.text.replace(/\|/g, "\\|")} |`);
    const single = r.runs.map((x) => x.ms / 1000);
    timing.push(`| ${s.id} | ${(r.ms / 1000).toFixed(2)} | ${mean(single).toFixed(2)} | ${Math.max(...single).toFixed(2)} |`);
    log(`  ${s.id} verdict vs I0: ${verdict.tone} — ${verdict.text}`);
    log(`     rec (means, base=clear): ${recClear.tone} — ${recClear.text}`);
    log(`     rec (means, base=I0):    ${recInc.tone} — ${recInc.text}`);
  }
  writeCsv("z3_runs_raw.csv", raw);
  writeCsv("z3_summary.csv", summary);

  const md = [
    `<!-- generated by z3_worked_example.ts on ${started.toISOString()}; do not edit by hand -->`,
    "",
    "### Worked example: manual responses to two lanes blocked over 300 m (10 runs × 300 s each, 95% CI)",
    "",
    "Each KPI cell: mean ± Student-t 95% half-width (the Confidence run's own interval); Δ = strategy − I0 with Welch 95% half-width; (n.s.) = the interval on Δ includes 0.",
    "",
    ...table,
    "",
    "### Recommendation (getRecommendation) per strategy",
    "",
    ...recTable,
    "",
    "### Run time (K11)",
    "",
    ...timing,
    "",
    `compareVerdict evaluated from ${cv.lines}, sha256 ${cv.sha256}. Seeds: ${SEEDS.join(", ")}. ${uiVsOct.join(", ")} (page config vs 22 Oct config).`,
    "",
  ].join("\n");
  fs.writeFileSync(path.join(HERE, "z3_tables.md"), md);
  log("");
  log(md);
  fs.writeFileSync(path.join(HERE, "z3_run_log.txt"), LOG.join("\n") + "\n");
}

main();
