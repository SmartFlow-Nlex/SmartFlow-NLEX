-- Every holiday date in ph_holidays inside the toll record (1 Jan 2022 - 24 May 2026), with its weekday,
-- so the holiday windows (Holy Week, Undas, Christmas/New Year, long weekends) are anchored to real dates.
SELECT date_day::text AS date, to_char(date_day, 'Dy') AS dow, holiday_name, holiday_type, source, COALESCE(note, '') AS note
FROM ph_holidays
WHERE date_day BETWEEN DATE '2021-12-24' AND DATE '2026-05-31'
ORDER BY date_day;
