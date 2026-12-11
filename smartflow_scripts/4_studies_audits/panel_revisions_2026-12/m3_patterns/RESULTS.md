# M3: Are the reported patterns and inefficiencies systematic? (per-year check, 2022-2026)

Panel comment M3: "Specify the patterns and systematic inefficiencies in the four-year dataset." Chapter 4 reports most
descriptive results for the latest 12 months (p. 274). Each query below recomputes one reported pattern or
inefficiency for every calendar year, so the manuscript can say whether it persists.

All queries are read-only SELECTs, run with `../run_readonly.mts` (see `../README.md`). Each `NN_*.sql` has its `.csv`
result next to it. Every query copies the definition from the backend service behind the dashboard card. That service
and the card are named in the header comment of each `.sql`.

## Periods used (every query)

| Label | Window | Note |
|---|---|---|
| 2022, 2023, 2024, 2025 | calendar year | full years |
| 2026p | 1 Jan to 24 May 2026 | **partial**: 144 days, the end of the real record (`00_bounds.csv`). Mostly dry season, so seasonal items are not comparable to full years. |
| L12 | 25 May 2025 to 24 May 2026 | the manuscript's default window (p. 274), included to check the reproduction |
| all | 1 Jan 2022 to 24 May 2026 | whole record (used only where stated) |

Record bounds (`00_bounds.csv`):
- Toll volume, accidents, breakdowns and the CO₂ inventory all run from 1 Jan 2022 to 24 May 2026.
- The stored Waze jam record (`fact_hourly_jams`) ends on 18 Apr 2026 UTC, which is 19 Apr local time.

## 1. Reproduction check: does the L12 row match the manuscript?

Yes for every item, with the small exceptions explained below the table.

