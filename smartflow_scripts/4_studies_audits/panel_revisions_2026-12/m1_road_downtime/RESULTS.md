# M1 (road side): lane-blockage "downtime" and KPI K9, 2022-2026

Panel comment M1 asks which metrics measure downtime. This folder covers the **road** sense, where a lane is out of
service because of an incident. The software-availability sense has no stored record, because no uptime monitor was
running (see `inv_C.md` M1).

All queries are read-only SELECTs, run with `../run_readonly.mts`. Periods:
- 2022 to 2025: calendar years.
- 2026p: 1 Jan to 24 May 2026, **partial** (the record ends on 24 May 2026).
- L12: 25 May 2025 to 24 May 2026, the manuscript's window.
- all: 1 Jan 2022 to 24 May 2026.

## What the record holds (`00_fields_check.sql`)

Accidents (`silver.nlex_accident_events_clean`, 21,321 rows):
- Each row has `event_start_date`, `blockage_cleared` and `site_cleared`.
- `blockage_cleared` is never NULL, but:
  - 6,471 rows have `blockage_cleared = event_start_date`. This is the export's default when no blockage was logged.
  - 740 rows are before the start (data errors).
  - 7 rows are over 24 hours.
  - The remaining 14,103 are lane blockages of 0-24 h.
  - Counts by accident type are in `00_fields_check.csv`, columns `blockage_equals_start`, `blockage_before_start`,
    `blockage_0_to_24h`, `blockage_over_24h`.
- **No column records how many lanes were blocked.** The export gives one lane per event (p. 453).

Breakdowns (`silver.nlex_breakdown_events_clean`):
- They have no blockage time at all. Their only end time is the last responding unit's departure.
- The integer `sloop` field (values 1-4, 38 NULL) is a lane position, not a count of lanes blocked.

So lane-hours blocked cannot be measured. `blocked_hours_1lane` assumes each blockage closed exactly one lane, which is
a lower bound. `lane_hours_mc2` counts multiple collisions as two lanes, the sandbox's own assumption (Table 4.2.24),
as an upper variant.

Definition used, the same as the delay-CO₂ model (`emissions-source.ts` `clearedIncidents`): a **lane-blocking
incident** is an accident with 0 < `blockage_cleared` − `event_start_date` ≤ 1,440 min.

## 1. Lane-blocking incidents per year (all accident types) — `01_lane_blockage_by_year_type.csv`, rows `ALL TYPES`

| Period | Accidents | Lane-blocking (share) | Median / p90 / mean blockage (min) | Blocked hours (1 lane each) | Lane-hours (multi-vehicle = 2) | Blockages ≥ 1 h | ≥ 3 h |
|---|---|---|---|---|---|---|---|
| 2022 | 4,608 | 2,771 (60.1%) | 5.0 / 38.0 / 14.1 | 650.6 | 773.2 | 143 | 13 |
| 2023 | 5,113 | 3,417 (66.8%) | 5.0 / 39.0 / 15.3 | 873.3 | 1,021.5 | 188 | 21 |
| 2024 | 4,661 | 3,194 (68.5%) | 5.0 / 43.7 / 16.3 | 868.5 | 1,005.6 | 207 | 22 |
| 2025 | 5,035 | 3,444 (68.4%) | 5.0 / 39.0 / 14.8 | 852.1 | 977.5 | 194 | 26 |
| 2026p (to 24 May) | 1,904 | 1,277 (67.1%) | 4.0 / 37.0 / 17.0 | 362.7 | 414.7 | 64 | 15 |
| L12 | 4,989 | 3,357 (67.3%) | 5.0 / 39.0 / 16.6 | 930.6 | 1,058.1 | 194 | 35 |
| all | 21,321 | 14,103 (66.1%) | 5.0 / 40.0 / 15.3 | 3,607.1 | 4,192.5 | 796 | 97 |

Column names in the CSV: `accidents`, `lane_blocking`, `lane_blocking_share_pct`, `median_blockage_min`,
`p90_blockage_min`, `mean_blockage_min`, `blocked_hours_1lane`, `lane_hours_mc2`, `blocking_ge_60min`,
`blocking_ge_180min`.

Units: minutes for durations; hours for the blocked totals. The L12 count (3,357) and the 35 blockages of 3 h or more
match pp. 354 and 441.

