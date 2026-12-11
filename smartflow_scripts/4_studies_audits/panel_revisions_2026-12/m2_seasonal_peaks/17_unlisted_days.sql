-- Check of days that look like non-working days but are not in ph_holidays (election days, a proclaimed bridge day):
-- each day's entries against the median of the same weekday within +/-28 days (excluding ph_holidays dates and the
-- listed dates themselves). Shows why the holiday-window baseline uses a median. Source as in 03_month_year.sql.
--   in_ph_holidays = whether the date is in ph_holidays;  pct_vs_median = entries / baseline_median - 1 (%)
WITH daily AS (
  SELECT date, SUM(h00+h01+h02+h03+h04+h05+h06+h07+h08+h09+h10+h11+h12+h13+h14+h15+h16+h17+h18+h19+h20+h21+h22+h23)::numeric AS v
  FROM nlex_traffic_volume WHERE type = 'Entries' AND vehicle_class = 'Total' GROUP BY 1
), probe(d, what) AS (
  VALUES (DATE '2022-05-09', 'national election day'), (DATE '2023-01-02', 'Monday after New Year'),
         (DATE '2023-10-30', 'barangay election day'), (DATE '2025-05-12', 'national election day'),
         (DATE '2024-07-24', 'Typhoon Carina (p. 283)'), (DATE '2025-11-10', 'Super Typhoon Uwan (p. 282)')
)
SELECT p.d::text AS date, to_char(p.d, 'Dy') AS dow, p.what,
       EXISTS (SELECT 1 FROM ph_holidays h WHERE h.date_day = p.d) AS in_ph_holidays,
       x.v::bigint AS entries, ROUND(b.med)::bigint AS baseline_median, b.n::int AS baseline_days,
       ROUND((x.v / b.med - 1) * 100, 1)::float AS pct_vs_median
FROM probe p JOIN daily x ON x.date = p.d
CROSS JOIN LATERAL (
  SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY c.v)::numeric AS med, COUNT(*) AS n FROM daily c
  WHERE EXTRACT(isodow FROM c.date) = EXTRACT(isodow FROM p.d) AND c.date BETWEEN p.d - 28 AND p.d + 28 AND c.date <> p.d
    AND NOT EXISTS (SELECT 1 FROM ph_holidays h WHERE h.date_day = c.date)
    AND c.date NOT IN (SELECT d FROM probe)
) b
ORDER BY p.d;
