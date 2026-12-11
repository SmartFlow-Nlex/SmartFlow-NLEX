-- M3: crash causes per period (Top Accident Causes card, incident.service.ts accidentCauses: sub_cause, main_cause of
-- silver.nlex_accident_events_clean, rows with sub_cause NOT NULL). Also the tire share of breakdowns
-- (breakdownCauses: sub_cause of silver.nlex_breakdown_events_clean; tire = 'Flat Tire' + 'Blown Tire', as on p. 319).
-- miscalc_braking_pct uses every crash with a cause; miscalc_braking_top12_pct uses the card's top-12 causes as the
-- denominator, which is how Table 4.2.5 / p. 319 got 78.1% (3,860 of 4,943).
WITH periods(period, lo, hi) AS (VALUES
  ('2022', DATE '2022-01-01', DATE '2022-12-31'), ('2023', DATE '2023-01-01', DATE '2023-12-31'),
  ('2024', DATE '2024-01-01', DATE '2024-12-31'), ('2025', DATE '2025-01-01', DATE '2025-12-31'),
  ('2026p', DATE '2026-01-01', DATE '2026-05-24'), ('L12', DATE '2025-05-25', DATE '2026-05-24')),
a AS (SELECT p.period, e.sub_cause, e.main_cause FROM silver.nlex_accident_events_clean e JOIN periods p ON e.event_start_date::date BETWEEN p.lo AND p.hi),
top12 AS (SELECT period, sub_cause, n FROM (SELECT period, sub_cause, COUNT(*) AS n, ROW_NUMBER() OVER (PARTITION BY period ORDER BY COUNT(*) DESC) AS rn
          FROM a WHERE sub_cause IS NOT NULL GROUP BY 1, 2) x WHERE rn <= 12),
b AS (SELECT p.period, e.sub_cause FROM silver.nlex_breakdown_events_clean e JOIN periods p ON e.event_encoded_date::date BETWEEN p.lo AND p.hi)
SELECT p.period, p.lo::text AS period_from, p.hi::text AS period_to,
  (SELECT COUNT(*) FROM a WHERE a.period = p.period) AS crashes,
  (SELECT COUNT(*) FROM a WHERE a.period = p.period AND sub_cause IS NOT NULL) AS crashes_with_cause,
  (SELECT ROUND(100.0 * COUNT(*) FILTER (WHERE sub_cause IN ('Miscalculation', 'Insufficient Braking Distance')) / NULLIF(COUNT(*), 0), 1)
     FROM a WHERE a.period = p.period AND sub_cause IS NOT NULL) AS miscalc_braking_pct,
  (SELECT ROUND(100.0 * SUM(n) FILTER (WHERE sub_cause IN ('Miscalculation', 'Insufficient Braking Distance')) / SUM(n), 1)
     FROM top12 WHERE top12.period = p.period) AS miscalc_braking_top12_pct,
  (SELECT ROUND(100.0 * COUNT(*) FILTER (WHERE main_cause = 'Human Error') / NULLIF(COUNT(*), 0), 1)
     FROM a WHERE a.period = p.period AND sub_cause IS NOT NULL) AS human_error_pct,
  (SELECT COUNT(*) FROM b WHERE b.period = p.period) AS breakdowns,
  (SELECT ROUND(100.0 * COUNT(*) FILTER (WHERE sub_cause IN ('Flat Tire', 'Blown Tire')) / NULLIF(COUNT(*), 0), 1) FROM b WHERE b.period = p.period) AS tire_share_of_breakdowns_pct
FROM periods p ORDER BY p.lo, p.hi