What the table shows:
- The typical blockage is short, a median of 5 min in every year.
- The p90 is about 40 min.
- There is a long tail, and it is stable year to year: 650-873 blocked hours a year (1.8-2.4 h of one lane closed per day in a full year).

## 2. By accident type — the same file, all type rows

Each cell gives lane-blocking count; median / p90 minutes; blocked hours (1 lane each).

| Accident type | 2022 | 2023 | 2024 | 2025 | 2026p | L12 | all |
|---|---|---|---|---|---|---|---|
| ALL TYPES | 2771; 5.0 / 38.0; 650.6 h | 3417; 5.0 / 39.0; 873.3 h | 3194; 5.0 / 43.7; 868.5 h | 3444; 5.0 / 39.0; 852.1 h | 1277; 4.0 / 37.0; 362.7 h | 3357; 5.0 / 39.0; 930.6 h | 14103; 5.0 / 40.0; 3607.1 h |
| Rear End | 1320; 4.0 / 16.0; 204.2 h | 1576; 4.0 / 19.5; 251.5 h | 1447; 5.0 / 22.0; 243.9 h | 1469; 4.0 / 19.0; 210.1 h | 487; 3.0 / 20.0; 65.4 h | 1341; 4.0 / 20.0; 195.0 h | 6299; 4.0 / 20.0; 975.0 h |
| Side Swipe | 521; 4.0 / 12.0; 60.6 h | 777; 4.0 / 16.0; 102.7 h | 717; 5.0 / 16.0; 103.5 h | 807; 4.0 / 11.0; 105.6 h | 299; 3.0 / 10.0; 26.2 h | 783; 4.0 / 10.0; 96.8 h | 3121; 4.0 / 14.0; 398.7 h |
| Multiple Collision | 494; 7.0 / 39.7; 122.7 h | 529; 7.0 / 42.2; 148.2 h | 476; 8.0 / 48.5; 137.1 h | 454; 7.0 / 40.0; 125.5 h | 173; 6.0 / 42.8; 52.0 h | 442; 7.0 / 40.0; 127.5 h | 2126; 7.0 / 42.0; 585.4 h |
| Self Accident | 218; 39.5 / 100.5; 181.9 h | 299; 39.0 / 106.2; 290.3 h | 290; 41.5 / 122.1; 279.7 h | 334; 34.5 / 123.3; 313.6 h | 165; 18.0 / 131.2; 178.1 h | 377; 29.0 / 138.8; 395.4 h | 1306; 37.0 / 116.5; 1243.6 h |
| Hit Toll Plaza Equipment | 97; 5.0 / 20.0; 24.0 h | 98; 5.0 / 24.0; 19.6 h | 99; 5.0 / 29.2; 27.1 h | 205; 5.0 / 14.6; 35.2 h | 70; 5.0 / 16.0; 11.8 h | 216; 5.0 / 15.0; 37.4 h | 569; 5.0 / 20.2; 117.5 h |
| Hit Objects On The Road | 43; 7.0 / 78.6; 16.9 h | 34; 9.5 / 51.1; 12.5 h | 74; 15.0 / 77.2; 36.3 h | 71; 9.0 / 63.0; 37.2 h | 44; 8.5 / 64.2; 18.7 h | 88; 9.5 / 72.8; 48.1 h | 266; 10.0 / 71.5; 121.5 h |
| Angle Collision | 40; 5.0 / 46.1; 9.3 h | 51; 6.0 / 49.0; 16.8 h | 28; 8.0 / 65.9; 14.1 h | 40; 3.0 / 42.0; 7.8 h | 14; 12.5 / 37.1; 3.9 h | 42; 4.5 / 40.0; 9.0 h | 173; 5.0 / 53.4; 51.8 h |
| Hit and Run | 15; 5.0 / 55.0; 5.3 h | 30; 6.0 / 51.1; 15.4 h | 31; 3.0 / 48.0; 8.7 h | 26; 3.0 / 39.0; 5.3 h | 10; 6.5 / 49.8; 3.9 h | 27; 5.0 / 42.8; 8.8 h | 112; 5.0 / 48.9; 38.6 h |
| Others | 13; 5.0 / 263.4; 20.0 h | 13; 32.0 / 125.8; 12.5 h | 16; 28.0 / 76.5; 9.6 h | 24; 7.5 / 45.9; 7.3 h | 9; 5.0 / 29.4; 2.1 h | 22; 9.5 / 48.0; 7.4 h | 75; 10.0 / 78.8; 51.4 h |

