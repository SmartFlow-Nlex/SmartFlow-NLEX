/**
 * Z3 diagnostic: where the two-lanes-closed queue stands, by lane, on a given engine version.
 *
 * The manuscript's two-lane row ([F,F,T,T] closed from 1,000 to 1,300 m) gave a 380 m queue on the October engine and
 * 215 m on the current one. The engine's own note on audit S1 (simulation.ts, "two lanes closed at the same point with
 * one of them at the edge of the road ([T,T,F,F], [F,F,T,T])") says the edge lane could not leave and "stood as a parked
 * column back to the entrance". This prints, for the same seeds, the standing queue in each lane and how long the
 * vehicles in the closed lanes upstream of the closure had been on the road, so the two engines can be compared.
 *
 *   cd Back-End
 *   ./node_modules/.bin/tsx ../smartflow_scripts/4_studies_audits/panel_revisions_2026-12/z3_worked_example/diag_two_lane_queue.ts <engineDir> <label>
 */
import path from "node:path";
import { pathToFileURL } from "node:url";

type V = { lane: number; x: number; v: number; role?: string; spawnTime: number };
type Sim = { time: number; vehicles: V[]; step(dt: number): void };

async function main(): Promise<void> {
  const [engineDir, label = "engine"] = process.argv.slice(2);
  if (!engineDir) throw new Error("usage: diag_two_lane_queue.ts <engineDir> <label>");
  const mod = (await import(pathToFileURL(path.resolve(engineDir, "simulation.ts")).href)) as {
    TrafficSim: new (cfg: object, iv: object) => Sim;
  };
  const L = 2000;
  const cfg = { length: L, laneCount: 4, inflowVehPerHour: 3620, warmupS: 60, classProfile: { 1: { share: 0.777 }, 2: { share: 0.139 }, 3: { share: 0.083 } } };
  const iv = { closedLanes: [false, false, true, true], closurePoint: 1000, closureEnd: 1300, incidents: [], speedLimitKmh: null, speedZone: [0, 0] };
  console.log("engine,seed,lane,queue_m_at_300s,stopped_upstream,oldest_age_s_upstream,vehicles_upstream");
  for (let r = 0; r < 3; r++) {
    const seed = 12345 + r * 7919; // replicate()'s seeds for runs 1-3
    const sim = new mod.TrafficSim({ ...cfg, seed }, { ...iv, closedLanes: [...iv.closedLanes], incidents: [] });
    for (let i = 0; i < 6000; i++) sim.step(0.05); // 300 s, as one replication
    for (let lane = 0; lane < 4; lane++) {
      const up = sim.vehicles.filter((v) => (v.role ?? "traffic") === "traffic" && v.lane === lane && v.x < 1000);
      // Same queue rule as metrics(): contiguous vehicles under 3 m/s, gaps under 25 m.
      const slow = up.filter((v) => v.v < 3).sort((a, b) => a.x - b.x);
      let best = 0;
      let start: number | null = null;
      let prev: number | null = null;
      for (const v of slow) {
        if (prev == null || v.x - prev < 25) {
          if (start == null) start = v.x;
          prev = v.x;
        } else {
          best = Math.max(best, prev - (start ?? prev));
          start = v.x;
          prev = v.x;
        }
      }
      if (start != null && prev != null) best = Math.max(best, prev - start);
      const stopped = up.filter((v) => v.v < 1).length;
      const oldest = up.length ? Math.max(...up.map((v) => sim.time - v.spawnTime)) : 0;
      console.log([label, seed, `L${lane + 1}`, best.toFixed(0), stopped, oldest.toFixed(0), up.length].join(","));
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