| Item (page) | Manuscript | This study (file, column, row L12) |
|---|---|---|
| Weekday peak hour, veh/h (p. 275) | 4 p.m., 22,259 | 16, 22,259 (`10_`, `weekday_peak_hour`, `weekday_peak_vph`) |
| Friday 4 p.m. cell (p. 297) | 23,210, darkest cell | 23,210, rank 1 of 168 (`10_`, `fri_16_vph`, `fri_16_rank_of_168`) |
| Friday vs Mon-Thu; Sunday vs Saturday (p. 297) | "about 6%"; "about 20% lower" | +6.4%; −20.2% (`10_`, `fri_vs_mon_thu_pct`, `sun_vs_sat_pct`) |
| Average daily entries 2022-2025, 2026 (p. 276) | 300,054 / 338,231 / 352,264 / 363,540 / 365,380 | identical (`11_`, `avg_daily_entries`) |
| Busiest day of each year (p. 283) | 23 Dec 2022 411,060 … 23 Dec 2025 445,249 | identical (`11_`, `busiest_day`, `busiest_day_entries`) |
| Top-3 plaza share (p. 289) | 50.8% | 50.8% (`12_`, `top3_share_pct`) |
| Bocaue Barrier share (pp. 275, 608) | 18.5% | 18.4% (`12_`, `busiest_plaza_share_pct`). The 0.1-point gap comes from the denominator: the page includes the SCTEX bar in it; 24,573,447 / 132,760,939 (without SCTEX) gives 18.5%. |
| Entries without NB/SB (p. 282) | 22.9% | 22.9% (`12_`, `entries_without_nb_sb_pct`) |
| Holidays (pp. 294-295) | Good Friday −51.5%; −48.8% to −56.2% by year; All Saints −29.4% to −32.1%; Christmas Day −4.0% (2022) to −27.6% (2024) | identical (`13_`, `good_friday_pct`, `all_saints_pct`, `christmas_day_pct`) |
| Arena nights (p. 295) | 46 nights, 42 raised, 37 ≥ 10%, median +23.0%; 2023 +41.3%; Dau 11 nights, +9.8% | identical (`14_`, rows CDV/PH Arena all, 2023; Dau all) |
| Incidents (p. 310) | 44,376; 39,387 breakdowns (88.8%); 777 injured; 15 killed | identical (`15_`, `incidents`, `breakdowns`, `breakdown_share_pct`, `injuries`, `fatalities`) |
| Incident peak (p. 326) | 3 p.m., 7.7 per weekday and 7.7 per weekend day; Saturday 133.0 | 15, 7.7, 15, 7.7; Sat 133.0 (`15_`) |
| Crashes from noon to 6 p.m. (p. 327) | 37.8% | 37.8% (`15_`, `crashes_noon_to_6pm_pct`) |
| Hotspots (p. 316) | Km 15-19 13.2%; top 5 49.5%; Balintawak to Km 24: 31.7% of incidents, 41.8% of crashes; south of Km 12: 4.8% | identical (`17_`) |
| Miscalculation + braking distance (p. 319) | 78.1% of 4,943 crashes with a cause | 78.1% (`18_`, `miscalc_braking_top12_pct`). This is the card's top-12 list; over all 4,989 crashes with a cause it is 77.4% (`miscalc_braking_pct`), see `18b_`. |
| Tire breakdowns (p. 319) | 16,672, 42.3% | 42.3% (`18_`, `tire_share_of_breakdowns_pct`; counts in `18b_`) |
| Wet hours; crash ratio (pp. 323, 310) | 1,974 h (22.5%); 15.5 vs 13.1 per day, 1.18; same hour 1.01 (0.95-1.08) | identical (`19_`) |
| Breakdowns per day, wet vs dry (p. 323) | 103.7 vs 109.1 | identical (`19_`) |
| Rain days, like for like (pp. 303-304) | 401 days, 15 heavy; heavy −12.0%; light −0.4%; moderate −2.1%; crashes per million vehicles +6.3%; all incidents +0.2% | identical (`20_`, row all) |
| Jam speed and congestion index (pp. 275, 299, 305) | 2.74; 7.0 km/h at noon to 11.2 km/h at 5 a.m.; wet 8.7 vs dry 8.4 km/h | identical (`21_`; wet/dry in `jam_speed_wet_24h_kmh` / `jam_speed_dry_24h_kmh`). The incident page's pooled average gives 8.3 vs 8.4. |
| Response by service (p. 329) | AAP median 21 min (mean 29.3) over 10,825; patrol 9 min (10.9) over 1,987 | 21.0 (29.3) over 10,819; 9.0 (10.9) over 1,987 (`22_`). The 6-dispatch gap on AAP: the card's n counts every AAP deployment, while this query counts those with a usable response time. |
| Average Response Time KPI (p. 310) | 26.5 min, median 19, p90 52, 12,054 of 39,387 | identical (`22_`, `first_responder_*`) |
| Average Time to Clear (pp. 310, 330) | 60.9 min; crashes median 5 (p90 68); breakdowns median 47 (p90 149); coverage 34.9% (crashes 77.7%, breakdowns 29.5%) | 60.9; 5.0 (68.0); 47.1 (148.9); 34.9% (77.7%, 29.5%) (`23_`) |
| Injury clearance rule (p. 437) | 403 measured; check at 40 min; 39% (33-46%) past 83 min; 201 open; 95% by 168 min; mean 68 min, red | 403; 40; 38.8% (32.6-46.2%) past 83; 201; 168; 68.5 min, red (`24_`) |
| All accidents; breakdowns (pp. 436-437) | 3,879, 5 min, 40% past 41, 29 min green; 11,634, 47 min, 40% past 97, 74 min red | 3,879, 5, 39.7% past 41, 29.0 green; 11,634, 47.2, 40.0% past 96.9, 73.8 red (`24_`) |
| Delay CO₂ (pp. 332, 354) | 10,994 t (1.31%) from 3,357 blockages; 35 of 3 h or more = 77.7% | 10,994.3 t, 1.31%, 3,357, 35, 77.7% (`../m1_road_downtime/02_delay_co2_by_year.csv`) |

**Could not reproduce: p. 621.** It says "43 minutes … 41% … past 84 minutes … mean 70 minutes" for injury accidents. No
window gives these numbers: L12 gives 40 / 38.8% / 83 / 68.5, and the whole record gives 44 / 39.8% / 86 / 73.3
(`24_`, rows L12 and all). p. 621 should be changed to the p. 437 figures.

