# M2: Seasonal peak periods (panel comment, 6 Dec 2026)

Every query here is a single read-only SELECT run with `../run_readonly.mts` (inside `BEGIN READ ONLY … ROLLBACK`).
Each number below names the file (`NN_name.sql` → `NN_name.csv`) and the column it came from. Percentages are
rounded to one decimal place by the query itself (Postgres `ROUND`), never afterwards.

## Data and definitions

| Item | Value | Source |
| --- | --- | --- |
| Toll record (volume) | **1 Jan 2022 – 24 May 2026**, 1,605 days, 19 plazas, no missing day | `01_window.csv` (`first_day`, `last_day`, `days`, `plazas`, row `nlex_traffic_volume Entries/Total`) |
| Volume measure | vehicle entries per day: `nlex_traffic_volume`, `type = 'Entries'`, `vehicle_class = 'Total'`, all plazas, h00–h23 summed. This is the Traffic page's own source | all queries |
| Check against the manuscript | yearly averages 300,054 (2022), 338,231 (2023), 352,264 (2024), 363,540 (2025), 365,380 (1 Jan–24 May 2026): identical to p. 276 | `02_source_check.csv` (`ntv_avg_daily_entries`) |
| Not used | `gold.fact_traffic_hourly` role `Entry` carries only ~44% of those entries (131,777 a day in 2022), because closed-system exits are role `Exit`; it would not reconcile with the manuscript | `02_source_check.csv` (`fth_entry_avg_daily`) |
| Waze history (congestion) | `silver.waze_jam_hourly_exit`, on-corridor rows, 20 exits, 1 Jan 2022 – 19 Apr 2026 (1,552 days with rows) | `01_window.csv` |
| Waze days counted | days with ≥ 20 collected hours: 1,473 days, 2 Jan 2022 – 18 Apr 2026 (partial days cluster in Jul–Dec 2025) | `07a_waze_coverage.csv` (`hrs`, `days`); sum of `jam_days` in `12_congestion_by_month.csv` |
| Congested exit-hour | length-weighted jam speed **< 10 km/h** (the congestion model's "High" label, `train_congestion_horizon.py` `SEVERE_KMH`). Share = congested exit-hours ÷ (20 exits × collected hours) | `12_congestion_by_month.sql` |
| Holidays | `ph_holidays` (97 dates from 24 Dec 2021 to 27 May 2026) | `04_holiday_list.csv` |

**Holiday windows** (real dates from `ph_holidays`, `08_window_days.sql`):
- Holy Week = Maundy Thursday (from `ph_holidays`) to Easter Sunday (Maundy Thursday + 3): 2022–2026.
- Undas = 31 Oct – 2 Nov: 2022–2025.
- Christmas / New Year = 24 Dec – 1 Jan, labelled by the year of 24 Dec: 2022–2025.
- Long weekend = a run of ≥ 3 consecutive days off (Saturday, Sunday or a `ph_holidays` date) that holds a holiday
  and does not overlap the three windows above: **17** occurrences, 2022–2026 (listed in `16_window_coverage.csv`).
- Phases: **before** = the 3 days before the window (exodus), **during** = the window, **after** = the 3 days after
  it (return). Only windows whose before…after span lies wholly inside the record are measured: 30 windows.
- **Baseline** for each day = **median** of *normal* days of the **same weekday within ±28 days** (at least 3). A
  normal day is not a holiday or the day either side, not inside any window or its 3 days either side, and not a
  verified held Arena show night (`silver.arena_events_verified`), the same exclusions as the Traffic page's holiday
  chart. A phase's figure = mean entries ÷ mean of the same days' baselines − 1.
- Why the median: `ph_holidays` has no election days and no typhoon days, and one such day among 3–8 baseline days
  pulls a mean down by several percent. Unlisted examples: 9 May 2022 election −33.9%, 30 Oct 2023 barangay election
  −20.4%, 12 May 2025 election −32.4%, Typhoon Carina 24 Jul 2024 −70.6%, Super Typhoon Uwan 10 Nov 2025 −59.3%
  (`17_unlisted_days.csv`, `pct_vs_median`, `in_ph_holidays` = false for all). Every phase figure is also given against
  the mean baseline (`pct_vs_normal_mean`) as a check; the direction never changes.
- Coverage: 296 of the 300 window-days have ≥ 3 baseline days. Dropped: 30 Nov 2023, 7 Dec 2023, 21 Dec 2023, 21 Dec
  2024 (`16_window_coverage.csv`, `days_measured`, `dropped_days_with_baseline_n`).

## (a) Month × year: average daily entries

Source: `03_month_year.csv` (`avg_daily` veh/day, `rank_in_year`, `index_vs_year` = month ÷ its year's average day).

| | Busiest month (veh/day, index) | 2nd | Quietest month (veh/day) |
| --- | --- | --- | --- |
| 2022 | **Dec** 352,466 (1.175) | Nov 328,115 | Jan 223,682 (Omicron) |
| 2023 | **Dec** 395,209 (1.168) | Nov 366,073 | Jan 317,759 |
| 2024 | **Dec** 383,058 (1.087) | Nov 367,401 | Sep 335,356 |
| 2025 | **Dec** 394,643 (1.086) | Oct 377,999 | Jul 326,247 |
| 2026 (1 Jan–24 May) | Feb 385,429 | Jan 380,394 | Apr 335,234 (Holy Week month) |

- **December is the busiest month in all four full years** (`rank_in_year` = 1 for Dec 2022, 2023, 2024, 2025).
- Pooled seasonal index (`05_month_pooled.csv`): December **1.129** over 2022–2025 (`idx_2022_2025`, rank 1) and
  1.114 over 2023–2025 (`idx_2023_2025`, rank 1), i.e. about 11–13% above an average month of its year; busiest in
  4 of 4 years (`times_rank1`). November is 2nd on both pools (1.057 / 1.045) and in the top three in 3 of 4 years
  (`times_top3`). October is 3rd on 2022–2025 (1.024); May is 3rd on 2023–2025 (1.012).
- Quietest on average: January over 2022–2025 (0.919, pulled down by January 2022 at 0.745 in `03_month_year.csv`),
  July over 2023–2025 (0.940) (`05_month_pooled.csv`).

## (b) Peak hour by weekday, full record and each year

Source: `06_peak_hour_dow.csv` (average veh/h; `peak_hour` 0–23 Manila time; `is_top_cell` = busiest weekday-hour cell
of the scope; `grp` Mon…Sun, `Mon-Fri`, `Sat-Sun`).

| Scope | Mon–Fri peak (veh/h) | Sat–Sun peak | Friday peak | Busiest cell of the week |
| --- | --- | --- | --- | --- |
| All, 1 Jan 2022–24 May 2026 | 4 PM 20,989 | 3 PM 19,905 | 4 PM 22,219 | **Fri 4 PM** 22,219 |
| 12 mo to 24 May 2026 (p. 297 check) | 4 PM 22,259 | 3 PM 20,931 | 4 PM 23,210 | **Fri 4 PM** 23,210 |
| 2022 | **5 PM** 19,220 | 4 PM 17,735 | **5 PM** 20,533 | Fri 5 PM 20,533 |
| 2023 | **5 PM** 20,798 (4 PM 20,764) | 3 PM 19,849 | 4 PM 21,950 | Fri 4 PM 21,950 |
| 2024 | 4 PM 21,457 | 4 PM 20,712 | 4 PM 22,737 | **Sat 3 PM** 22,840 |
| 2025 | 4 PM 22,170 | 3 PM 20,960 | 4 PM 23,545 | Fri 4 PM 23,545 |
| 2026 (part) | 4 PM 22,187 | 3 PM 20,977 | 4 PM 22,713 | **Sat 3 PM** 22,825 |

- The 12-month figures reproduce the manuscript: Friday 4 PM 23,210 (p. 297) and weekday peak 4 PM 22,259 (p. 275).
- **Does Friday 4 p.m. hold every year? No.** Friday's own peak was 5 PM in 2022 and 4 PM from 2023 on, but the
  busiest cell of the week was Friday 5 PM in 2022, and Saturday 3 PM edged Friday 4 PM in 2024 (22,840 vs 22,737)
  and in 2026 so far (22,825 vs 22,713) (`peak_avg`, `h16_avg`, `is_top_cell`). Over the whole record Friday 4 PM is
  the busiest cell.
- The weekday (Mon–Fri) peak moved from 5 PM (2022, 2023) to 4 PM (2024 on), as p. 276 says; in 2023 the two hours
  differ by only 34 veh/h (20,798 vs 20,764, `peak_avg` / `h16_avg`), and Monday and Thursday already peaked at 4 PM.

## (c) Holiday windows, exodus and return days

### Pooled over all measured years
Source: `10_windows_pooled.csv` (`pct_vs_normal` %, `years_above` / `years_n` = years above normal, per occurrence for
long weekends, `min_year_pct` / `max_year_pct`, `nb_pct` / `sb_pct` northbound / southbound, `high_diff_pts` =
congested-exit-hour share minus its baseline, in points; `jam_days` = days with Waze data and baseline).

| Window | 3 days before (exodus) | During | 3 days after (return) |
| --- | --- | --- | --- |
| Christmas / New Year (2022–25) | **+12.7%** (4 of 4 yrs, +8.1 to +16.6); NB +15.0, SB +8.8; jams +1.9 pts | −8.6% (0 of 4); jams −3.4 pts | −10.5% (0 of 4); NB −14.7, SB −1.4; jams −2.9 pts |
| Holy Week (2022–26) | **+5.2%** (4 of 5, −0.7 to +11.2); NB +9.8, SB +0.5; jams +0.4 pts | **−29.7%** (0 of 5); jams −8.7 pts | +1.1% (3 of 5, −3.0 to +6.2); NB −1.6, **SB +6.0**; jams +0.1 pts |
| Undas (2022–25) | **+4.4%** (3 of 4, −5.6 to +9.5); NB +7.9, SB +0.6; jams −1.5 pts | −16.6% (0 of 4); jams −8.5 pts | +0.1% (1 of 4); NB −3.2, **SB +5.6**; jams −0.5 pts |
| Long weekends (17, 2022–26) | +1.4% (14 of 17, −4.5 to +5.8); jams +0.9 pts | −4.0% (2 of 17); jams −2.1 pts | +1.8% (13 of 17, −2.6 to +7.5); SB +2.7; jams +1.6 pts |

Average daily entries behind these (`avg_entries` vs `avg_baseline`, veh/day): Christmas before 411,296 vs 365,043;
Holy Week during 241,186 vs 343,051; Undas during 298,474 vs 358,048; long-weekend before 357,352 vs 352,312.
Against mean baselines (`pct_vs_normal_mean`): before +12.2 / +7.2 / +3.1 / +2.1, during −9.7 / −29.4 / −15.8 / −2.6
(Christmas / Holy Week / Undas / long weekends): same signs.

### The single exodus and return days
Source: `11_window_offsets.csv` (`offset_days`: before −3…−1, during 0…, after +1…+3; `days_above` of `days`).
- **Holy Wednesday** (Holy Week, before −1): **+9.4%**, above normal in **5 of 5** years (+1.3 to +20.8), northbound
  **+18.4%**, southbound −0.6%. Holy Monday +1.6%, Holy Tuesday +4.8%.
- Maundy Thursday −23.6%, **Good Friday −51.2%** (−54.6 to −49.0), Black Saturday −32.8%, Easter Sunday −4.9% but
  southbound **+12.2%** (the return), Easter Monday +0.4% with southbound **+11.4%**.
- Christmas: 21 Dec +16.0%, 22 Dec +14.3%, 23 Dec +9.8% (each above normal in every year measured); 24 Dec −20.2%,
  25 Dec −17.7%; **27–29 Dec +8.1% / +11.5% / +12.3%**; 31 Dec −36.2%, 1 Jan −32.0%; 2–4 Jan −17.6% / −8.5% / −5.3%.
- Undas: 3 days before +8.4% (4 of 4), 2 days before +6.0% (3 of 4); 1 Nov −30.1%; 2 Nov −12.9% (southbound +2.2%);
  3 Nov southbound +8.6%.
- Long weekends: the day before +3.4% (13 of 16 days above), the first day after +2.5% (15 of 17 above).

### Per year
Source: `09_windows_by_year.csv` (`pct_vs_normal`). 3 days before: Christmas +16.6 (2022), +8.1 (2023), +11.6 (2024),
+13.1 (2025); Holy Week +11.2, +5.2, +5.8, +5.9, −0.7 (2022–2026); Undas −5.6, +5.5, +7.2, +9.5 (2022–2025). The two
low Undas years have a disruption on the exodus days that `ph_holidays` does not list: 30 Oct 2023 was the barangay
election day (−20.4%, `08_window_days.csv` row 2023-10-30), and 29–30 Oct 2022 were −11.6% / −11.4% (rows 2022-10-29/30;
consistent with a storm on that weekend, not checked against weather here). Holy Week 2026 had no exodus rise
(−3.2 / −0.2 / +1.3 on 30 Mar–1 Apr, though northbound +10.9% on Holy Wednesday) and the deepest dip (−32.9% during).
Busiest single exodus days in the record (`08_window_days.csv`, `entries`, `pct_vs_normal`): 22 Dec 2023 446,076
(+11.9%), 23 Dec 2025 445,249 (+14.3%), Holy Wednesday 16 Apr 2025 400,870 (+11.4%).

## (d) Arena event nights
Recomputed with the Traffic page's rule (`14_event_nights.csv`): **46** verified Philippine Arena / Stadium nights
(17 Dec 2022 – 23 May 2026), **median +23.0%** at the CDV/PH Arena exit (`median_pct`), 42 above normal
(`nights_up`), 37 ≥ +10% (`nights_up_10`), 26 ≥ +20% (`nights_up_20`), largest +100.7% (`max_pct`). Identical to
pp. 295–296. This is one exit's surge (a normal CDV/PH Arena day is about 5,500 entries, p. 295), not a corridor-wide peak.

## (e) Are busy months also congested months?
Source: `12_congestion_by_month.csv` (`high_share_pct` = % of on-corridor exit-hours congested, `high_rank_in_year`,
`vol_rank_in_year`) and `13_congestion_month_pooled.csv` (`high_idx`, `vol_idx`, `spearman_48`).
- December's congested share ranked 1st in 2022 (27.9%) and 2025 (18.2%, only 16 Waze days that month), but **11th in
  2023 (20.3%) and 9th in 2024 (16.0%)**. Pooled over 2022–2025 December is 6th on congestion (`high_idx` 1.019)
  while 1st on volume (`vol_idx` 1.129). The most congested months on the pooled index are June (1.060), March
  (1.047), May (1.043) and February (1.040); the least are September (0.886), November (0.920), October (0.922).
- Rank correlation between a month's volume index and its congestion index over the 48 month-years: **ρ = 0.085**
  (`spearman_48`): **busy months are not reliably the congested months.**
- Caution: the Waze history has level shifts that look like reporting changes, not traffic: the monthly share runs
  23.0–27.9% in 2022 but 11.5–18.2% in 2025, and drops 10 points inside 2023 (Aug 29.5% → Nov 19.3%). The within-year index
  removes the yearly level but not a mid-year step, so read this as "no consistent link", not "December is not congested".
- Holiday windows (`10_windows_pooled.csv`, `high_diff_pts`): congested exit-hours **fall** during every window (−8.7
  Holy Week, −8.5 Undas, −3.4 Christmas, −2.1 long weekends) and barely move on the exodus days (+1.9, +0.4, −1.5,
  +0.9 pts). Corridor-wide all-day shares can hide a short local queue (e.g. one plaza on one afternoon).

## Endpoint check
The dashboard endpoint's own SQL was written out verbatim (`15a_service_months.sql`, `15b_service_peak_hours.sql`,
`15c_service_window_days.sql`, from `Back-End/src/services/seasonal-peaks.service.ts`) and run here. Feeding those
three CSVs through the service's `buildSeasonalPeaks()` reproduced every value in `03` (`avg_daily`, `rank_in_year`,
`index_vs_year`), `05` (`idx_2022_2025`, `rank_2022_2025`, `times_rank1`, `times_top3`), `09` (all columns) and `10`
(all columns): 0 mismatches. `15b` equals `06` for the Mon–Fri, Sat–Sun, Friday and top-cell rows.
Re-run: `dump_sql.mts` writes 15a–c from the service, run them with `run_readonly.mts`, then `check_payload.mts`
(both from the `Back-End` folder; neither touches the database itself).

