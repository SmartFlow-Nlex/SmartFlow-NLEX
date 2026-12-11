# C2: Why crashes concentrate at the south and north ends, measured as rates

Panel comment C2: *"Explain why car accidents happen most often in the South and North based on YOUR ANALYTICS,
not just the records."*

A count map cannot answer this on its own. A stretch can have more crashes simply because more vehicles drive it.
This folder divides each stretch's crashes by the **vehicle-km driven on it**, so the two ends and the middle are
compared per unit of travel. The rates are then set beside:
- the access points per km;
- the crash type, location, severity and time-of-day mix;
- the GWR and forecast models already in the system.

All queries are read-only SELECTs, run with `../run_readonly.mts`.

**Same SQL as the dashboard.** `10_`, `11_` and `12_*.sql` are written by `../dump_sql.mts` from the builders in
`Back-End/src/services/incident-exposure.service.ts`. The dashboard endpoint `/api/incident/exposure-rates` runs
the same SQL. On 11 Dec 2026 the files were re-dumped and their checksums did not change.

**Derived files.** `../postprocess.mts` writes the `30_`–`32_` CSVs from those query results. It uses the same
interval and test functions as the endpoint (`Back-End/src/lib/stats-exact.ts`).

**Units:**
- Rates are crashes per 100 million vehicle-km (100M veh-km).
- Vehicle-km is two-way unless a direction is named.
- Km values are official km posts, binned as on the Hotspots by Km Segment card.
- Lengths and per-km figures use measured km (`lib/km-post.ts`).

## 1. Window and records (`11_exposure_coverage.sql` → `11_exposure_coverage.csv`)

- **Window:** 2022-01-01 to 2026-05-24, 1,605 days (`window_from`, `window_to`). This is the span the accident and
  toll records both cover.
- **Accidents in the window:** 21,321 (`accidents_in_window`). This equals all of `silver.nlex_accident_events_clean`
  (`accidents_all_time` = 21,321).
- **Used:** 18,267 (`mainline_used`): northbound 9,164 (`used_nb`), southbound 9,103 (`used_sb`). These are mainline
  accidents from Km 12 onward with a carriageway.
- **Records with no direction:** 0 (`no_direction`).
- **Set aside:**

  | Reason | Records | Column |
  |---|---|---|
  | Harbor Link (EB/WB) | 1,941 | `harbor_link_eb_wb` |
  | Logged as "Tabang NB" / "Tabang SB" (no single carriageway) | 60 | `other_direction_label` |
  | Mainline, south of Km 12 | 1,053 | `mainline_south_of_km12` |
  | Mainline, no km | 0 | `mainline_no_km` |

- **Km 85–87 left out of the totals.** This stretch has no usable vehicle-km (see §2). Its 107 crashes are left out
  of the section and corridor totals (`10_exposure_rates.csv`, corridor row `crashes_left_out` = 107).
  - The corridor rate therefore rests on 18,160 crashes over 73.23 km (`30_…csv`, corridor/Both, `crashes`,
    `length_km`).
  - 18,267 − 107 = 18,160.

## 2. Method

**Crash count.** Accidents per 5-km stretch and direction, on the km posts of the Hotspots card.

**Sections** follow the lane count in `lib/nlex-lanes.ts` (OpenStreetMap `lanes` tags, read 2026-10-03):

| Section | Km posts | Lanes per direction | Lane-count change |
|---|---|---|---|
| South | Km 12–29 | 4 | — |
| Middle | Km 30–64 | 3 | 4 → 3 at measured km 32.69 (Tabang) |
| North | Km 65–87 | 2 | 3 → 2 at measured km 65.78 (San Fernando) |

**Vehicle-km (the conservation count).** This is the Scenario Sandbox method (`sandbox-demand.service.ts`), applied
to the whole window.
- **The rule.** Along a carriageway, the vehicles passing a point = everyone who joined before it − everyone who
  left before it.
- **Joins:**
  - paid open-system entries;
  - ticketed closed-system starts (`gold.fact_traffic_hourly_origin`; "No Ticket" excluded);
  - SCTEX/TPLEX/SFEX feeders, which join southbound at the SCTEX junction.
