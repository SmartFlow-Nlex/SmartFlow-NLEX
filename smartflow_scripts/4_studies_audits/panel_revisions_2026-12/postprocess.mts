// Adds exact Poisson 95% intervals, chi-square tests and the C2 exposure sensitivity to the query results, with the
// same functions the dashboard endpoints use (Back-End/src/lib/stats-exact.ts). Reads only the CSVs the queries wrote.
// Usage (from Back-End): node_modules/.bin/tsx ../smartflow_scripts/4_studies_audits/panel_revisions_2026-12/postprocess.mts
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { poissonExactCi, chiSquareIndependence } from "../../../Back-End/src/lib/stats-exact.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const p = (rel: string) => path.join(here, rel);

function readCsv(rel: string): Record<string, string>[] {
  const text = fs.readFileSync(p(rel), "utf8").trim();
  const lines: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cur); cur = ""; }
    else if (ch === "\n") { row.push(cur); lines.push(row); row = []; cur = ""; }
    else if (ch !== "\r") cur += ch;
  }
  row.push(cur);
  lines.push(row);
  const [head, ...body] = lines;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}
function writeCsv(rel: string, rows: Record<string, unknown>[]): void {
  const cols = Object.keys(rows[0]);
  const esc = (v: unknown) => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  fs.writeFileSync(p(rel), [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n") + "\n");
  console.log("wrote", rel, rows.length, "rows");
}
const n = (s: string | undefined) => (s == null || s === "" ? NaN : Number(s));
const r3 = (x: number) => (Number.isFinite(x) ? Math.round(x * 1000) / 1000 : "");
const TYPES = ["rearend", "sideswipe", "multiple", "selfaccident", "plazaequipment", "other"];

// ── C2: rates with intervals, and per-type rates ────────────────────────────
const c2 = readCsv("c2_exposure_rates/10_exposure_rates.csv");
writeCsv("c2_exposure_rates/30_exposure_rates_with_ci.csv", c2.map((r) => {
  const k = n(r.crashes);
  const e = n(r.vehicle_km);
  const [lo, hi] = poissonExactCi(k);
  const per = e > 0 ? 1e8 / e : NaN;
  const out: Record<string, unknown> = {
    level: r.level, bin: r.bin, section: r.section, direction: r.direction,
    length_km: r.length_km, vehicle_km: r.vehicle_km, vehicle_km_per_day: e > 0 ? Math.round(e / 1605) : "",
    exposure_usable: r.exposure_usable, stretches_left_out: r.stretches_left_out, crashes_left_out: r.crashes_left_out, crashes: k,
    rate_per_100m_vkm: r.level === "bin" && r.exposure_usable !== "true" ? "" : r3(k * per),
    ci95_lo: r.level === "bin" && r.exposure_usable !== "true" ? "" : r3(lo * per),
    ci95_hi: r.level === "bin" && r.exposure_usable !== "true" ? "" : r3(hi * per),
    ramps: r.ramps, ramps_per_km: r3(n(r.ramps) / n(r.length_km)),
    crashes_per_km: r3(k / n(r.length_km)),
  };
  for (const t of TYPES) {
    out[`share_${t}_pct`] = r3((100 * n(r[`type_${t}`])) / k);
    out[`rate_${t}_per_100m_vkm`] = r3(n(r[`type_${t}`]) * per);
  }
  out.share_injury_or_fatal_pct = r3((100 * (n(r.sev_injury) + n(r.sev_fatal))) / k);
  out.fatal = r.sev_fatal;
  out.share_toll_plaza_location_pct = r3((100 * n(r.loc_toll_plaza)) / k);
  out.share_night_pct = r3((100 * n(r.night)) / k);
  out.share_peak_pct = r3((100 * n(r.peak)) / k);
  return out;
}));

// Type-mix and severity-mix tests across the three sections (both directions).
const sec = c2.filter((r) => r.level === "section" && r.direction === "Both");
const order = ["South", "Middle", "North"];
sec.sort((a, b) => order.indexOf(a.section) - order.indexOf(b.section));
const typeTest = chiSquareIndependence(sec.map((r) => TYPES.map((t) => n(r[`type_${t}`]))));
const sevTest = chiSquareIndependence(sec.map((r) => [n(r.sev_pdo), n(r.sev_injury), n(r.sev_fatal)]));
writeCsv("c2_exposure_rates/31_section_mix_tests.csv", [
  { test: "type mix x section (South/Middle/North, both directions)", ...typeTest },
  { test: "severity mix x section (South/Middle/North, both directions)", ...sevTest },
]);

// ── C2 sensitivity: section rates under three southbound exposure estimates ──
// primary: SB pinned to the Bocaue Barrier count (as served); unanchored: SB plain running sum; symmetric: SB = NB.
const flow = readCsv("c2_exposure_rates/12_flow_check.csv").filter((r) => r.kind === "piece");
// Only the stretches the section totals use (exposure_usable), so crashes and vehicle-km cover the same road.
const bins = c2.filter((r) => r.level === "bin" && r.direction === "Both" && r.exposure_usable === "true");
// Bin edges (measured km) are not in the rates CSV; rebuild them from the same builder.
const { kmMeasured } = await import("../../../Back-End/src/lib/km-post.ts");
const binEdges = bins.map((b) => {
  const bin = n(b.bin);
  const next = Math.min(Math.floor(bin / 5) * 5 + 5, 87);
  return { bin, section: b.section, lo: kmMeasured(bin), hi: kmMeasured(next) };
});
const vkmFor = (d: "NB" | "SB", col: "vehicles" | "vehicles_unanchored", lo: number, hi: number) =>
  flow.filter((f) => f.direction === d).reduce((s, f) => {
    const ov = Math.max(0, Math.min(n(f.km_to), hi) - Math.max(n(f.km_from), lo));
    return s + Math.max(0, n(f[col])) * ov;
  }, 0);
const crashesOf = (section: string, d: string) =>
  n(c2.find((r) => r.level === "section" && r.section === section && r.direction === d)?.crashes);
const sens: Record<string, unknown>[] = [];
for (const section of order) {
  const edges = binEdges.filter((b) => b.section === section);
  const nb = edges.reduce((s, b) => s + vkmFor("NB", "vehicles", b.lo, b.hi), 0);
  const variants: Record<string, number> = {
    sb_barrier_anchored: edges.reduce((s, b) => s + vkmFor("SB", "vehicles", b.lo, b.hi), 0),
    sb_unanchored: edges.reduce((s, b) => s + vkmFor("SB", "vehicles_unanchored", b.lo, b.hi), 0),
    sb_equals_nb: nb,
  };
  for (const [variant, sb] of Object.entries(variants)) {
    for (const [d, e] of [["NB", nb], ["SB", sb], ["Both", nb + sb]] as const) {
      const k = crashesOf(section, d);
      const [lo, hi] = poissonExactCi(k);
      sens.push({ section, variant, direction: d, crashes: k, vehicle_km: Math.round(e),
        rate_per_100m_vkm: r3((k * 1e8) / e), ci95_lo: r3((lo * 1e8) / e), ci95_hi: r3((hi * 1e8) / e) });
    }
  }
}
writeCsv("c2_exposure_rates/32_sensitivity_sb_exposure.csv", sens);

// ── C3: rates with intervals, the free-flow split, and mix tests ─────────────
const c3 = readCsv("c3_traffic_state/10_traffic_state.csv");
type Agg = { hours: number; crashes: number; types: number[]; sev: number[]; nb: number; sb: number };
const add = (a: Agg, r: Record<string, string>): Agg => ({
  hours: a.hours + n(r.exposure_hours), crashes: a.crashes + n(r.crashes),
  types: a.types.map((v, i) => v + n(r[`type_${TYPES[i]}`])),
  sev: [a.sev[0] + n(r.sev_pdo), a.sev[1] + n(r.sev_injury), a.sev[2] + n(r.sev_fatal)],
  nb: a.nb + n(r.nb), sb: a.sb + n(r.sb),
});
const zero = (): Agg => ({ hours: 0, crashes: 0, types: TYPES.map(() => 0), sev: [0, 0, 0], nb: 0, sb: 0 });
const groups: Record<string, string[]> = {
  congested: ["congested"], slow: ["slow"], free_flow: ["freeJam", "noJam"],
  free_flow_jam_20plus: ["freeJam"], free_flow_no_jam: ["noJam"],
};
const c3rows: Record<string, unknown>[] = [];
const tests: Record<string, unknown>[] = [];
for (const period of ["all", "day", "night"]) {
  const inP = c3.filter((r) => period === "all" || r.period === period);
  const aggs: Record<string, Agg> = {};
  for (const [g, sts] of Object.entries(groups)) aggs[g] = inP.filter((r) => sts.includes(r.state)).reduce(add, zero());
  for (const [g, a] of Object.entries(aggs)) {
    const [lo, hi] = poissonExactCi(a.crashes);
    const row: Record<string, unknown> = {
      period, state: g, exposure_exit_hours: a.hours, crashes: a.crashes, nb: a.nb, sb: a.sb,
      rate_per_1000_exit_hours: r3((1000 * a.crashes) / a.hours),
      ci95_lo: r3((1000 * lo) / a.hours), ci95_hi: r3((1000 * hi) / a.hours),
    };
    TYPES.forEach((t, i) => { row[`share_${t}_pct`] = r3((100 * a.types[i]) / a.crashes); row[`n_${t}`] = a.types[i]; });
    row.share_pdo_pct = r3((100 * a.sev[0]) / a.crashes);
    row.share_injury_pct = r3((100 * a.sev[1]) / a.crashes);
    row.share_fatal_pct = r3((100 * a.sev[2]) / a.crashes);
    row.n_injury = a.sev[1];
    row.n_fatal = a.sev[2];
    c3rows.push(row);
  }
  for (const [name, gs] of [["3 states", ["congested", "slow", "free_flow"]], ["4 states (free-flow split)", ["congested", "slow", "free_flow_jam_20plus", "free_flow_no_jam"]]] as const) {
    tests.push({ period, states: name, test: "type mix", ...chiSquareIndependence(gs.map((g) => aggs[g].types)) });
    tests.push({ period, states: name, test: "severity mix (PDO/injury/fatal)", ...chiSquareIndependence(gs.map((g) => aggs[g].sev)) });
  }
}
writeCsv("c3_traffic_state/30_traffic_state_with_ci.csv", c3rows);
writeCsv("c3_traffic_state/31_mix_tests.csv", tests);