## Contradictions with the manuscript

1. **Ch1 p. 10, "congestion intensifies during long weekends and major holidays"** (also p. 16, resources
   pre-positioned for "long weekends, and declared holidays"). On the holidays themselves both volume and congestion
   are *lower*: Holy Week −29.7%, Undas −16.6%, Christmas / New Year −8.6%, long weekends −4.0% vs normal days, and
   congested exit-hours −8.7 to −2.1 pts (`10_windows_pooled.csv`). What rises is the **days before**: the 3 days
   before Christmas +12.7% (every year), Holy Wednesday +9.4% (every year, northbound +18.4%), the days before Undas
   +4.4%, and the **return** southbound (Easter Sunday +12.2%, Easter Monday +11.4%, `11_window_offsets.csv`). Even on
   the exodus days the corridor-wide congested share rises by under 2 pts. Suggested wording: "Traffic builds in the
   days before long weekends and major holidays, northbound as people leave and southbound as they return, while the
   holidays themselves are quieter than normal days."
2. **Ch4 p. 296, "Holidays are quiet days, not surge days, so NLEX can plan lighter staffing on them."** True of the
   holiday dates, but it should not be read as the holiday *period*: the exodus days are surge days (21–23 Dec,
   27–29 Dec, Holy Monday–Wednesday, the days before Undas), and the return days are southbound surges. Staffing
   should be lighter on the dates and heavier on the flanking days.