- **Leaves:**
  - paid closed-system exits. The Bocaue Barrier's exit fares are through traffic, not vehicles leaving.
  - Open-system exits are free and unrecorded. They are estimated by the round trip: as many leave at a plaza in
    one direction as join it in the other. Northbound trips into SCTEX are estimated the same way.
- **Southbound** is pinned to the one point where the whole carriageway pays: the Bocaue Barrier southbound count,
  94,359,482 (`12_flow_check.csv`, `kind = scale`, `barrier_sb_count`).
  - Ticketed starts north of the barrier are scaled by 1.4152 (`sb_start_scale`), so the flow arrives at the
    barrier with its own count.
  - South of the barrier the flow is that count + joins − leaves.
- **Per stretch.** Flows are piecewise constant between interchanges (`12_flow_check.csv`, `kind = piece`,
  `vehicles`). Each flow is multiplied by its overlap with the stretch in measured km.
- **Usable vs not usable.** A stretch is usable only if the running count stays above zero in both directions.
  Km 85–87 fails: northbound reaches −5,051,227 (`10_exposure_rates.csv`, bin 85 NB, `min_flow_vehicles`), because
  the round-trip estimate of NB trips into SCTEX (32,940,297, `12_flow_check.csv`, plaza `sctex` NB
  `leaves_estimated`) exceeds the flow.

**Rate and interval.**
- Rate = crashes ÷ vehicle-km × 10⁸.
- The 95% interval is the exact (Garwood) Poisson interval of the crash count, with exposure treated as known.

**Access points per km.** On/off ramps in the stretch (`silver.nlex_exit_reference`; the barrier is not counted),
divided by its measured length. "Both" adds the ramps of the two carriageways (`04_access_points.sql` lists which
exits have which ramps).

**Type groups** (`type_of_event`): Rear End, Side Swipe, Multiple Collision, Self Accident, Hit Toll Plaza
Equipment, and Other (all remaining types; counts in `01_accident_overview.csv`).

**Other mixes:**
- **Severity:** Fatal if any fatality, Injury if any injury, else PDO.
- **Location:** the record's `location` field.
- **Night:** 21:00–05:59.
- **Peak:** 06:00–09:59 and 16:00–19:59.

### Flow checks (`12_flow_check.csv`, `vehicles` / `vehicles_per_day`)

| Point | Vehicles | Per day |
|---|---|---|
| Northbound, leaving Balintawak (piece 12–13.63) | 100,243,690 | 62,457 |
| Northbound, at the barrier (piece 27.2–27.82) | 74,772,710 | 46,587 |
| Northbound, after San Fernando (piece 65.78–72.78) | 38,217,661 | 23,812 |
| Southbound, at the barrier (piece 27.2–27.82) | 94,359,482 (= the barrier count) | 58,791 |
| Southbound, arriving at Balintawak (piece 12–13.63) | 123,026,972 | 76,652 |

Without the anchor, southbound at the barrier would be 44,741,113 (`vehicles_unanchored`), less than half the
barrier's own count. The ticket record alone under-counts southbound.

## 3. Rates by section (`30_exposure_rates_with_ci.csv`, level = section / corridor)

Both directions:

| Section | Crashes (`crashes`) | Veh-km/day (`vehicle_km_per_day`) | Rate per 100M veh-km (`rate_per_100m_vkm`) | 95% CI (`ci95_lo`–`ci95_hi`) | Access pts/km (`ramps_per_km`) |
|---|---|---|---|---|---|
| South, Km 12–29 (18.75 km) | 8,286 | 2,286,021 | **225.8** | 221.0–230.8 | 1.60 |
| Middle, Km 30–64 (35.03 km) | 6,017 | 3,103,062 | **120.8** | 117.8–123.9 | 0.485 |
| North, Km 65–84 usable (19.45 km) | 3,857 | 1,111,853 | **216.1** | 209.4–223.1 | 0.823 |
| Whole corridor (73.23 km) | 18,160 | 6,500,936 | 174.0 | 171.5–176.6 | 0.86 |