## 2. Per-year persistence of the reported patterns

"Persists" = the pattern holds in every full year 2022-2025. In the table, a value in **bold** is a year where the
pattern does not hold, and Verdict says whether it is systematic.

| Pattern (page) | 2022 | 2023 | 2024 | 2025 | 2026p (to 24 May) | Verdict | Source |
|---|---|---|---|---|---|---|---|
| Weekday traffic peak hour (veh/h) | **5 p.m.** (19,220) | **5 p.m.** (20,798) | 4 p.m. (21,459) | 4 p.m. (22,171) | 4 p.m. (22,186) | Afternoon peak (4-5 p.m.) every year. It moved from 5 to 4 p.m. in 2024 (as p. 276 says). | `10_` `weekday_peak_hour`, `weekday_peak_vph` |
| Weekend traffic peak hour | 4 p.m. | 3 p.m. | 4 p.m. | 3 p.m. | 3 p.m. | Mid-afternoon every year | `10_` `weekend_peak_hour` |
| Friday 4 p.m. cell (veh/h; rank of 168) | 20,442; 2 (Fri 5 p.m. top) | 21,950; 1 | 22,737; 2 (Sat 3 p.m. top) | 23,545; 1 | 22,713; 2 (Sat 3 p.m. top) | Systematic: always 1st or 2nd. The top cell is always Fri 4-5 p.m. or Sat 3 p.m. | `10_` `fri_16_vph`, `fri_16_rank_of_168`, `top_cell` |
| Busiest weekday / quietest | Fri / Sun | Fri / Sun | **Sat** / Sun | Fri / Sun | **Sat** / Sun | Fri or Sat busiest every year; Sunday quietest every year | `10_` `busiest_dow`, `quietest_dow` |
| Sunday vs Saturday | −20.4% | −22.0% | −20.6% | −21.0% | −18.3% | Systematic | `10_` `sun_vs_sat_pct` |
| Quietest hour | Mon 2 a.m. | Mon 2 a.m. | Mon 2 a.m. | Mon 2 a.m. | Sun 3 a.m. | Systematic | `10_` `quietest_cell` |
| December busiest month (entries/day) | Dec 352,466 | Dec 395,209 | Dec 383,058 | Dec 394,643 | n/a (no Dec) | **Systematic.** Dec is busiest in every full year, and in 2022, 2023 and 2025 all five busiest days fell in December (4 of 5 in 2024). | `11_` `busiest_month`, `busiest_month_per_day`, `top5_days_in_december` |
| July quietest month (p. 281) | **Jan** (Omicron) | **Jan** | **Sep** (Jul 2nd lowest, 335,650 vs 335,356) | Jul | Apr (Holy Week) | **Not systematic.** It holds only in 2025, so it should be worded as a 12-month result. | `11_` `quietest_month`, `jul_per_day` |
| Demand growth (entries/day, year on year) | – | +12.7% | +4.1% | +3.2% | 365,380/day | Growth every year, slowing each year | derived from `11_` `avg_daily_entries` |
| Top-3 plaza share (Bocaue Barrier, Balintawak, Harbor Link) | 50.4% | 51.8% (Balintawak 1st) | 52.0% | 50.8% | 51.0% | **Systematic**: the same three plazas carry 50-52% every year | `12_` `top3_plazas`, `top3_share_pct` |
| Holidays below normal (occurrences) | 19 of 21 | 20 of 21 | 19 of 20 | 18 of 21 | 8 of 9 | **Systematic** (84 of 92, or 91.3%, over the record). The exceptions are small working-day holidays: Labor Day 2022 +5.4%, Immaculate Conception 2024 +7.9%, Bonifacio Day 2025 +4.9%, and others under +3%. | `13_` `below_normal`, `holiday_occurrences`, `holidays_above_normal` |
| Median holiday dip | −10.0% | −12.6% | −18.0% | −15.1% | −24.7% | Every year | `13_` `median_dev_pct` |
| Good Friday | −52.4% | −50.7% | −48.8% | −49.2% | −56.2% | Systematic | `13_` `good_friday_pct` |
| All Saints' Day | −32.1% | −29.4% | −31.7% | −31.3% | – | Systematic | `13_` `all_saints_pct` |
| New Year's Day / Christmas Day | −28.2% / −4.0% | −17.9% / −12.3% | −29.1% / −27.6% | −37.3% / −23.9% | −40.6% / – | Always a dip, but its size varies | `13_` |
| Arena show nights at CDV/PH Arena exit: nights, raised, median uplift | 2 nights, 1 raised, +31.4% | 15, 14, +41.3% | 12, 11, +21.7% | 14, 13, +20.8% | 3, 3, +12.3% | **Systematic uplift** (42 of 46 nights raised). Its size varies: 2023 was the peak, 2024-2025 were about +21%. The drops are New Year's Eve countdowns (−29.2% in 2024, −26.6% in 2025) and FIBA 2023 (−24.0%). | `14_` `nights`, `nights_raised`, `median_uplift_pct`, `min_pct` |
| Clark nights at Dau, median uplift | +15.1% (3 nights) | +13.9% (2) | +9.7% (2) | +5.2% (2) | +6.0% (2) | Always positive (11 of 11) but shrinking. With 2-3 nights a year this is not a firm trend. | `14_` |
| Incident peak hour (weekday; weekend) | 3 p.m.; 3 p.m. | 3 p.m.; 3 p.m. | 3 p.m.; 3 p.m. | 3 p.m.; 3 p.m. | 3 p.m.; 3 p.m. | **Systematic** | `15_` `weekday_peak_hour`, `weekend_peak_hour` |
| Quietest incident hour (weekday) | 4 a.m. | 3 a.m. | 4 a.m. | 4 a.m. | 4 a.m. | Systematic | `15_` `weekday_quietest_hour` |
| Busiest / quietest incident day | Sat / Sun | Sat / Sun | Sat / Sun | Sat / Sun | Sat / Sun | **Systematic.** Friday is 2nd every year. | `15_` `busiest_dow`, `second_dow`, `quietest_dow` |
| Darkest heatmap cell | Sat 3 p.m. | Sat 3 p.m. | Sat 3 p.m. | Fri 3 p.m. | Fri 3 p.m. | Fri or Sat 3 p.m. every year | `15_` `darkest_cell` |
| Crash peak hour; crashes noon-6 p.m. | 3 p.m.; 37.5% | **4 p.m.**; 36.4% | 3 p.m.; 37.6% | 3 p.m.; 39.3% | 3 p.m.; 37.4% | Systematic (36-39% of crashes from noon to 6 p.m.) | `15_` `crash_peak_hour`, `crashes_noon_to_6pm_pct` |
| Incidents per day; breakdown share | 102.3; 87.7% | 101.8; 86.2% | 105.4; 87.9% | 116.4; 88.2% | 127.1; 89.6% | Breakdowns are 86-90% every year; incidents rose from 2024 (+3.5%/day in 2024, +10.4% in 2025) | `15_` `incidents_per_day`, `breakdown_share_pct` |
| Crashes peak in December (p. 313) | Dec (rank 1) | **Apr** (Dec 3rd) | **Nov** (Dec 2nd) | Dec (1st) | – | **Partly**: December is in the top 3 crash months every year but is the peak only in 2022 and 2025 | `16_` `busiest_crash_month`, `december_crash_rank` |
| Breakdowns highest March-May (pp. 313, 610) | May top; Mar-May +6.0% vs rest | **Aug** top; **−6.9%** | **Nov** top; **−0.7%** | **Oct** top; **−8.2%** | Mar top | **Not systematic.** It holds in 2022 and early 2026 only, and the record's growth inflates late-year months. It should be worded as a 12-month observation, not a seasonal rule. | `16_` `busiest_breakdown_month`, `mar_may_breakdowns_vs_rest_pct` |
| Top incident stretch (share of located incidents) | **Km 25-29** 14.0% (Km 15-19 3rd, 9.1%) | **Km 25-29** 12.6% (Km 15-19 2nd, 11.0%) | Km 15-19 14.0% | Km 15-19 13.2% | Km 15-19 13.3% | **Systematic concentration**: Km 12-29 holds the top 3 sections every year, and the top 5 sections hold 48-50% every year. Km 15-19 has been 1st only since 2024. | `17_` `top3_sections_share`, `km15_19_rank`, `km15_19_share_pct`, `top5_sections_share_pct` |
| Balintawak to Km 24: share of incidents / crashes | 27.9% / 22.1% | 28.3% / 27.6% | 32.7% / 35.1% | 31.7% / 39.9% | 31.6% / 41.1% | The concentration persists and has grown (the crash share nearly doubled from 2022) | `17_` `balintawak_to_km24_share_pct`, `balintawak_to_km24_crash_share_pct` |
| Human-error share of crashes | 92.4% | 92.7% | 90.4% | 90.4% | 85.6% | **Systematic** (86-93%) | `18_` `human_error_pct` |
| Miscalculation + braking distance (p. 319, 78.1%) | **44.8%** | **30.2%** | **60.5%** | 78.1% | 77.4% | **Not comparable across years**: a coding change. "Driver Error" was the top cause in 2022 (43.8%) and 2023 (58.8%) and fell to 5.6% in 2025, while "Miscalculation" rose from 14.6% to 45.4%. Report the human-error share instead (see §4). | `18_` `miscalc_braking_top12_pct`; `18c_` |
| Tire share of breakdowns | 40.2% | 39.7% | 41.5% | 42.4% | 41.5% | Systematic (about 4 in 10) | `18_` `tire_share_of_breakdowns_pct` |
| Wet-hour crash ratio: plain | 1.25 | 1.19 | 1.18 | 1.18 | 1.34 | Higher in wet hours every year | `19_` `plain_crash_ratio` |
| Wet-hour crash ratio: same hour of day (95% CI) | 1.04 (0.97-1.11) | 1.00 (0.94-1.07) | 0.98 (0.91-1.06) | 0.96 (0.90-1.02) | 1.28 (1.04-1.57), only 133 wet hours | **Systematic null**: no clear difference in any full year once the hour is fixed. The 2026p value rests on dry-season showers. | `19_` `same_hour_crash_ratio`, `same_hour_lo95`, `same_hour_hi95`, `wet_hours` |
| Heavy-rain days (≥ 30 mm) volume vs dry, like for like | −10.3% (3 days) | −1.5% (1 day) | −11.2% (8) | −19.3% (3) | none | Lower in each year with 3 or more heavy days. Per-year ranges were not computed (too few days). | `20_` `heavy_rain_volume_effect_pct`, `heavy_days` |
| Any-rain crashes per million vehicles vs dry | +0.5% | +12.5% | **−3.7%** | +17.8% | **−3.9%** | **Not consistent year to year.** The pooled +6.3% (p. 304) is driven by 2023 and 2025. | `20_` `any_rain_crash_rate_effect_pct` |
| Jam speed range across hours (km/h) | 7.6-12.2 | 7.1-11.0 | 7.2-10.6 | 7.1-10.7 | 6.9-12.0 (to 19 Apr) | **Systematic**: jams always crawl at about 7-12 km/h. The slowest hours are 10 a.m. to 5 p.m., and the fastest 2-5 a.m. | `21_` `slowest_hour_speed_kmh`, `slowest_hour`, `fastest_hour_speed_kmh`, `fastest_hour` |
| Congestion index | 2.70 | 2.78 | 2.73 | 2.74 | 2.72 | Flat every year | `21_` `congestion_index` |
| Jam speed wet vs dry (24-h mean) | 10.1 vs 9.5 | 8.6 vs 8.5 | 8.8 vs 8.5 | 8.6 vs 8.4 | 8.5 vs 8.4 | Rain never slows jams (systematic) | `21_` `jam_speed_wet_24h_kmh`, `jam_speed_dry_24h_kmh` |

