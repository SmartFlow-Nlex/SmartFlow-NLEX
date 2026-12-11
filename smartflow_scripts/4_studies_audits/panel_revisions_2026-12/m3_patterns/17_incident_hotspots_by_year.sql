-- M3: incident hotspots per period (Hotspots by Km Segment card, incident.service.ts hotspot query): located incidents
-- (corridor_km NOT NULL) binned on the OFFICIAL km post (lib/km-post.ts kmPostSql of corridor_km + 12, reproduced below):
-- bin 0 = "South of Km 12", else GREATEST(FLOOR(post/5)*5, 12) -> Km 12-14, 15-19, 20-24, ...
-- Shares are of all located incidents in the period, as on the page.
WITH periods(period, lo, hi) AS (VALUES
  ('2022', DATE '2022-01-01', DATE '2022-12-31'), ('2023', DATE '2023-01-01', DATE '2023-12-31'),
  ('2024', DATE '2024-01-01', DATE '2024-12-31'), ('2025', DATE '2025-01-01', DATE '2025-12-31'),
  ('2026p', DATE '2026-01-01', DATE '2026-05-24'), ('L12', DATE '2025-05-25', DATE '2026-05-24')),
events AS (
  SELECT event_start_date::date AS d, corridor_km, 'accident' AS src FROM silver.nlex_accident_events_clean
  UNION ALL SELECT event_encoded_date::date, corridor_km, 'breakdown' FROM silver.nlex_breakdown_events_clean),
binned AS (
  SELECT p.period, e.src,
         (CASE WHEN (CASE WHEN (corridor_km + 12) <= 12 THEN 12 + ((corridor_km + 12) - 12) WHEN (corridor_km + 12) <= 13.63 THEN 12 + ((corridor_km + 12) - 12) / 1.63 * 1 WHEN (corridor_km + 12) <= 15.44 THEN 13 + ((corridor_km + 12) - 13.63) / 1.81 * 2 WHEN (corridor_km + 12) <= 20.21 THEN 15 + ((corridor_km + 12) - 15.44) / 4.77 * 5 WHEN (corridor_km + 12) <= 23.73 THEN 20 + ((corridor_km + 12) - 20.21) / 3.52 * 3 WHEN (corridor_km + 12) <= 26.05 THEN 23 + ((corridor_km + 12) - 23.73) / 2.32 * 3 WHEN (corridor_km + 12) <= 27.2 THEN 26 + ((corridor_km + 12) - 26.05) / 1.15 * 1 WHEN (corridor_km + 12) <= 27.82 THEN 27 + ((corridor_km + 12) - 27.2) / 0.62 * 0 WHEN (corridor_km + 12) <= 28.81 THEN 27 + ((corridor_km + 12) - 27.82) / 0.99 * 1 WHEN (corridor_km + 12) <= 32.69 THEN 28 + ((corridor_km + 12) - 28.81) / 3.88 * 4 WHEN (corridor_km + 12) <= 33.09 THEN 32 + ((corridor_km + 12) - 32.69) / 0.4 * 2 WHEN (corridor_km + 12) <= 38.55 THEN 34 + ((corridor_km + 12) - 33.09) / 5.46 * 4 WHEN (corridor_km + 12) <= 45.33 THEN 38 + ((corridor_km + 12) - 38.55) / 6.78 * 7 WHEN (corridor_km + 12) <= 56.91 THEN 45 + ((corridor_km + 12) - 45.33) / 11.58 * 11 WHEN (corridor_km + 12) <= 65.78 THEN 56 + ((corridor_km + 12) - 56.91) / 8.87 * 9 WHEN (corridor_km + 12) <= 72.78 THEN 65 + ((corridor_km + 12) - 65.78) / 7.0 * 7 WHEN (corridor_km + 12) <= 81.15 THEN 72 + ((corridor_km + 12) - 72.78) / 8.37 * 9 WHEN (corridor_km + 12) <= 83.05 THEN 81 + ((corridor_km + 12) - 81.15) / 1.9 * 2 WHEN (corridor_km + 12) <= 85.23 THEN 83 + ((corridor_km + 12) - 83.05) / 2.18 * 2 WHEN (corridor_km + 12) <= 88.25 THEN 85 + ((corridor_km + 12) - 85.23) / 3.02 * 2 ELSE 87 + ((corridor_km + 12) - 88.25) END) < 12 THEN 0 ELSE GREATEST(FLOOR((CASE WHEN (corridor_km + 12) <= 12 THEN 12 + ((corridor_km + 12) - 12) WHEN (corridor_km + 12) <= 13.63 THEN 12 + ((corridor_km + 12) - 12) / 1.63 * 1 WHEN (corridor_km + 12) <= 15.44 THEN 13 + ((corridor_km + 12) - 13.63) / 1.81 * 2 WHEN (corridor_km + 12) <= 20.21 THEN 15 + ((corridor_km + 12) - 15.44) / 4.77 * 5 WHEN (corridor_km + 12) <= 23.73 THEN 20 + ((corridor_km + 12) - 20.21) / 3.52 * 3 WHEN (corridor_km + 12) <= 26.05 THEN 23 + ((corridor_km + 12) - 23.73) / 2.32 * 3 WHEN (corridor_km + 12) <= 27.2 THEN 26 + ((corridor_km + 12) - 26.05) / 1.15 * 1 WHEN (corridor_km + 12) <= 27.82 THEN 27 + ((corridor_km + 12) - 27.2) / 0.62 * 0 WHEN (corridor_km + 12) <= 28.81 THEN 27 + ((corridor_km + 12) - 27.82) / 0.99 * 1 WHEN (corridor_km + 12) <= 32.69 THEN 28 + ((corridor_km + 12) - 28.81) / 3.88 * 4 WHEN (corridor_km + 12) <= 33.09 THEN 32 + ((corridor_km + 12) - 32.69) / 0.4 * 2 WHEN (corridor_km + 12) <= 38.55 THEN 34 + ((corridor_km + 12) - 33.09) / 5.46 * 4 WHEN (corridor_km + 12) <= 45.33 THEN 38 + ((corridor_km + 12) - 38.55) / 6.78 * 7 WHEN (corridor_km + 12) <= 56.91 THEN 45 + ((corridor_km + 12) - 45.33) / 11.58 * 11 WHEN (corridor_km + 12) <= 65.78 THEN 56 + ((corridor_km + 12) - 56.91) / 8.87 * 9 WHEN (corridor_km + 12) <= 72.78 THEN 65 + ((corridor_km + 12) - 65.78) / 7.0 * 7 WHEN (corridor_km + 12) <= 81.15 THEN 72 + ((corridor_km + 12) - 72.78) / 8.37 * 9 WHEN (corridor_km + 12) <= 83.05 THEN 81 + ((corridor_km + 12) - 81.15) / 1.9 * 2 WHEN (corridor_km + 12) <= 85.23 THEN 83 + ((corridor_km + 12) - 83.05) / 2.18 * 2 WHEN (corridor_km + 12) <= 88.25 THEN 85 + ((corridor_km + 12) - 85.23) / 3.02 * 2 ELSE 87 + ((corridor_km + 12) - 88.25) END) / 5) * 5, 12) END)::int AS km_bin
  FROM events e JOIN periods p ON e.d BETWEEN p.lo AND p.hi
  WHERE e.corridor_km IS NOT NULL),
