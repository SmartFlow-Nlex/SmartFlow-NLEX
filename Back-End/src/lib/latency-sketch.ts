/**
 * Response-time percentiles that can be added up hour by hour (system availability, panel revision M1, Dec 2026).
 *
 * A p95 cannot be averaged: the p95 of a week is not the mean of its hourly p95s. So each hour keeps its response
 * times as counts in logarithmic buckets, the method of DDSketch (Masson, Rim and Lee, VLDB 2019): bucket i holds the
 * times in (GAMMA^(i-1), GAMMA^i] ms, and a bucket is reported as 2·GAMMA^i / (GAMMA + 1), which is within ALPHA (2%)
 * of every time in it. Two hours, or thirty days of hours, merge by adding their counts, and a percentile read from
 * the merged counts carries the same 2% bound. Stored sparse as {"bucket": count}: a busy hour uses a few dozen keys.
 */

/** Relative accuracy of every percentile read from a sketch. */
export const ALPHA = 0.02;
const GAMMA = (1 + ALPHA) / (1 - ALPHA);
const LOG_GAMMA = Math.log(GAMMA);
/** Times at or under 1 ms share bucket 0; nothing above 10 minutes is told apart (the client gives up at 125 s). */
const MAX_BUCKET = Math.ceil(Math.log(600_000) / LOG_GAMMA);

export type Sketch = Record<string, number>;

export function bucketOf(ms: number): number {
  if (!Number.isFinite(ms) || ms <= 1) return 0;
  return Math.min(MAX_BUCKET, Math.ceil(Math.log(ms) / LOG_GAMMA));
}

/** The value a bucket stands for, within ALPHA of anything in it. */
export function valueOf(bucket: number): number {
  return bucket <= 0 ? 1 : (2 * Math.pow(GAMMA, bucket)) / (GAMMA + 1);
}

export function add(sketch: Sketch, ms: number): void {
  const k = String(bucketOf(ms));
  sketch[k] = (sketch[k] ?? 0) + 1;
}

export function merge(into: Sketch, from: Sketch | null | undefined): Sketch {
  if (!from) return into;
  for (const [k, n] of Object.entries(from)) {
    const c = Number(n);
    if (/^\d+$/.test(k) && Number.isFinite(c) && c > 0) into[k] = (into[k] ?? 0) + c;
  }
  return into;
}

export function count(sketch: Sketch): number {
  return Object.values(sketch).reduce((t, n) => t + n, 0);
}

/** The q-quantile (0..1) by nearest rank, or null for an empty sketch. Rounded to 0.1 ms. */
export function quantile(sketch: Sketch, q: number): number | null {
  const buckets = Object.entries(sketch).map(([k, n]) => [Number(k), n] as const).sort((a, b) => a[0] - b[0]);
  const total = buckets.reduce((t, [, n]) => t + n, 0);
  if (total === 0) return null;
  const rank = Math.max(1, Math.ceil(q * total));
  let seen = 0;
  for (const [b, n] of buckets) {
    seen += n;
    if (seen >= rank) return Math.round(valueOf(b) * 10) / 10;
  }
  return Math.round(valueOf(buckets[buckets.length - 1][0]) * 10) / 10;
}