Not computable per year:
- Rain-hour jam frequency (+4.0 points, Table 4.2.3B) and the San Simon flood reports (Table 4.2.3C). Both use the live
  Waze feed, which starts on 4 Aug 2026, after the toll record ends. One season only, so they cannot be tested for
  persistence.
- The weekend wet-hour ratios (Table 4.2.6) were not split by year.

## 3. Per-year persistence of the systematic inefficiencies

| Inefficiency (page) | 2022 | 2023 | 2024 | 2025 | 2026p | Verdict | Source |
|---|---|---|---|---|---|---|---|
| Incidents with a clearance time (pp. 310, 617; 34.9%) | 34.7% | 38.0% | 34.8% | 35.7% | 33.3% | **Systematic silo**: about two-thirds of incidents have no clearance time in every year | `23_` `overall_coverage_pct` |
| … crashes / breakdowns with a clearance time | 72.4% / 29.4% | 78.2% / 31.6% | 79.9% / 28.6% | 78.1% / 30.0% | 79.2% / 28.0% | Systematic. The breakdown log is the gap: only breakdowns with a deployments log can be timed. | `23_` `accident_coverage_pct`, `breakdown_coverage_pct` |
| Average Time to Clear (min) | 57.4 | 56.5 | 55.9 | 60.4 | 57.5 | Systematic | `23_` `overall_mttc_min` |
| Breakdown clearance, median / p90 (min) | 47.0 / 121.1 | 47.3 / 129.4 | 48.5 / 128.6 | 47.6 / 147.6 | 45.2 / 139.2 | Median flat at about 47 min; the p90 tail grew | `23_` `breakdown_median_min`, `breakdown_p90_min` |
| Injury accidents, clearance rule: check time (P50) / P80 (min) | 48 / 93 | 46 / 85 | 43 / 85 | 44 / 85 | 37 / 75 | **Systematic long tail.** Half are still open at about 40-48 min, and 20% run past about 85 min. | `24_` `check_at_p50_min`, `p80_min` |
| … chance an open one runs past P80 | 39.7% (33.9-46.6) | 40.9% (35.6-47.0) | 40.5% (34.6-47.5) | 39.6% (33.6-46.7) | 39.7% (29.9-52.7) | Stable, **but about 40% by construction**: S(P80)/S(P50) ≈ 0.20/0.50. Breakdowns give exactly 40.0% every year. So this figure cannot itself show persistence; cite the minutes and the mean instead. | `24_` `chance_past_p80_pct`, `chance_lo95_pct`, `chance_hi95_pct` |
| … mean clearance (KM restricted mean) vs 30/45-min target | 78.3, red | 67.7, red | 63.8, red | 77.7, red | 72.2, red | **Red in every year** | `24_` `mean_clearance_rmst_min`, `rag` |
| Breakdowns (last unit's departure), mean vs indicative 10/18 min | 66.7, red | 69.1, red | 67.9, red | 73.8, red | 69.1, red | Red every year (indicative) | `24_` |
| All accidents, mean | 36.9, amber | 31.7, amber | 28.8, green | 27.5, green | 30.2, amber | Improving, near the 30-min line | `24_` |
| Roadside assistance (AAP) vs patrol, median response (min) | 20 vs 10 (2.0×) | 20 vs 11 (1.8×) | 21 vs 7 (3.0×) | 21 vs 8 (2.6×) | 20 vs 9 (2.2×) | **Systematic.** AAP takes about twice as long or more every year. Patrol dispatches logged rose from 138-260 a year (2022-2024) to 1,708 in 2025, so the patrol median rests on few dispatches before 2025. | `22_` `aap_median_min`, `patrol_median_min`, `aap_to_patrol_median_ratio`, `patrol_dispatches` |
| First-responder response: mean / median (min); coverage | 23.3 / 20; 30.2% | 28.1 / 20; 32.7% | 26.3 / 21; 29.6% | 27.6 / 19; 31.2% | 24.2 / 18; 28.9% | Systematic, and coverage stays at about 30% | `22_` `first_responder_mean_min`, `first_responder_median_min`, `first_responder_coverage_pct` |
| Blockages of 3 h or more: share of delay CO₂ (p. 354, 77.7%) | 59.6% (13 blockages) | 66.0% (21) | 42.0% (22) | 64.3% (26) | 85.8% (15) | **Systematic in form, variable in size.** Fewer than 1% of blockages produce 42-86% of delay CO₂. | `../m1_road_downtime/02_` `long_share_of_delay_co2_pct`, `long_blockages_ge_180` |
| Blockages of 1 h or more: share of delay CO₂ | 86.3% | 88.7% | 82.6% | 89.4% | 95.0% | Systematic (83-95%) | `../m1_road_downtime/02_` `ge60_share_of_delay_co2_pct` |
| Incident concentration at Km 12-29 | see §2 | | | | | Systematic | `17_` |

## 4. Data-silo and coverage facts by year (numeric)

| Fact | 2022 | 2023 | 2024 | 2025 | 2026p | Source |
|---|---|---|---|---|---|---|
| Breakdowns with a deployments log (the only ones that can be timed) | 30.2% | 32.7% | 29.6% | 31.2% | 28.9% | `25_` `breakdown_with_deployment_log_pct` |
| Accidents whose site-cleared time is missing or not after the start | 27.4% | 21.5% | 20.0% | 21.8% | 20.6% | `25_` `accident_site_cleared_missing_or_not_after_start_pct` |
| Accidents with blockage_cleared = start (0-min default, no blockage logged) | 31.8% | 30.4% | 29.8% | 29.1% | 31.5% | `25_` `accident_blockage_0min_default_pct` |
| Accidents with blockage_cleared before the start (data error) | 8.1% | 2.7% | 1.6% | 2.5% | 1.4% | `25_` `accident_blockage_before_start_pct` |
| Toll entries with no NB/SB direction | 21.6% | 21.7% | 23.1% | 22.9% | 22.7% | `12_` `entries_without_nb_sb_pct` |
| Incident records missing direction | 0% (both tables) | 0% | 0% | 0% | 0% | `25a_` (every row is NB/SB/EB/WB or Tabang NB/SB) |
| Incident records missing km | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | `25_` `accident_km_missing_pct`, `breakdown_km_missing_pct` |
| Crash-cause vocabulary change ("Driver Error" share) | 43.8% | 58.8% | 23.1% | 5.6% | 3.4% | `18c_` `share_pct` |
| Days with suspiciously few incidents (< half the year's median) | 0 | 0 | 1 (24 Jul 2024: 51, the day after Typhoon Carina) | 1 (28 Oct 2025: 38) | 1 (19 Apr 2026: 0) | `25_` `low_incident_days`, `low_incident_day_list` |
| Calendar days without toll data | 0 | 0 | 0 | 0 | 0 | `25_` `days_without_toll_data` |
| Days with jam records | 365 | 365 | 364 | 352 | 107 (feed stops 19 Apr) | `21_` `days_with_jams` |

## 5. Notes for the manuscript

1. Systematic in every full year: afternoon traffic peak with Friday 4 p.m. / Saturday 3 p.m. on top; December busiest;
   three southern plazas about 51%; holidays below normal (91% of occurrences); Arena nights up at the venue exit;
   incidents at 3 p.m. and on Saturdays; Km 12-29 concentration; about 9 in 10 crashes from human error; about 4 in 10
   breakdowns tire-related; jams at 7-12 km/h with a flat congestion index; and no clear wet-hour crash effect once the hour
   is fixed.
2. Systematic inefficiencies in every full year: about 35% clearance coverage (breakdowns about 30%); injury-accident
   clearance red every year (P50 43-48 min, P80 about 85 min); roadside assistance at least 1.8× slower than patrol; a
   handful of long blockages producing most of the delay CO₂.
3. Not systematic, to be labelled as 12-month results only: July the quietest month; breakdowns highest from March to
   May; December the crash peak (true in 2 of 4 years); the any-rain crash-rate rise; the "78.1% miscalculation/braking"
   split (a coding change).
4. Fix p. 621 (43 / 41% / 84 / 70 min cannot be reproduced; use p. 437: 40 / 39% / 83 / 68 min).
