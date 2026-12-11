-- M3: speeds inside Waze jams per period (Average Speed in Jams by Hour card, traffic.service.ts speedByHour, and the
-- Congestion Index KPI = AVG(avg_jam_level)), from fact_hourly_jams shifted to Manila time (utils/waze-jams-local.ts).
-- Stored jam record ends 18 Apr 2026 (UTC; 19 Apr local), so 2026p and L12 stop there. Wet/dry speed = jamSpeedWx
-- (incident.service.ts, pooled over all jam-hours): hour wet when corridor-average rainfall > 0.3 mm. The *_24h columns
-- average the 24 hourly means instead (the Traffic page jam-speed chart with Wet/Dry chosen, as quoted on p. 305).
WITH periods(period, lo, hi) AS (VALUES
  ('2022', DATE '2022-01-01', DATE '2022-12-31'), ('2023', DATE '2023-01-01', DATE '2023-12-31'),
  ('2024', DATE '2024-01-01', DATE '2024-12-31'), ('2025', DATE '2025-01-01', DATE '2025-12-31'),
  ('2026p', DATE '2026-01-01', DATE '2026-05-24'), ('L12', DATE '2025-05-25', DATE '2026-05-24')),
j AS (
  SELECT (u.ts)::date AS date_day, EXTRACT(hour FROM u.ts)::int AS hour_of_day, u.avg_speed_kmh, u.avg_jam_level
  FROM (SELECT date_day + make_interval(hours => hour_of_day) + interval '8 hours' AS ts, avg_speed_kmh, avg_jam_level FROM fact_hourly_jams) u),
wx AS (
  SELECT ((timestamp_utc AT TIME ZONE 'UTC') + interval '8 hours')::date AS d,
         EXTRACT(hour FROM timestamp_utc + interval '8 hours')::int AS h, AVG(rainfall) AS rain
  FROM hourly_weather WHERE ((timestamp_utc AT TIME ZONE 'UTC') + interval '8 hours')::date BETWEEN '2022-01-01' AND '2026-05-24'
  GROUP BY 1, 2),
pj AS (SELECT p.period, j.* FROM j JOIN periods p ON j.date_day BETWEEN p.lo AND p.hi),
byh AS (SELECT period, hour_of_day, ROUND(AVG(avg_speed_kmh)::numeric, 1) AS speed FROM pj GROUP BY 1, 2),
byhw AS (SELECT pj.period, pj.hour_of_day, wx.rain > 0.3 AS wet, AVG(pj.avg_speed_kmh) AS speed
         FROM pj JOIN wx ON wx.d = pj.date_day AND wx.h = pj.hour_of_day GROUP BY 1, 2, 3)
SELECT p.period, p.lo::text AS period_from, LEAST(p.hi, (SELECT MAX(date_day) FROM j))::text AS jam_data_to,
  (SELECT COUNT(DISTINCT date_day) FROM pj WHERE pj.period = p.period) AS days_with_jams,
  (SELECT ROUND(AVG(avg_jam_level)::numeric, 2) FROM pj WHERE pj.period = p.period) AS congestion_index,
  (SELECT MIN(speed) FROM byh WHERE byh.period = p.period) AS slowest_hour_speed_kmh,
  (SELECT MIN(hour_of_day) FROM byh WHERE byh.period = p.period AND speed = (SELECT MIN(speed) FROM byh b2 WHERE b2.period = p.period)) AS slowest_hour,
  (SELECT MAX(speed) FROM byh WHERE byh.period = p.period) AS fastest_hour_speed_kmh,
  (SELECT MIN(hour_of_day) FROM byh WHERE byh.period = p.period AND speed = (SELECT MAX(speed) FROM byh b2 WHERE b2.period = p.period)) AS fastest_hour,
  (SELECT ROUND(AVG(pj.avg_speed_kmh)::numeric, 1) FROM pj JOIN wx ON wx.d = pj.date_day AND wx.h = pj.hour_of_day WHERE pj.period = p.period AND wx.rain > 0.3) AS jam_speed_wet_kmh,
  (SELECT ROUND(AVG(pj.avg_speed_kmh)::numeric, 1) FROM pj JOIN wx ON wx.d = pj.date_day AND wx.h = pj.hour_of_day WHERE pj.period = p.period AND wx.rain <= 0.3) AS jam_speed_dry_kmh,
  (SELECT ROUND(AVG(speed)::numeric, 1) FROM byhw WHERE byhw.period = p.period AND wet) AS jam_speed_wet_24h_kmh,
  (SELECT ROUND(AVG(speed)::numeric, 1) FROM byhw WHERE byhw.period = p.period AND NOT wet) AS jam_speed_dry_24h_kmh
FROM periods p ORDER BY p.lo, p.hi
