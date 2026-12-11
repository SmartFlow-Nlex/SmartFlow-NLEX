-- M3: plaza concentration per period (Volume by Plaza card, traffic.service.ts byPlaza + the SCTEX bar from
-- gold.fact_traffic_hourly_origin entry_canonical='SCTEX'). Share denominators include the SCTEX bar, as the page does
-- (plazaTotal = sum of every bar). Also the share of entries the toll record does not assign to NB/SB (the dashed line).
WITH periods(period, lo, hi) AS (VALUES
  ('2022', DATE '2022-01-01', DATE '2022-12-31'), ('2023', DATE '2023-01-01', DATE '2023-12-31'),
  ('2024', DATE '2024-01-01', DATE '2024-12-31'), ('2025', DATE '2025-01-01', DATE '2025-12-31'),
  ('2026p', DATE '2026-01-01', DATE '2026-05-24'), ('L12', DATE '2025-05-25', DATE '2026-05-24')),
pl AS (
  SELECT p.period, t.toll_plaza AS plaza,
         SUM(h00+h01+h02+h03+h04+h05+h06+h07+h08+h09+h10+h11+h12+h13+h14+h15+h16+h17+h18+h19+h20+h21+h22+h23)::numeric AS v,
         SUM(h00+h01+h02+h03+h04+h05+h06+h07+h08+h09+h10+h11+h12+h13+h14+h15+h16+h17+h18+h19+h20+h21+h22+h23)
           FILTER (WHERE t.direction IS NULL OR t.direction NOT IN ('NB','SB'))::numeric AS v_nodir
  FROM nlex_traffic_volume t JOIN periods p ON t.date BETWEEN p.lo AND p.hi
  WHERE t.type = 'Entries' AND t.vehicle_class = 'Total' GROUP BY 1, 2),
sctex AS (
  SELECT p.period, 'SCTEX'::text AS plaza, COALESCE(SUM(o.total), 0)::numeric AS v, 0::numeric AS v_nodir
  FROM periods p LEFT JOIN gold.fact_traffic_hourly_origin o ON o.date BETWEEN p.lo AND p.hi AND o.entry_canonical = 'SCTEX'
  GROUP BY 1),
allp AS (SELECT * FROM pl UNION ALL SELECT * FROM sctex),
r AS (SELECT a.*, RANK() OVER (PARTITION BY period ORDER BY v DESC) AS rk, SUM(v) OVER (PARTITION BY period) AS tot FROM allp a)
SELECT p.period, p.lo::text AS period_from, p.hi::text AS period_to,
  (SELECT string_agg(plaza, ' | ' ORDER BY rk) FROM r WHERE r.period = p.period AND rk <= 3) AS top3_plazas,
  (SELECT ROUND(SUM(v) / MAX(tot) * 100, 1) FROM r WHERE r.period = p.period AND rk <= 3) AS top3_share_pct,
  (SELECT plaza FROM r WHERE r.period = p.period AND rk = 1) AS busiest_plaza,
  (SELECT ROUND(v / tot * 100, 1) FROM r WHERE r.period = p.period AND rk = 1) AS busiest_plaza_share_pct,
  (SELECT ROUND(SUM(v_nodir) / SUM(v) FILTER (WHERE plaza <> 'SCTEX') * 100, 1) FROM r WHERE r.period = p.period) AS entries_without_nb_sb_pct
FROM periods p ORDER BY p.lo, p.hi