The smaller types (Head-On, Hit Pedestrian, Hit Animal, Pedestrian/Passenger Fell) are in the CSV. Each has fewer than
10 blockages a year.

**Self accidents are the systematic source of long road downtime.**
- They are about 10% of lane-blocking incidents every year, but have a median blockage of about 35-42 min against 4-8
  min for collisions (2026p: 18).
- They account for 28-37% of all blocked hours in every full year (2022 28.0%, 2023 33.2%, 2024 32.2%, 2025 36.8%;
  2026p 49.1%; all years 34.5%). These shares are derived from the `blocked_hours_1lane` of the Self Accident row ÷ the
  ALL TYPES row.
- They produce 64 of the 97 blockages of 3 h or more (`blocking_ge_180min`, row all).

Rear-end collisions are the most numerous, but their blockages are short (median 4 min, p90 about 20 min).

## 3. Share of delay CO₂ from long blockages — `02_delay_co2_by_year.csv`

This reproduces `emissions-source.ts` `delayCarbon()` with per-period exposure. The model is idling in a deterministic
queue: kg = (veh/h ÷ 60) × T² / 2 × class-mix idling rate, where T is the blockage in minutes.

| Period | Corridor CO₂ (t) | Lane-blocking incidents | Delay CO₂ (t) | Share of corridor CO₂ | Blockages ≥ 3 h | Their share of delay CO₂ | Blockages ≥ 1 h | Their share |
|---|---|---|---|---|---|---|---|---|
| 2022 | 687,084 | 2,771 | 3,802.4 | 0.55% | 13 | 59.6% | 143 | 86.3% |
| 2023 | 767,608 | 3,417 | 6,611.0 | 0.86% | 21 | 66.0% | 188 | 88.7% |
| 2024 | 803,423 | 3,194 | 4,440.8 | 0.55% | 22 | 42.0% | 207 | 82.6% |
| 2025 | 834,674 | 3,444 | 6,820.4 | 0.82% | 26 | 64.3% | 194 | 89.4% |
| 2026p | 337,026 | 1,277 | 5,696.8 | 1.69% | 15 | 85.8% | 64 | 95.0% |
| L12 | 838,642 | 3,357 | 10,994.3 | 1.31% | 35 | 77.7% | 194 | 93.3% |
| all | 3,429,815 | 14,103 | 26,948.2 | 0.79% | 97 | 64.6% | 796 | 88.7% |

Column names: `corridor_co2_t`, `lane_blocking_incidents`, `delay_co2_t`, `delay_share_of_corridor_pct`,
`long_blockages_ge_180`, `long_share_of_delay_co2_pct`, `blockages_ge_60`, `ge60_share_of_delay_co2_pct`.

The L12 row matches pp. 332 and 354 exactly. The pattern persists in every year: well under 1% of blockages (those of
3 h or more) cause 42-86% of the delay CO₂, and blockages of 1 h or more cause 83-95%. The 77.7% on p. 354 is a 12-month
value; across years it ranges from 42.0% to 85.8%.

Small unreconciled point: p. 441 says 94% of the avoided CO₂ comes from "174 incidents that blocked a lane for an hour
or more". The record has 194 blockages of 60 min or more in L12 (`01_`, `blocking_ge_60min`). This count is the
emissions-prescriptive card's own; its basis was not re-traced here.

## 4. KPI K9, exact definition and value

**Definition.**
- Table 3.6.5, p. 168: "K9 MTTC, SO3: Mean, median and p90 of clearance times by type (site-cleared for accidents, last
  unit's departure for breakdowns) and of lane-blockage times, with coverage. Unit: min, %. Target: Baseline (reported in
  Chapter 4). Lagging."
- Table 3.6.2, p. 164: MTTC_k = mean of Tᵢ over Iₖ*, the type-k incidents with valid start and end; coverage =
  |Iₖ*| / |Iₖ|. "The MTTC is reported with the median and 90th percentile, and lane-blockage duration is reported
  separately."