3. **Ch4 p. 297 / Finding on Friday 4 p.m.** Friday 4 PM is the busiest cell over the whole record and the 12-month
   default, but not in every year: Friday 5 PM in 2022, Saturday 3 PM in 2024 and in 2026 so far
   (`06_peak_hour_dow.csv`). State the scope ("over 2022–2026 and in the latest twelve months").
4. **Ch4 p. 276, weekday peak "5 p.m. in 2022 and 2023 to 4 p.m. from 2024".** Confirmed for Mon–Fri pooled, but the
   2023 margin is 34 veh/h and Friday already peaked at 4 PM in 2023; "moved earlier around 2023–2024" is safer.
5. **Ch4 p. 281 / inventory "July is the quietest month".** True of the 12-month window (July 2025) and of the
   2023–2025 pool, not of every year (January in 2022 and 2023, September in 2024; `03_month_year.csv`).
6. **Ch1 p. 10, Holy Week 2025 "projected to peak at 493,000 vehicles per day" against "regular NLEX traffic of about
   350,000"**. That projection covers NLEX + SCTEX + Connector; NLEX's own toll record peaked at 400,870 entries on
   Holy Wednesday 2025 and its highest day ever is 446,076 (22 Dec 2023) (`08_window_days.csv`, `02_source_check.csv`
   `max_day`). Not a contradiction, but the scope should be stated so a reader does not compare 493,000 with the
   dashboard's figures.
7. Confirmed as written: December busiest month in every full year (p. 283), busiest-day values 411,060 / 446,076 /
   438,570 / 445,249 (p. 283 vs `02_source_check.csv` `max_day`), Good Friday the deepest holiday (p. 294: −51.5% on
   the ±45-day mean method; −51.2% here on the ±28-day median method, `11_window_offsets.csv`), event median +23.0%.

## Limitations
- `ph_holidays` lacks election days and other one-off non-working days (`17_unlisted_days.csv`); they are not treated
  as holidays, so they neither form long weekends nor are excluded from the baseline (the median limits their pull).
  Adding them to `PROCLAIMED_OVERRIDES` in `Back-End/src/data/ph-holidays.ts` and re-seeding would fix it (not done:
  it writes to the database).
- Undas is a fixed 31 Oct – 2 Nov window; years when 31 Oct was itself declared a non-working day are not in the table.
- Waze history ends 19 Apr 2026 and has collection gaps in Jul–Dec 2025 (Christmas 2025 has no Waze data).
- Volume is entries where each trip paid; 22.9% of entries are at plazas without a direction, so NB/SB figures cover
  77% of traffic (p. 282).
