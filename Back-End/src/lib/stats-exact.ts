/* Exact small-sample statistics for count data: the Garwood (exact Poisson) interval for a count and the
 * chi-square test of a contingency table. No dependency: both reduce to the regularized incomplete gamma
 * function, computed here the standard way (series below a+1, continued fraction above; Numerical Recipes 6.2).
 *
 * Used by the incident exposure studies (incident-exposure.service.ts), where a crash count k over a fixed
 * exposure E gives a rate k / E whose 95% interval is [lower(k) / E, upper(k) / E]. The exposure is treated as
 * known; its own uncertainty is not in the interval, and the card says so. */

const LANCZOS = [
  676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905,
  -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
];

/** ln Γ(x) for x > 0 (Lanczos, g = 7, n = 9): about 15 significant digits. */
export function logGamma(x: number): number {
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
  const z = x - 1;
  let a = 0.99999999999980993;
  const t = z + 7.5;
  for (let i = 0; i < LANCZOS.length; i++) a += LANCZOS[i] / (z + i + 1);
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(a);
}

/** Regularized upper incomplete gamma Q(a, x) = Γ(a, x) / Γ(a), for a > 0, x >= 0. */
export function gammaQ(a: number, x: number): number {
  if (!(a > 0) || x < 0 || !Number.isFinite(x)) return Number.NaN;
  if (x === 0) return 1;
  const lnPre = -x + a * Math.log(x) - logGamma(a);
  if (x < a + 1) {
    // Series for P(a, x).
    let ap = a;
    let sum = 1 / a;
    let del = sum;
    for (let n = 0; n < 10_000; n++) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-15) break;
    }
    return Math.max(0, Math.min(1, 1 - sum * Math.exp(lnPre)));
  }
  // Continued fraction for Q(a, x) (modified Lentz).
  const tiny = 1e-300;
  let b = x + 1 - a;
  let c = 1 / tiny;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 10_000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < tiny) d = tiny;
    c = b + an / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-15) break;
  }
  return Math.max(0, Math.min(1, Math.exp(lnPre) * h));
}

/** P(X <= k) for X ~ Poisson(lambda): Q(k + 1, lambda). */
export function poissonCdf(k: number, lambda: number): number {
  if (k < 0) return 0;
  if (lambda <= 0) return 1;
  return gammaQ(Math.floor(k) + 1, lambda);
}

/** Bisection for an increasing function's root on [lo, hi]; 200 halvings is far below any displayed digit. */
function bisect(f: (x: number) => number, lo: number, hi: number): number {
  let a = lo;
  let b = hi;
  for (let i = 0; i < 200 && b - a > 1e-12 * Math.max(1, b); i++) {
    const mid = (a + b) / 2;
    if (f(mid) > 0) b = mid;
    else a = mid;
  }
  return (a + b) / 2;
}

/**
 * Exact (Garwood) two-sided interval for a Poisson mean given an observed count k:
 * lower solves P(X >= k | lower) = alpha / 2, upper solves P(X <= k | upper) = alpha / 2. Lower is 0 at k = 0.
 */
export function poissonExactCi(k: number, confidence = 0.95): [number, number] {
  const n = Math.max(0, Math.round(k));
  const tail = (1 - confidence) / 2;
  const lower = n === 0 ? 0 : bisect((lam) => 1 - poissonCdf(n - 1, lam) - tail, 0, n);
  const upper = bisect((lam) => tail - poissonCdf(n, lam), n, n + 20 + 10 * Math.sqrt(n + 1));
  return [lower, upper];
}

/** Survival function of the chi-square distribution: P(X >= x) with df degrees of freedom. */
export function chiSquareSf(x: number, df: number): number {
  if (!(df > 0)) return Number.NaN;
  if (x <= 0) return 1;
  return gammaQ(df / 2, x / 2);
}

export type ChiSquareResult = {
  statistic: number;
  df: number;
  pValue: number;
  /** Cells whose expected count is under 5, where the chi-square approximation is rough. */
  cellsExpectedUnder5: number;
  cells: number;
};

/**
 * Pearson chi-square test of independence on a rows x columns table of counts. Rows or columns that are all zero
 * are dropped first (they carry no information and would divide by zero). Null when fewer than 2 x 2 remain.
 */
export function chiSquareIndependence(table: number[][]): ChiSquareResult | null {
  const rowsKept = table.filter((r) => r.reduce((s, v) => s + v, 0) > 0);
  if (rowsKept.length < 2) return null;
  const nCols = Math.max(...rowsKept.map((r) => r.length));
  const colTotals = Array.from({ length: nCols }, (_, j) => rowsKept.reduce((s, r) => s + (r[j] ?? 0), 0));
  const keepCols = colTotals.map((t, j) => (t > 0 ? j : -1)).filter((j) => j >= 0);
  if (keepCols.length < 2) return null;
  const rows = rowsKept.map((r) => keepCols.map((j) => r[j] ?? 0));
  const rowTotals = rows.map((r) => r.reduce((s, v) => s + v, 0));
  const cols = keepCols.map((j) => colTotals[j]);
  const total = rowTotals.reduce((s, v) => s + v, 0);
  let statistic = 0;
  let under5 = 0;
  for (let i = 0; i < rows.length; i++) {
    for (let j = 0; j < cols.length; j++) {
      const expected = (rowTotals[i] * cols[j]) / total;
      if (expected < 5) under5++;
      statistic += (rows[i][j] - expected) ** 2 / expected;
    }
  }
  const df = (rows.length - 1) * (cols.length - 1);
  return { statistic, df, pValue: chiSquareSf(statistic, df), cellsExpectedUnder5: under5, cells: rows.length * cols.length };
}
