-- M1 / M3 / K8: delay-induced CO2 per period, reproducing emissions-source.ts delayCarbon():
--  exposure per hour of day over the period = SUM(vkm_1+vkm_2+vkm_3) / days / 76.25 km (Balintawak 12 -> Sta. Ines 88.25,
--  measured) / 2 directions = vehicles per hour past a point of one carriageway;
--  idling kg CO2 per vehicle-minute at that hour's class mix = (C1*0.3*8.887 + C2*0.8*10.18 + C3*1.0*10.18)/60 / total;
--  each lane-blocking accident (0 < blockage_cleared - start <= 24 h) adds (veh/60) * T^2 / 2 * kg_per_min, T = minutes.
--  Long = T >= 180 min. Share of corridor CO2 = delay / SUM(co2_tonnes) of gold.fact_emissions_hourly over the period.
WITH periods(period, lo, hi) AS (VALUES
  ('2022', DATE '2022-01-01', DATE '2022-12-31'), ('2023', DATE '2023-01-01', DATE '2023-12-31'),
  ('2024', DATE '2024-01-01', DATE '2024-12-31'), ('2025', DATE '2025-01-01', DATE '2025-12-31'),
  ('2026p', DATE '2026-01-01', DATE '2026-05-24'), ('L12', DATE '2025-05-25', DATE '2026-05-24'),
  ('all', DATE '2022-01-01', DATE '2026-05-24')),
expo AS (
  SELECT p.period, f.hour::int AS hr,
         SUM(f.vkm_1 + f.vkm_2 + f.vkm_3)::float / NULLIF(COUNT(DISTINCT f.date), 0) / 76.25 / 2 AS veh,
         (SUM(f.class_1) * (0.3 * 8.887 / 60) + SUM(f.class_2) * (0.8 * 10.18 / 60) + SUM(f.class_3) * (1.0 * 10.18 / 60))::float / NULLIF(SUM(f.total), 0) AS kg_per_min
  FROM gold.fact_emissions_hourly f JOIN periods p ON f.date BETWEEN p.lo AND p.hi GROUP BY 1, 2),
co2 AS (SELECT p.period, SUM(f.co2_tonnes) AS t FROM gold.fact_emissions_hourly f JOIN periods p ON f.date BETWEEN p.lo AND p.hi GROUP BY 1),
inc AS (
  SELECT p.period, EXTRACT(hour FROM e.event_start_date)::int AS hr,
         EXTRACT(EPOCH FROM (e.blockage_cleared - e.event_start_date)) / 60.0 AS minutes
  FROM silver.nlex_accident_events_clean e JOIN periods p ON e.event_start_date::date BETWEEN p.lo AND p.hi
  WHERE e.blockage_cleared IS NOT NULL AND e.blockage_cleared > e.event_start_date
    AND e.blockage_cleared - e.event_start_date <= interval '24 hours'),
kg AS (SELECT i.period, i.minutes, COALESCE((x.veh / 60) * i.minutes * i.minutes / 2 * x.kg_per_min, 0) AS kg
       FROM inc i LEFT JOIN expo x ON x.period = i.period AND x.hr = i.hr)
SELECT p.period, p.lo::text AS period_from, p.hi::text AS period_to,
  ROUND(c.t::numeric, 0) AS corridor_co2_t,
  COUNT(k.*) AS lane_blocking_incidents,
  ROUND((SUM(k.kg) / 1000)::numeric, 1) AS delay_co2_t,
  ROUND((SUM(k.kg) / 1000 / c.t * 100)::numeric, 2) AS delay_share_of_corridor_pct,
  COUNT(*) FILTER (WHERE k.minutes >= 180) AS long_blockages_ge_180,
  ROUND((100 * SUM(k.kg) FILTER (WHERE k.minutes >= 180) / NULLIF(SUM(k.kg), 0))::numeric, 1) AS long_share_of_delay_co2_pct,
  COUNT(*) FILTER (WHERE k.minutes >= 60) AS blockages_ge_60,
  ROUND((100 * SUM(k.kg) FILTER (WHERE k.minutes >= 60) / NULLIF(SUM(k.kg), 0))::numeric, 1) AS ge60_share_of_delay_co2_pct
FROM periods p JOIN co2 c USING (period) LEFT JOIN kg k USING (period)
GROUP BY p.period, p.lo, p.hi, c.t ORDER BY p.lo, p.hi
