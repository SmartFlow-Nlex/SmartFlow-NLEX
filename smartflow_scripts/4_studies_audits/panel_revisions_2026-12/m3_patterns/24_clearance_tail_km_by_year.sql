-- M3 / K9: the clearance tail per period, reproducing the Clearance Response Protocol (clearance-protocol.service.ts):
-- durations = site_cleared - event_start_date (accidents) or last deployment departure_time - event_encoded_date
-- (breakdowns), in minutes; <= 0 or NULL left out; > 1440 kept as censored at 1440. Kaplan-Meier S(t); quantile q =
-- first event time with S <= 1 - q; escalation chance = S(P80)/S(P50) with Greenwood's log-scale 95% interval;
-- open_at_check = durations > P50; mean = restricted mean (area under the curve to the last event time); RAG vs
-- 30/45 min (accidents) and 10/18 min (breakdowns, indicative). Severity: injury = injured > 0 AND fatality = 0.
-- NOTE: S(P80)/S(P50) is about 0.20/0.50 = 40% by construction, so the chance itself cannot show persistence; the
-- check time (P50), P80 and the mean are the figures to compare across years.
WITH periods(period, lo, hi) AS (VALUES
  ('2022', DATE '2022-01-01', DATE '2022-12-31'), ('2023', DATE '2023-01-01', DATE '2023-12-31'),
  ('2024', DATE '2024-01-01', DATE '2024-12-31'), ('2025', DATE '2025-01-01', DATE '2025-12-31'),
  ('2026p', DATE '2026-01-01', DATE '2026-05-24'), ('L12', DATE '2025-05-25', DATE '2026-05-24'),
  ('all', DATE '2022-01-01', DATE '2026-05-24')),
raw AS (
  SELECT p.period, 'injury accidents' AS grp, EXTRACT(EPOCH FROM (e.site_cleared - e.event_start_date)) / 60.0 AS m
  FROM silver.nlex_accident_events_clean e JOIN periods p ON e.event_start_date::date BETWEEN p.lo AND p.hi
  WHERE e.number_of_injured > 0 AND e.number_of_fatality = 0
  UNION ALL
  SELECT p.period, 'all accidents', EXTRACT(EPOCH FROM (e.site_cleared - e.event_start_date)) / 60.0
  FROM silver.nlex_accident_events_clean e JOIN periods p ON e.event_start_date::date BETWEEN p.lo AND p.hi
  UNION ALL
  SELECT x.period, 'breakdowns', EXTRACT(EPOCH FROM (x.last_dep - x.event_encoded_date)) / 60.0
  FROM (SELECT p.period, b.event_number, b.event_encoded_date, MAX(NULLIF(d->>'departure_time', '')::timestamp) AS last_dep
        FROM silver.nlex_breakdown_events_clean b JOIN periods p ON b.event_encoded_date::date BETWEEN p.lo AND p.hi,
             jsonb_array_elements(b.deployments) d
        WHERE b.deployments IS NOT NULL AND d->>'departure_time' IS NOT NULL AND d->>'departure_time' <> ''
        GROUP BY p.period, b.event_number, b.event_encoded_date) x),
obs AS (SELECT period, grp, LEAST(m, 1440) AS t, (m > 1440) AS censored FROM raw WHERE m IS NOT NULL AND m > 0),
n0 AS (SELECT period, grp, COUNT(*) AS n, COUNT(*) FILTER (WHERE censored) AS n_cens FROM obs GROUP BY 1, 2),
tg AS (SELECT period, grp, t, COUNT(*) AS cnt, COUNT(*) FILTER (WHERE NOT censored) AS d FROM obs GROUP BY 1, 2, 3),
tg2 AS (  -- risk set n(t) = everyone with duration >= t
  SELECT tg.*, n0.n - COALESCE(SUM(tg.cnt) OVER (PARTITION BY tg.period, tg.grp ORDER BY tg.t ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS at_risk
  FROM tg JOIN n0 USING (period, grp)),
km AS (  -- product-limit estimate at each time with at least one clearance
  SELECT e.*, exp(SUM(ln(GREATEST(1 - e.d::float8 / e.at_risk, 1e-300))) OVER (PARTITION BY e.period, e.grp ORDER BY e.t)) AS s
  FROM tg2 e WHERE e.d > 0),
q AS (
  SELECT period, grp,
         MIN(t) FILTER (WHERE s <= 0.5 + 1e-12) AS p50, MIN(t) FILTER (WHERE s <= 0.2 + 1e-12) AS p80,
         MIN(t) FILTER (WHERE s <= 0.05 + 1e-12) AS p95, MAX(t) AS t_last
  FROM km GROUP BY 1, 2),
cond AS (
  SELECT q.period, q.grp,
         MAX(k.s) FILTER (WHERE k.t = q.p80) / MAX(k.s) FILTER (WHERE k.t = q.p50) AS chance,
         SUM(k.d::float8 / (k.at_risk * (k.at_risk - k.d))) FILTER (WHERE k.t > q.p50 AND k.t <= q.p80 AND k.at_risk > k.d) AS gw_var
  FROM q JOIN km k USING (period, grp) GROUP BY 1, 2),
oth AS (
  SELECT q.period, q.grp, SUM(g.cnt) FILTER (WHERE g.t > q.p50) AS open_at_check,
         SUM(g.cnt * LEAST(g.t, q.t_last)) / SUM(g.cnt) AS rmst
  FROM q JOIN tg g USING (period, grp) GROUP BY 1, 2)
SELECT c.grp AS incident_group, c.period, p.lo::text AS period_from, p.hi::text AS period_to,
  n0.n AS clearances_measured, n0.n_cens AS censored_at_1440,
  ROUND(q.p50::numeric, 1) AS check_at_p50_min, ROUND(q.p80::numeric, 1) AS p80_min, ROUND(q.p95::numeric, 1) AS p95_min,
  o.open_at_check, ROUND((c.chance * 100)::numeric, 1) AS chance_past_p80_pct,
  ROUND((c.chance * exp(-1.96 * sqrt(c.gw_var)) * 100)::numeric, 1) AS chance_lo95_pct,
  ROUND((LEAST(1, c.chance * exp(1.96 * sqrt(c.gw_var))) * 100)::numeric, 1) AS chance_hi95_pct,
  ROUND(o.rmst::numeric, 1) AS mean_clearance_rmst_min,
  CASE WHEN c.grp = 'breakdowns' THEN (CASE WHEN o.rmst <= 10 THEN 'green' WHEN o.rmst <= 18 THEN 'amber' ELSE 'red' END)
       ELSE (CASE WHEN o.rmst <= 30 THEN 'green' WHEN o.rmst <= 45 THEN 'amber' ELSE 'red' END) END AS rag
FROM cond c JOIN q USING (period, grp) JOIN oth o USING (period, grp) JOIN n0 USING (period, grp) JOIN periods p USING (period)
ORDER BY c.grp DESC, p.lo, p.hi