agg AS (
  SELECT period, km_bin, COUNT(*)::numeric AS n, COUNT(*) FILTER (WHERE src = 'accident')::numeric AS acc
  FROM binned GROUP BY 1, 2),
r AS (
  SELECT a.*, SUM(n) OVER (PARTITION BY period) AS tot, SUM(acc) OVER (PARTITION BY period) AS tot_acc,
         RANK() OVER (PARTITION BY period ORDER BY n DESC) AS rk
  FROM agg a),
lbl AS (SELECT r.*, CASE WHEN km_bin = 0 THEN 'South of Km 12' WHEN km_bin = 12 THEN 'Km 12-14' ELSE 'Km ' || km_bin || '-' || (km_bin + 4) END AS label FROM r)
SELECT p.period, p.lo::text AS period_from, p.hi::text AS period_to,
  (SELECT MAX(tot) FROM lbl WHERE lbl.period = p.period) AS located_incidents,
  (SELECT string_agg(label || ' ' || ROUND(n / tot * 100, 1) || '%', ' | ' ORDER BY rk) FROM lbl WHERE lbl.period = p.period AND rk <= 3) AS top3_sections_share,
  (SELECT rk FROM lbl WHERE lbl.period = p.period AND km_bin = 15) AS km15_19_rank,
  (SELECT ROUND(n / tot * 100, 1) FROM lbl WHERE lbl.period = p.period AND km_bin = 15) AS km15_19_share_pct,
  (SELECT ROUND(SUM(n) / MAX(tot) * 100, 1) FROM lbl WHERE lbl.period = p.period AND rk <= 5) AS top5_sections_share_pct,
  (SELECT ROUND(SUM(n) / MAX(tot) * 100, 1) FROM lbl WHERE lbl.period = p.period AND km_bin IN (12, 15, 20)) AS balintawak_to_km24_share_pct,
  (SELECT ROUND(SUM(acc) / MAX(tot_acc) * 100, 1) FROM lbl WHERE lbl.period = p.period AND km_bin IN (12, 15, 20)) AS balintawak_to_km24_crash_share_pct,
  (SELECT ROUND(n / tot * 100, 1) FROM lbl WHERE lbl.period = p.period AND km_bin = 0) AS south_of_km12_share_pct
FROM periods p ORDER BY p.lo, p.hi
