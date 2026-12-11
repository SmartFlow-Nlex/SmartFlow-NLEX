-- M3: busiest and quietest month (entries per day), busiest and quietest day, and average daily entries, per calendar year.
-- Same source/filter as the Traffic page (nlex_traffic_volume, type='Entries', vehicle_class='Total', day = h00..h23 summed).
-- 2026 is partial (1 Jan-24 May, record end), so its months stop at May (1-24).
WITH daily AS (
  SELECT date, SUM(h00+h01+h02+h03+h04+h05+h06+h07+h08+h09+h10+h11+h12+h13+h14+h15+h16+h17+h18+h19+h20+h21+h22+h23)::bigint AS v
  FROM nlex_traffic_volume WHERE type = 'Entries' AND vehicle_class = 'Total' GROUP BY 1),
mon AS (
  SELECT EXTRACT(year FROM date)::int AS yr, EXTRACT(month FROM date)::int AS mo, COUNT(*) AS days, AVG(v) AS per_day
  FROM daily GROUP BY 1, 2),
mr AS (SELECT m.*, RANK() OVER (PARTITION BY yr ORDER BY per_day DESC) AS rk_hi, RANK() OVER (PARTITION BY yr ORDER BY per_day ASC) AS rk_lo FROM mon m),
dr AS (SELECT EXTRACT(year FROM date)::int AS yr, date, v,
              RANK() OVER (PARTITION BY EXTRACT(year FROM date) ORDER BY v DESC) AS rk_hi,
              RANK() OVER (PARTITION BY EXTRACT(year FROM date) ORDER BY v ASC) AS rk_lo FROM daily)
SELECT y.yr AS year,
  (SELECT MIN(date)::text FROM daily WHERE EXTRACT(year FROM date) = y.yr) AS first_day,
  (SELECT MAX(date)::text FROM daily WHERE EXTRACT(year FROM date) = y.yr) AS last_day,
  (SELECT COUNT(*) FROM daily WHERE EXTRACT(year FROM date) = y.yr) AS days_with_data,
  (SELECT ROUND(AVG(v)) FROM daily WHERE EXTRACT(year FROM date) = y.yr) AS avg_daily_entries,
  (SELECT to_char(make_date(yr, mo, 1), 'Mon') FROM mr WHERE mr.yr = y.yr AND rk_hi = 1) AS busiest_month,
  (SELECT ROUND(per_day) FROM mr WHERE mr.yr = y.yr AND rk_hi = 1) AS busiest_month_per_day,
  (SELECT to_char(make_date(yr, mo, 1), 'Mon') FROM mr WHERE mr.yr = y.yr AND rk_hi = 2) AS second_month,
  (SELECT to_char(make_date(yr, mo, 1), 'Mon') FROM mr WHERE mr.yr = y.yr AND rk_lo = 1) AS quietest_month,
  (SELECT ROUND(per_day) FROM mr WHERE mr.yr = y.yr AND rk_lo = 1) AS quietest_month_per_day,
  (SELECT ROUND(per_day) FROM mr WHERE mr.yr = y.yr AND mo = 12) AS dec_per_day,
  (SELECT ROUND(per_day) FROM mr WHERE mr.yr = y.yr AND mo = 7) AS jul_per_day,
  (SELECT date::text FROM dr WHERE dr.yr = y.yr AND rk_hi = 1 LIMIT 1) AS busiest_day,
  (SELECT v FROM dr WHERE dr.yr = y.yr AND rk_hi = 1 LIMIT 1) AS busiest_day_entries,
  (SELECT COUNT(*) FROM dr WHERE dr.yr = y.yr AND rk_hi <= 5 AND EXTRACT(month FROM date) = 12) AS top5_days_in_december,
  (SELECT date::text FROM dr WHERE dr.yr = y.yr AND rk_lo = 1 LIMIT 1) AS quietest_day,
  (SELECT v FROM dr WHERE dr.yr = y.yr AND rk_lo = 1 LIMIT 1) AS quietest_day_entries
FROM (SELECT DISTINCT EXTRACT(year FROM date)::int AS yr FROM daily) y ORDER BY 1
