-- M3: holiday-date dips per year. Same rule as the Holiday Impact card (traffic.service.ts holidayImpact/holidayYearly):
-- corridor entries on the holiday date vs the mean of "clean" days (not a holiday, not a verified held Arena show night)
-- of the same weekday within +/-45 days; at least 4 such days. One row per holiday occurrence (name x date).
WITH daily AS (
  SELECT date, SUM(h00+h01+h02+h03+h04+h05+h06+h07+h08+h09+h10+h11+h12+h13+h14+h15+h16+h17+h18+h19+h20+h21+h22+h23)::bigint AS v
  FROM nlex_traffic_volume WHERE type = 'Entries' AND vehicle_class = 'Total' GROUP BY 1),
clean AS (
  SELECT d.* FROM daily d
  WHERE NOT EXISTS (SELECT 1 FROM ph_holidays p WHERE p.date_day = d.date)
    AND NOT EXISTS (SELECT 1 FROM silver.arena_events_verified e WHERE e.show_date = d.date AND e.status = 'held')),
occ AS (
  SELECT h.holiday_name, d.date, EXTRACT(year FROM d.date)::int AS yr, (d.v - b.bv) / b.bv * 100 AS pct
  FROM daily d JOIN ph_holidays h ON h.date_day = d.date
  CROSS JOIN LATERAL (SELECT AVG(cb.v) AS bv, COUNT(*) AS bn FROM clean cb
                      WHERE EXTRACT(dow FROM cb.date) = EXTRACT(dow FROM d.date) AND cb.date BETWEEN d.date - 45 AND d.date + 45) b
  WHERE b.bn >= 4 AND b.bv > 0)
SELECT yr::text AS year,
  COUNT(*) AS holiday_occurrences,
  COUNT(*) FILTER (WHERE pct < 0) AS below_normal,
  ROUND(100.0 * COUNT(*) FILTER (WHERE pct < 0) / COUNT(*), 1) AS below_normal_pct,
  ROUND((percentile_cont(0.5) WITHIN GROUP (ORDER BY pct))::numeric, 1) AS median_dev_pct,
  ROUND(AVG(pct)::numeric, 1) AS mean_dev_pct,
  ROUND(AVG(pct) FILTER (WHERE holiday_name = 'Good Friday')::numeric, 1) AS good_friday_pct,
  ROUND(AVG(pct) FILTER (WHERE holiday_name = 'Black Saturday')::numeric, 1) AS black_saturday_pct,
  ROUND(AVG(pct) FILTER (WHERE holiday_name = 'Maundy Thursday')::numeric, 1) AS maundy_thursday_pct,
  ROUND(AVG(pct) FILTER (WHERE holiday_name = 'All Saints'' Day')::numeric, 1) AS all_saints_pct,
  ROUND(AVG(pct) FILTER (WHERE holiday_name = 'New Year''s Day')::numeric, 1) AS new_years_day_pct,
  ROUND(AVG(pct) FILTER (WHERE holiday_name = 'Christmas Day')::numeric, 1) AS christmas_day_pct,
  string_agg(CASE WHEN pct >= 0 THEN holiday_name || ' ' || date::text || ' (+' || ROUND(pct::numeric, 1) || '%)' END, '; ') AS holidays_above_normal
FROM occ GROUP BY ROLLUP (yr) ORDER BY yr NULLS LAST
