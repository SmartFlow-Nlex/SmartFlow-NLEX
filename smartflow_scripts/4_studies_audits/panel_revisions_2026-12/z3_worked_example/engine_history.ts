/**
 * Z3 — why the manuscript's worked example (Ch4 Tables 4.2.25 / 4.2.26) no longer reproduces exactly.
 *
 * Runs the manuscript's exact set-up (the script that produced it on 22 Oct 2026, recovered from the session log;
 * see RESULTS.md) through an engine given on the command line, so the same set-up can be run on each committed
 * version of simulation.ts and the change that moved the numbers located.
 *
 *   cd Back-End
 *   ./node_modules/.bin/tsx ../smartflow_scripts/4_studies_audits/panel_revisions_2026-12/z3_worked_example/engine_history.ts <engineDir> <label> [out.csv]
 *
 * <engineDir> holds simulation.ts + facilities.ts (materialised from git with `git show <commit>:<path>`; the
 * commands are in RESULTS.md). Pass the live folder Front-End-Dashboard/app/dashboard/scenario-sandbox for the
 * current engine. Nothing here touches the database or the app.
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [engineDir, label = "engine", outCsv] = process.argv.slice(2);
if (!engineDir) {
  console.error("usage: engine_history.ts <engineDir> <label> [out.csv]");
  process.exit(2);
}

type RepStat = { mean: number; sd: number; ci95: number; n: number };
type Rep = Record<"avgSpeedKmh" | "throughputPerMin" | "longestQueueM" | "co2RatePerMin" | "avgTravelTimeS" | "unmetVehPerHour", RepStat>;

async function main(): Promise<void> {
const mod = (await import(pathToFileURL(path.resolve(engineDir, "simulation.ts")).href)) as {
  replicateSync: (cfg: object, iv: object, opts: object) => Rep;
};

// The 22 Oct 2026 set-up, verbatim (only the shares are given, so CO2 factors are the engine defaults).
const L = 2000;
const lanes = 4;
const cfg = { length: L, laneCount: lanes, inflowVehPerHour: 3620, warmupS: 60, classProfile: { 1: { share: 0.777 }, 2: { share: 0.139 }, 3: { share: 0.083 } } };
const base = { closedLanes: [false, false, false, false], closurePoint: L * 0.5, closureEnd: L * 0.65, incidents: [], speedLimitKmh: null, speedZone: [0, 0] };
const rows: [string, boolean[]][] = [
  ["no_closure", [false, false, false, false]],
  ["outer_lane_closed_300m", [false, false, false, true]],
  ["two_lanes_closed_300m", [false, false, true, true]],
];

const out: string[] = ["engine,scenario,kpi,mean,sd,ci95,n,wall_ms"];
for (const [name, closed] of rows) {
  const t0 = performance.now();
  const r = mod.replicateSync(cfg, { ...base, closedLanes: closed }, { runs: 10, secondsPerRun: 300 });
  const ms = performance.now() - t0;
  const k = ["avgSpeedKmh", "throughputPerMin", "longestQueueM", "co2RatePerMin", "avgTravelTimeS", "unmetVehPerHour"] as const;
  for (const kpi of k) out.push([label, name, kpi, r[kpi].mean, r[kpi].sd, r[kpi].ci95, r[kpi].n, ms.toFixed(0)].join(","));
  console.log(
    `${label} ${name.padEnd(24)} speed ${r.avgSpeedKmh.mean.toFixed(1)}±${r.avgSpeedKmh.ci95.toFixed(1)}  flow ${r.throughputPerMin.mean.toFixed(1)}±${r.throughputPerMin.ci95.toFixed(1)}  queue ${r.longestQueueM.mean.toFixed(0)}±${r.longestQueueM.ci95.toFixed(0)}  co2 ${r.co2RatePerMin.mean.toFixed(2)}±${r.co2RatePerMin.ci95.toFixed(2)}  tt ${r.avgTravelTimeS.mean.toFixed(0)}  unmet ${r.unmetVehPerHour.mean.toFixed(0)}  (${(ms / 1000).toFixed(1)} s)`,
  );
}
if (outCsv) fs.writeFileSync(outCsv, out.join("\n") + "\n");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