**Both ends are well above the middle.**
- South ÷ Middle = 1.87×. North ÷ Middle = 1.79×.
- Neither end's interval overlaps the Middle's.

**Exposure vs rate.** Crash density (`crashes_per_km`) splits into two factors: traffic per km and crashes per
vehicle-km. Traffic per km = `vehicle_km_per_day` ÷ `length_km`.

| Section | Crashes per km | Traffic per km (two-way, per day) | Rate |
|---|---|---|---|
| South | 441.9 | 121,921 | 225.8 |
| Middle | 171.8 | 88,583 | 120.8 |
| North | 198.3 | 57,165 | 216.1 |

- **South:** crashes per km are 2.57× the Middle's. That is 1.38× from more traffic per km times 1.87× from a
  higher rate. The South's lead is **both** more travel and riskier travel.
- **North:** crashes per km are 1.15× the Middle's, even though it carries only 0.65× the traffic per km. The
  North's concentration is **entirely a rate effect**: each vehicle-km there is 1.79× as likely to end in a crash.

**By direction** (`direction` = NB / SB):

| Section | NB rate (95% CI) | SB rate (95% CI) |
|---|---|---|
| South | 229.4 (222.0–236.9) | 223.1 (216.7–229.6) |
| Middle | 154.3 (149.0–159.7) | 96.8 (93.3–100.5) |
| North | 313.2 (300.3–326.6) | 153.2 (145.9–160.7) |
| Corridor | 207.2 (203.0–211.5) | 150.0 (146.9–153.1) |

The direction gap rests on the southbound anchoring. See §5 before reading anything into NB vs SB.

## 4. Stretches that drive the ends (`30_exposure_rates_with_ci.csv`, level = bin)

| Stretch, direction | Crashes | Rate (95% CI) | At toll plaza (`share_toll_plaza_location_pct`) | Notes |
|---|---|---|---|---|
| Km 25–29 SB (Bocaue Barrier) | 2,208 | 393.1 (376.9–409.8) | 42.3% | rear end 37.2%, side swipe 35.7% |
| Km 65–69 NB (San Fernando) | 921 | 482.0 (451.3–514.1) | 44.1% | highest rate of any stretch; NB drops from 3 lanes to 2 here |
| Km 80–84 NB (Angeles–Dau) | 533 | 332.1 (304.5–361.5) | 19.5% | |
| Km 45–49 NB (Pulilan) | 878 | 294.1 (275.0–314.2) | 8.4% | rear end 50.6% |
| Km 12–14 NB (Balintawak) | 976 | 283.6 (266.1–302.0) | 9.6% | side swipe 35.8% |
| Km 40–44 Both (lowest) | 490 | 69.3 (63.3–75.7) | 0% | no interchange (`ramps_per_km` = 0) |
| Km 35–39 Both | 657 | 72.5 (67.0–78.2) | 15.1% | |

The two hottest stretches are toll plazas where a whole carriageway stops or merges:
- **Km 25–29 Both:** 36.7% of crashes at the plaza.
- **Km 65–69 Both:** 37.0% at the plaza.

The quietest stretches (Km 35–44, Km 60–64) have few or no access points.

## 5. Sensitivity to the southbound exposure (`32_sensitivity_sb_exposure.csv`)

Both-direction rate per 100M veh-km (`rate_per_100m_vkm`) under three ways of setting southbound vehicle-km
(usable stretches only):

| Variant (`variant`) | South | Middle | North |
|---|---|---|---|
| `sb_barrier_anchored` (served) | 225.8 | 120.8 | 216.1 |
| `sb_unanchored` (ticket record only) | 302.3 | 163.2 | 280.5 |
| `sb_equals_nb` (SB flow = NB flow) | 257.9 | 144.8 | 274.7 |
| NB only (no SB assumption) | 229.4 | 154.3 | 313.2 |

**What holds:**
- Both ends beat the Middle under every variant, and in every direction taken alone.
- The southbound rates under each variant are in the CSV:
  - South > Middle in all three.
  - North > Middle in all three.

**What does not hold:**
- **NB vs SB.** With the ticket-only exposure, South SB becomes 405.7, above NB. Direction differences should not
  be claimed from these rates.