- RAG on the Kaplan-Meier restricted mean: accidents green ≤ 30 min, amber ≤ 45 min; breakdowns green ≤ 10, amber ≤ 18
  (indicative).
- p. 210: durations outside 0-1,440 min are excluded, and coverage is reported.

**Reported in Ch4?**
- Clearance part: yes. p. 310 gives 60.9 min, crashes median 5 (p90 68), breakdowns median 47 (p90 149), coverage 34.9%.
  pp. 436-437 give the RAG (injury accidents 68 min red, all accidents 29 green, breakdowns 74 red).
- **Lane-blockage part: no.** Only counts appear (3,357 blockages, 35 of 3 h or more; pp. 354, 441).

**Computed K9.** Clearance figures come from `../m3_patterns/23_clearance_coverage_by_year.csv` and the RAG from
`../m3_patterns/24_clearance_tail_km_by_year.csv`. Lane-blockage figures come from `01_lane_blockage_by_year_type.csv`,
rows ALL TYPES (valid = 0 < T ≤ 1,440; coverage = `lane_blocking_share_pct`).

| Period | Accident clearance mean / median / p90 (coverage) | Breakdown clearance mean / median / p90 (coverage) | **Lane blockage mean / median / p90 (coverage)** | KM mean and RAG: all accidents; injury; breakdowns |
|---|---|---|---|---|
| 2022 | 33.5 / 10.0 / 78.0 (72.4%) | 65.7 / 47.0 / 121.1 (29.4%) | **14.1 / 5.0 / 38.0 (60.1%)** | 36.9 amber; 78.3 red; 66.7 red |
| 2023 | 27.4 / 7.0 / 64.1 (78.2%) | 68.0 / 47.3 / 129.4 (31.6%) | **15.3 / 5.0 / 39.0 (66.8%)** | 31.7 amber; 67.7 red; 69.1 red |
| 2024 | 27.3 / 7.0 / 66.7 (79.9%) | 66.9 / 48.5 / 128.6 (28.6%) | **16.3 / 5.0 / 43.7 (68.5%)** | 28.8 green; 63.8 red; 67.9 red |
| 2025 | 26.1 / 5.0 / 64.0 (78.1%) | 72.4 / 47.6 / 147.6 (30.0%) | **14.8 / 5.0 / 39.0 (68.4%)** | 27.5 green; 77.7 red; 73.8 red |
| 2026p | 27.5 / 5.0 / 67.0 (79.2%) | 67.3 / 45.2 / 139.2 (28.0%) | **17.0 / 4.0 / 37.0 (67.1%)** | 30.2 amber; 72.2 red; 69.1 red |
| L12 | 27.2 / 5.0 / 68.0 (77.7%) | 72.2 / 47.1 / 148.9 (29.5%) | **16.6 / 5.0 / 39.0 (67.3%)** | 29.0 green; 68.5 red; 73.8 red |

Column names:
- `23_`: `accident_mean_min`, `accident_median_min`, `accident_p90_min`, `accident_coverage_pct`, and the matching
  `breakdown_*` columns.
- `24_`: `mean_clearance_rmst_min`, `rag`.
- `01_`: `mean_blockage_min`, `median_blockage_min`, `p90_blockage_min`, `lane_blocking_share_pct`.

Overall MTTC (both types, valid-n weighted; `23_` `overall_mttc_min` and `overall_coverage_pct`):
- 57.4 min (34.7%) in 2022, 56.5 (38.0%) in 2023, 55.9 (34.8%) in 2024, 60.4 (35.7%) in 2025, 57.5 (33.3%) in 2026p.
- L12: 60.9 min (34.9%).

Caveat on lane-blockage coverage: the 32-40% of accidents without a positive blockage time are mostly
`blockage_cleared = start` (29-32% a year; `../m3_patterns/25_` `accident_blockage_0min_default_pct`). The record cannot
tell "no lane blocked" apart from "not logged".

## 5. Suggested road-downtime metrics for the manuscript (all computable from the data above)

- Lane-blocking incidents per year, with median and p90 blockage (K9 lane part).
- Blocked hours a year: a 1-lane lower bound, until NLEX logs the number of lanes blocked.
- Blockages of 1 h or more and of 3 h or more, and their share of delay CO₂ (K8 tail).
- Lane-blockage coverage: the share of accidents with a positive blockage time.
