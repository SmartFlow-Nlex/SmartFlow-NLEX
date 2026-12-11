/* Panel revision M1 (Dec 2026)  System availability: response-time percentiles
 * src/lib/latency-sketch.ts: hourly latency histograms that add up across hours (DDSketch-style log buckets), so a
 * week's p95 is read from the merged counts, never averaged from hourly p95s.
 * src/validators/audit-log.validator.ts: AvailabilityQuerySchema (days=7|30). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { add, merge, quantile, count, valueOf, bucketOf, ALPHA, type Sketch } from "../../src/lib/latency-sketch.js";
import { AvailabilityQuerySchema } from "../../src/validators/audit-log.validator.js";

const exact = (xs: number[], q: number) => [...xs].sort((a, b) => a - b)[Math.max(1, Math.ceil(q * xs.length)) - 1];

test("M1-a: every bucket stands within ALPHA of the times in it", () => {
  for (const ms of [1.5, 3, 12, 87, 240, 999, 4_321, 61_000]) {
    const v = valueOf(bucketOf(ms));
    assert.ok(Math.abs(v - ms) / ms <= ALPHA + 1e-9, `${ms} ms read as ${v}`);
  }
});

test("M1-b: percentiles of merged hours match the exact percentiles of all requests within ALPHA", () => {
  const hourA: number[] = Array.from({ length: 900 }, (_, i) => 20 + (i % 90));
  const hourB: number[] = Array.from({ length: 100 }, (_, i) => 2_000 + i * 30);
  const a: Sketch = {};
  const b: Sketch = {};
  hourA.forEach((x) => add(a, x));
  hourB.forEach((x) => add(b, x));
  const week = merge(merge({}, a), b);
  assert.equal(count(week), 1000);
  const all = [...hourA, ...hourB];
  for (const q of [0.5, 0.95, 0.99]) {
    const got = quantile(week, q)!;
    const want = exact(all, q);
    assert.ok(Math.abs(got - want) / want <= ALPHA + 0.001, `p${q * 100}: ${got} vs ${want}`);
  }
  // Averaging the two hourly p95s (~105 ms and ~4,820 ms) would say ~2,460 ms; the p95 of the 1,000 requests is 3,470 ms.
  assert.ok(Math.abs(quantile(week, 0.95)! - 3_470) / 3_470 <= ALPHA + 0.001);
});

test("M1-c: empty and odd input", () => {
  assert.equal(quantile({}, 0.5), null);
  const s: Sketch = {};
  add(s, 0);
  add(s, Number.NaN);
  assert.equal(count(s), 2);
  assert.equal(quantile(s, 0.99), 1);
  assert.deepEqual(merge({}, { "3": 2, x: 5, "4": -1 } as Sketch), { "3": 2 }, "junk keys and counts from a stored row are ignored");
});

test("M1-d: the availability window is 7 or 30 days", () => {
  assert.deepEqual(AvailabilityQuerySchema.parse({}), { days: 7 });
  assert.deepEqual(AvailabilityQuerySchema.parse({ days: "30", env: "production" }), { days: 30, env: "production" });
  assert.equal(AvailabilityQuerySchema.safeParse({ days: "90" }).success, false);
  assert.equal(AvailabilityQuerySchema.safeParse({ env: "staging" }).success, false);
});