- **The exact size of the gap.** South ÷ Middle runs from 1.49 (NB only) to 1.87 (served). North ÷ Middle runs
  from 1.72 (unanchored) to 2.03 (NB only).

## 6. Crash mix by section (`30_…csv`; tests in `31_section_mix_tests.csv`)

Share of each section's crashes, both directions (`share_*_pct`), with the type rate per 100M veh-km
(`rate_*_per_100m_vkm`) in brackets:

| Type | South | Middle | North |
|---|---|---|---|
| Rear end | 38.9% (87.9) | 41.2% (49.8) | 42.8% (92.5) |
| Side swipe | **26.9% (60.8)** | 16.4% (19.8) | 14.9% (32.2) |
| Multiple collision | 9.6% (21.6) | 13.0% (15.7) | **17.9% (38.7)** |
| Self accident | 8.6% (19.5) | 14.2% (17.2) | 12.1% (26.1) |
| Hit toll plaza equipment | 5.3% (12.0) | 3.5% (4.2) | 6.4% (13.9) |
| At a toll plaza (location) | 17.8% | 9.1% | 19.8% |
| Injury or fatal (`share_injury_or_fatal_pct`) | 9.3% | 15.0% | 13.8% |
| Fatal crashes (`fatal`) | 22 | 18 | 18 |
| Night 21:00–05:59 (`share_night_pct`) | 24.0% | 25.3% | 14.7% |
| Peak hours (`share_peak_pct`) | 34.6% | 37.4% | 44.7% |

**Chi-square tests** (`31_section_mix_tests.csv`, `statistic`, `df`, `pValue`):

| Test | χ² | df | p | Cells with expected count < 5 |
|---|---|---|---|---|
| Type mix × section | 658.4 | 10 | 5.3 × 10⁻¹³⁵ | 0 |
| Severity mix × section | 124.6 | 4 | 5.4 × 10⁻²⁶ | 0 |

## 7. The explanation, from these numbers

1. **The South is both busy and risky.** It carries the most traffic per km (121,921 vehicles a day, two-way) and
   has a crash rate 1.87× the Middle's.
   - Its distinctive crash is the **side swipe**: 26.9% of its crashes, at 3.1× the Middle's rate per vehicle-km
     (60.8 vs 19.8).
   - Side swipes are lane-change conflicts. The South has the most access points per km (1.60, vs the Middle's
     0.485): Balintawak, Harbor Link, Valenzuela, Meycauayan, Marilao and CDV come within 15 km of each other.
     That is 0.8 ramps per km on each carriageway (`ramps_per_km`, NB and SB), one merge or diverge about every
     1.25 km, plus the Bocaue Barrier.
   - The barrier stretch alone (Km 25–29 SB) has 2,208 crashes, 42.3% of them at the plaza.
   - Injury share is the lowest of the three (9.3%). Low-speed, weaving, queue-and-merge collisions fit that
     pattern.
