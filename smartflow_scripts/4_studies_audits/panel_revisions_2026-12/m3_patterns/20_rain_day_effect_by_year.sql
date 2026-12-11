-- M3: like-for-like rain-day effects per calendar year (rain-effect.service.ts dayEffect, reproduced in SQL):
-- day rain = corridor hourly mean (points rounded to 3 dp, averaged per point then across points) summed over the
-- Manila day; rain day >= 1.0 mm, dry day < 1.0 mm; days need >= 20 weather hours; volume = gold.daily_traffic_volume_corrected;
-- excluded: holidays and the day either side, 24 Dec-2 Jan, verified Arena show nights, days after 24 May 2026.
-- Each rainy day vs the mean of >= 2 DRY days of the same weekday within 42 days (not itself); effect = value/base - 1;
-- the band effect is the mean over its days. Bands: light 1-10, moderate 10-30, heavy >= 30 mm. The 95% ranges in Table
-- 4.2.3A come from a month-cluster bootstrap that is not repeated here (too few days per year for heavy rain).
WITH pts AS (
  SELECT timestamp_utc, round(latitude::numeric, 3) la, round(longitude::numeric, 3) lo, AVG(rainfall) r
  FROM public.hourly_weather WHERE ((timestamp_utc AT TIME ZONE 'UTC') + interval '8 hours')::date <= DATE '2026-05-24'
  GROUP BY 1, 2, 3),
hr AS (SELECT timestamp_utc, AVG(r) r FROM pts GROUP BY 1),
rain AS (SELECT ((timestamp_utc AT TIME ZONE 'UTC') + interval '8 hours')::date d, SUM(r) mm, COUNT(*) hours FROM hr GROUP BY 1),
acc AS (SELECT event_start_date::date d, COUNT(*) n FROM silver.nlex_accident_events_clean GROUP BY 1),
brk AS (SELECT event_encoded_date::date d, COUNT(*) n FROM silver.nlex_breakdown_events_clean GROUP BY 1),
days AS (
  SELECT v.date AS d, v.total_volume::float AS vol, rain.mm::float AS mm, COALESCE(acc.n, 0)::float AS acc, COALESCE(brk.n, 0)::float AS brk
  FROM gold.daily_traffic_volume_corrected v JOIN rain ON rain.d = v.date
  LEFT JOIN acc ON acc.d = v.date LEFT JOIN brk ON brk.d = v.date
  WHERE v.total_volume > 0 AND v.date <= DATE '2026-05-24' AND rain.hours >= 20
    AND NOT EXISTS (SELECT 1 FROM public.ph_holidays h WHERE h.date_day BETWEEN v.date - 1 AND v.date + 1)
    AND NOT EXISTS (SELECT 1 FROM silver.arena_events_verified e WHERE e.show_date = v.date AND e.status = 'held')
    AND NOT (to_char(v.date, 'MM-DD') >= '12-24' OR to_char(v.date, 'MM-DD') <= '01-02')),
eff AS (
  SELECT r.d, r.mm, r.vol / b.vol - 1 AS vol_eff, (r.acc / r.vol) / NULLIF(b.accr, 0) - 1 AS acc_eff,
         ((r.acc + r.brk) / r.vol) / NULLIF(b.allr, 0) - 1 AS all_eff
  FROM days r
  CROSS JOIN LATERAL (SELECT AVG(x.vol) AS vol, AVG(x.acc / x.vol * 1e6) / 1e6 AS accr, AVG((x.acc + x.brk) / x.vol * 1e6) / 1e6 AS allr, COUNT(*) AS n
                      FROM days x WHERE x.mm < 1.0 AND x.d <> r.d AND (x.d - r.d) % 7 = 0 AND abs(x.d - r.d) <= 42) b
  WHERE r.mm >= 1.0 AND b.n >= 2)
SELECT COALESCE(EXTRACT(year FROM d)::int::text, 'all') AS year,
  COUNT(*) AS rain_days,
  COUNT(*) FILTER (WHERE mm >= 30) AS heavy_days,
  ROUND((AVG(vol_eff) FILTER (WHERE mm >= 30) * 100)::numeric, 1) AS heavy_rain_volume_effect_pct,
  ROUND((AVG(vol_eff) FILTER (WHERE mm >= 1 AND mm < 10) * 100)::numeric, 1) AS light_rain_volume_effect_pct,
  ROUND((AVG(vol_eff) FILTER (WHERE mm >= 10 AND mm < 30) * 100)::numeric, 1) AS moderate_rain_volume_effect_pct,
  ROUND((AVG(acc_eff) * 100)::numeric, 1) AS any_rain_crash_rate_effect_pct,
  ROUND((AVG(all_eff) * 100)::numeric, 1) AS any_rain_all_incident_rate_effect_pct
FROM eff GROUP BY ROLLUP (EXTRACT(year FROM d)) ORDER BY 1
