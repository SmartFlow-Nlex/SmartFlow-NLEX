// Usage (from Back-End): node_modules/.bin/tsx ../smartflow_scripts/4_studies_audits/panel_revisions_2026-12/m2_seasonal_peaks/check_payload.mts   (after running 15a-c through run_readonly.mts)
// Feeds the service's own query results (15a-c CSVs) through buildSeasonalPeaks and compares the payload with the
// study's SQL aggregates (03, 05, 09, 10). Prints every mismatch; silence means the endpoint reproduces the study.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
const svc = await import(new URL("../../../../Back-End/src/services/seasonal-peaks.service.ts", import.meta.url).href);
const dir = fileURLToPath(new URL(".", import.meta.url));
function csv(name: string): Record<string, string>[] {
  const lines = fs.readFileSync(dir + name, "utf8").trim().split("\n");
  const split = (l: string) => { const out: string[] = []; let cur = "", q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === "," && !q) { out.push(cur); cur = ""; } else cur += ch; } out.push(cur); return out; };
  const head = split(lines[0]);
  return lines.slice(1).map((l) => Object.fromEntries(split(l).map((v, i) => [head[i], v])));
}
const n = (s: string) => (s === "" ? null : Number(s));
const months = csv("15a_service_months.csv").map((r) => ({ year: +r.year, month: +r.month, days: +r.days, total: +r.total, avg_daily: +r.avg_daily, year_avg: +r.year_avg, year_days: +r.year_days, record_from: r.record_from, record_to: r.record_to }));
const peaks = csv("15b_service_peak_hours.csv").map((r) => ({ year: +r.year, grp: r.grp, dow: n(r.dow), hour: +r.hour, avg_v: +r.avg_v, days: +r.days }));
const days = csv("15c_service_window_days.csv").map((r) => ({ win: r.win, yr: +r.yr, ws: r.ws, we: r.we, d: r.d, phase: r.phase, offs: +r.offs, is_holiday: r.is_holiday === "true", v: +r.v, bv: +r.bv, nb: n(r.nb), bnb: n(r.bnb), sb: n(r.sb), bsb: n(r.bsb), high_share: n(r.high_share), bhigh: n(r.bhigh), bhn: +r.bhn, bn: +r.bn, jam_from: r.jam_from || null, jam_to: r.jam_to || null }));
const p = svc.buildSeasonalPeaks(months as never, peaks as never, days as never)!;
let bad = 0;
const eq = (what: string, a: unknown, b: unknown) => { if (String(a) !== String(b)) { bad++; console.log("MISMATCH", what, a, "vs", b); } };
for (const r of csv("03_month_year.csv")) {
  const m = p.months.find((x: any) => x.year === +r.year && x.month === +r.month);
  eq(`03 ${r.year}-${r.month} avg`, m?.avgDaily, r.avg_daily); eq(`03 ${r.year}-${r.month} rank`, m?.rankInYear, r.rank_in_year); eq(`03 ${r.year}-${r.month} idx`, m?.indexVsYear, r.index_vs_year);
}
for (const r of csv("05_month_pooled.csv")) {
  const m = p.pooledMonths.find((x: any) => x.month === +r.month);
  eq(`05 ${r.mon} idx`, m?.index, r.idx_2022_2025); eq(`05 ${r.mon} rank`, m?.rank, r.rank_2022_2025); eq(`05 ${r.mon} rank1`, m?.timesBusiest, r.times_rank1); eq(`05 ${r.mon} top3`, m?.timesTop3, r.times_top3);
}
const f = (x: number | null | undefined) => (x == null ? "" : String(x));
for (const r of csv("09_windows_by_year.csv")) {
  const s = p.holidays.byYear.find((x: any) => x.window === r.win && x.year === +r.yr && x.phase === r.phase);
  const k = `09 ${r.win} ${r.yr} ${r.phase}`;
  eq(k + " days", s?.days, r.days); eq(k + " windows", s?.windows, r.windows); eq(k + " avgE", s?.avgEntries, r.avg_entries); eq(k + " avgB", s?.avgBaseline, r.avg_baseline);
  eq(k + " pct", f(s?.pct), r.pct_vs_normal); eq(k + " nb", f(s?.nbPct), r.nb_pct); eq(k + " sb", f(s?.sbPct), r.sb_pct);
  eq(k + " jamDays", s?.jamDays, r.jam_days); eq(k + " hi", f(s?.congestedPct), r.high_share_pct); eq(k + " base", f(s?.congestedBasePct), r.base_high_share_pct); eq(k + " diff", f(s?.congestedDiffPts), r.high_diff_pts);
}
for (const r of csv("10_windows_pooled.csv")) {
  const s = p.holidays.pooled.find((x: any) => x.window === r.win && x.phase === r.phase);
  const k = `10 ${r.win} ${r.phase}`;
  eq(k + " pct", f(s?.pct), r.pct_vs_normal); eq(k + " above", s?.unitsAbove, r.years_above); eq(k + " n", s?.units, r.years_n);
  eq(k + " min", f(s?.minPct), r.min_year_pct); eq(k + " max", f(s?.maxPct), r.max_year_pct); eq(k + " nb", f(s?.nbPct), r.nb_pct); eq(k + " sb", f(s?.sbPct), r.sb_pct);
  eq(k + " diff", f(s?.congestedDiffPts), r.high_diff_pts);
}
console.log(`checked; mismatches: ${bad}`);
console.log(JSON.stringify({ method: p.method, years: p.years, pooledYears: p.pooledYears, peakHours: p.peakHours }, null, 1));
console.log("payload bytes:", JSON.stringify(p).length);
process.exit(0);