2. **The North is risky without being busy.** It carries 0.65× the Middle's traffic per km but has 1.79× the
   Middle's rate.
   - Its distinctive crashes are **rear ends and multiple collisions** (42.8% and 17.9%; rates 92.5 and 38.7 vs
     the Middle's 49.8 and 15.7). These are queue crashes.
   - It is the only section with **2 lanes per direction**. Northbound drops from 3 lanes to 2 at San Fernando.
     The San Fernando NB stretch (Km 65–69) has the highest rate on the corridor, 482.0, and 44.1% of its crashes
     are at the toll plaza.
   - North crashes are more concentrated in daytime and peak hours: night 14.7%, peak 44.7%. That fits
     demand-driven queues at plazas and the lane drop.
3. **The Middle is the long, plain section.** It has 3 lanes, few access points (0.485 per km), and stretches with
   no interchange at all (Km 40–44, 50–54, 60–64 have `ramps_per_km` = 0). It has the lowest rate.
   - Its crashes are more often self accidents (14.2%) and more often injure (15.0%). That is the signature of
     higher-speed, free-flowing travel.
   - Fewer crashes, but each one more likely to hurt someone.

**This is association across 16 stretches and 3 sections, not a controlled experiment.**
- Access points, plazas, lane drops and traffic all vary together along the road.
- The data cannot separate their effects stretch by stretch.

## 8. What the models in the system say (`20_gwr_coefficients.sql`, `21_model_metadata.sql`)

### GWR

**What was fitted** (`gold.ml_incident_spatial_coefficients`, latest run 2026-11-15, `trained_at`):
- Response: each of the 20 exits' mean daily incident rate. This counts **accidents and breakdowns together**: every
  event is assigned to its nearest exit (`incident-spatial.service.ts`).
- Factors: the exit's access-point count, its mean log daily volume, and its km.
- Coefficients are on the log scale, per unit of each factor.

| Factor (`variable`) | Mean coefficient (`coefficient`, summary row) | Range (`min_coef`–`max_coef`) | Positive at (`n_positive`) | Significant, \|t\| > 1.96 (`n_significant`) |
|---|---|---|---|---|
| access_count | 0.3789 | 0.1974–0.7857 | 20 of 20 | 11 (Tabang Guiguinto to Sta. Ines) |
| mean_log_volume | 0.3143 | 0.2614–0.4691 | 20 of 20 | 5 (San Simon to Dau) |
| km | −0.0020 | −0.0136 to 0.0060 | 9 of 20 (southern exits; none significant) | 4 (Angeles, Dau, SCTEX, Sta. Ines; all negative) |
| intercept | −2.473 | −4.9787 to −1.5208 | — | — |

**Reading the access_count effect.**
- One more access point at an exit goes with a higher incident rate everywhere: exp(0.197) − 1 = +22% at
  Balintawak, up to exp(0.786) − 1 = +119% at Sta. Ines.
- The effect is significant from Tabang Guiguinto northward, and grows toward the north end. This agrees with §7:
  access and merging matter, and matter more where the road narrows.

**The GWR's own scoring** (`21_model_metadata.csv`, `spatial_gwr` → `metrics`):
- Bandwidth 0.7 (`bandwidth`). In-sample MAE 2.061 incidents/day (`MAE`).
- Leave-one-exit-out MAE (`loocv_comparison`):

  | Model | LOOCV MAE (incidents/day) |
  |---|---|
  | GWR | 2.850 |
  | Global Poisson GLM | 3.194 |
  | Mean of the other exits | 2.901 |
  | Mean of the 2 nearest exits | **1.533** |

- `loocv_beats_best_baseline` = false. The GWR **does not predict** an exit better than its two neighbours do.
- So the coefficients are a description of the record, not a validated model. The breakdowns in its response also
  make it a weaker test for accidents than the rates in §3.

### Feature importance

**Daily incident forecast** (`ml_training_metadata`, 2026-11-15, champion RandomForest, series "blended"). This is
what `/api/incident/predictive` sends as `featureImportance` (`21_model_metadata.csv`, `incident_forecast`):

| Feature | Plain name | Importance |
|---|---|---|
| log_volume | Traffic volume that day (log) | 0.2399 |
| roll_mean_7 | Average incidents, last 7 days | 0.1614 |
| volume_ratio_7 | Traffic vs its 7-day average | 0.1252 |
| lag_1 | Incidents the day before | 0.1173 |
| roll_mean_14 | Average incidents, last 14 days | 0.0500 |
| lag_7 | Incidents a week before | 0.0496 |
| roll_mean_28 | Average incidents, last 28 days | 0.0387 |
| doy_sin3 | Time of year (4-month cycle) | 0.0299 |
| lag_364 | Incidents on the same weekday a year before | 0.0286 |
| doy_sin1 | Time of year (yearly cycle) | 0.0271 |

- The remaining 15 features sum to 0.1323 (all 25 sum to 1).
- **Impurity importance has no sign.** It shows how much the forest split on a feature, not whether the feature
  raises or lowers incidents.
- What it does show is that **traffic volume is the forecast's single biggest input**. Exposure drives day-to-day
  counts, which is why §3 divides by it.

**Accident-only forecast** (`ml_training_metadata_accident`, champion Poisson GLM with no volume and no weather).
- It stores the absolute coefficient: dow_5 0.449, dow_4 0.375, is_holiday 0.209, dow_3 0.191, all_saints 0.171,
  holiday_eve 0.156 …
- The sign is lost in storage, so it is not drawn.

## 9. Limits

- **Open-system exits and NB trips into SCTEX/TPLEX are estimated**, not counted. The estimate is the round trip.
- **Toll rows with no direction** or "NB/SB" are split half to each direction.
- **"No Ticket" closed-system trips** have no known start and are left out of the joins.
- **Plaza positions.** Each plaza's joins and leaves sit at its interchange km, not at its ramps.
- **Southbound north of the barrier** rests on scaling the ticket record by 1.4152. Direction comparisons are
  therefore uncertain (§5).
- **Km 85–87** has no usable exposure and is excluded from the totals.
- **The interval** covers the randomness of the crash count only, not error in the vehicle-km.
- **Lane counts** are volunteer OpenStreetMap data (`lib/nlex-lanes.ts`).

## 10. In the system

**Endpoint: `GET /api/incident/exposure-rates`.**
- Controller: `Back-End/src/controllers/incident-exposure.controller.ts`. Service: `getExposureRatesFromDb()`.
- The result is cached 6 h server-side. Route cache: `/api/incident/*`.
- Returns 503 if the database is unreachable.
- Fields per row: `ratePer100mVkm`, `ci95`, `crashes`, `vehicleKm`, `rampsPerKm`, `types`, `severity`, `location`,
  `night`, `peak`, `exposureReliable`, `leftOut`.
- The response also carries `coverage`, `method` and `limits`.

**Card: Incident → Descriptive → "Crash Rate per 100M Vehicle-km by Section and Direction"**
(`Front-End-Dashboard/components/dashboard/CrashExposureRatesCard.tsx`). It sits full width, right after the
Hotspots by Km Segment / Top Accident Causes pair.
- **Controls:** a NB / SB / Both selector, and a View menu (Sections / 5-km stretches).
- **Chart:** bars with 95% CI whiskers, plus a dashed line at the corridor rate.
- **Table:** rate (CI), crashes, veh-km/day, access points per km, type shares (shaded where above the corridor's
  share), toll-plaza share, injury-or-fatal share, night share.
- **Text:** the coverage caption, an ⓘ with the method, limits and window, and a computed insight.

**Card: Incident → Predictive → "What the Incident Models Weigh"**
(`Front-End-Dashboard/components/dashboard/IncidentRiskDriversPanel.tsx`), under the hotspot grid.
- **GWR half:** each exit's local effect as exp(coefficient) − 1, with a Factor selector. Significant exits are
  solid; the rest are faded.
- **GWR scoring:** the per-factor positive/significant counts, and the LOOCV line against the best baseline.
- **Forecast half:** the top 10 features with plain names and the "no sign" note.
- **Why not CorridorRiskModelsPanel:** it was not mounted, because its hotspot grid repeats `PredictiveCorridorChart`.

## Files

| File | What it holds |
|---|---|
| `00_schema.sql/.csv` | Columns of the tables used |
| `01_accident_overview.sql/.csv` | Accident record by direction, type, severity, cause; window |
| `02_direction_by_km.sql/.csv` | Direction labels along the km |
| `03_plaza_totals.sql/.csv` | Toll totals per plaza, role and direction |
| `04_access_points.sql/.csv` | Which exits have which ramps |
| `10_exposure_rates.sql/.csv` | **The served query**: stretch, section and corridor rows |
| `11_exposure_coverage.sql/.csv` | Window and record accounting |
| `12_flow_check.sql/.csv` | Flow pieces, plaza joins and leaves, SB scale factor |
| `20_gwr_coefficients.sql/.csv` | GWR coefficients, latest run, with a per-variable summary |
| `21_model_metadata.sql/.csv` | GWR metrics, forecast feature importance |
| `30_exposure_rates_with_ci.csv` | `10_` + rates, exact CIs, shares, per-type rates (postprocess) |
| `31_section_mix_tests.csv` | Chi-square, type and severity × section (postprocess) |
| `32_sensitivity_sb_exposure.csv` | Rates under three SB exposure variants (postprocess) |
