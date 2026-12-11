-- M4 / K14 Secondary incident rate (Table 3.6.5 p. 169; rule p. 241): an accident within 2 km, either direction, of a
-- primary accident, from the primary's start until 30 min after it was cleared. Reproduces the label in
-- Back-End/incident_model_scripts/train_incident_severity_models.py label_secondary_incidents(): candidate b starts
-- strictly after a, at or before a.start + clearance_min + 30 min (clearance_min = silver site-cleared minutes, NULL
-- outside 0-1440 -> treated as 0, so the window is then 30 min), |b.km_value - a.km_value| <= 2 km (measured km).
-- Outputs, per period (accident start date):
--  followed_by_secondary_pct = accidents followed by >= 1 secondary / all accidents (the model's label, "had_secondary");
--  k14_literal_pct = accidents that fall inside an earlier accident's window (secondary) / accidents that do not (primary);
--  same-carriageway variant = the label with the same direction as well (sensitivity only; K14 says either direction).
WITH periods(period, lo, hi) AS (VALUES
  ('2022', DATE '2022-01-01', DATE '2022-12-31'), ('2023', DATE '2023-01-01', DATE '2023-12-31'),
  ('2024', DATE '2024-01-01', DATE '2024-12-31'), ('2025', DATE '2025-01-01', DATE '2025-12-31'),
  ('2026p', DATE '2026-01-01', DATE '2026-05-24'), ('L12', DATE '2025-05-25', DATE '2026-05-24'),
  ('all', DATE '2022-01-01', DATE '2026-05-24')),
acc AS (
  SELECT event_number, event_start_date AS t, event_start_date::date AS d, km_value AS km, direction,
         event_start_date + make_interval(mins => (COALESCE(clearance_min, 0) + 30)::int) + make_interval(secs => ((COALESCE(clearance_min, 0) + 30) - floor(COALESCE(clearance_min, 0) + 30)) * 60) AS win_end
  FROM silver.nlex_accident_events_clean WHERE event_start_date IS NOT NULL),
pairs AS (  -- b can only start on a's day or the next two (window <= 1,470 min), so join on the day first
  SELECT a.event_number AS a_id, b.event_number AS b_id, (a.direction = b.direction) AS same_dir
  FROM acc a JOIN generate_series(0, 2) o(k) ON true
  JOIN acc b ON b.d = a.d + o.k
  WHERE b.t > a.t AND b.t <= a.win_end AND abs(b.km - a.km) <= 2),
flags AS (
  SELECT a.event_number, a.d,
         EXISTS (SELECT 1 FROM pairs p WHERE p.a_id = a.event_number) AS had_secondary,
         EXISTS (SELECT 1 FROM pairs p WHERE p.a_id = a.event_number AND p.same_dir) AS had_secondary_same_dir,
         EXISTS (SELECT 1 FROM pairs p WHERE p.b_id = a.event_number) AS is_secondary
  FROM acc a)
SELECT p.period, p.lo::text AS period_from, p.hi::text AS period_to,
  COUNT(*) AS accidents,
  COUNT(*) FILTER (WHERE had_secondary) AS followed_by_secondary,
  ROUND(100.0 * COUNT(*) FILTER (WHERE had_secondary) / COUNT(*), 1) AS followed_by_secondary_pct,
  COUNT(*) FILTER (WHERE is_secondary) AS secondary_accidents,
  COUNT(*) FILTER (WHERE NOT is_secondary) AS primary_accidents,
  ROUND(100.0 * COUNT(*) FILTER (WHERE is_secondary) / NULLIF(COUNT(*) FILTER (WHERE NOT is_secondary), 0), 1) AS k14_literal_pct,
  ROUND(100.0 * COUNT(*) FILTER (WHERE had_secondary_same_dir) / COUNT(*), 1) AS followed_same_carriageway_pct
FROM flags f JOIN periods p ON f.d BETWEEN p.lo AND p.hi
GROUP BY p.period, p.lo, p.hi ORDER BY p.lo, p.hi
