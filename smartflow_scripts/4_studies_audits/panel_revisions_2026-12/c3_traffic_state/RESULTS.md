# C3: Accidents by traffic condition (crowded vs "maluwag")

Panel comment C3: *"Consider how traffic conditions — crowded vs 'maluwag' — affect drivers and accident
occurrence."*

**What was done:**
- Each mainline accident in the Waze window is given the traffic state at its nearest exit **in the clock hour
  before it**.
- The crashes in each state are divided by the exit-hours spent in that state.
- So a state does not look riskier only because it is common.

All queries are read-only SELECTs, run with `../run_readonly.mts`.

**Same SQL as the dashboard.** `10_traffic_state.sql` is written by `../dump_sql.mts` from `trafficStateSql()` in
`Back-End/src/services/incident-exposure.service.ts`. The endpoint `/api/incident/by-traffic-state` runs the same
SQL. On 11 Dec 2026 the file was re-dumped and its checksum did not change.

**Derived files.** `../postprocess.mts` writes the `30_` and `31_` CSVs, using the endpoint's interval and test
functions (`Back-End/src/lib/stats-exact.ts`).

**Units.** Rates are accidents per 1,000 exit-hours. One exit-hour is one exit for one clock hour.

## 1. Window and records

### Waze history (`01_waze_overview.sql` → `01_waze_overview.csv`)

- **Window:** 2022-01-01 to 2026-04-19 (`k = window`).
  - 1,553 days collected (`n`) of 1,570 in the span (`days_in_span`).
  - Gaps: 2 days before 2024-02-29, and 15 days, 2025-12-19 to 2026-01-02 (`k = gap_days>1`).
- **On-expressway rows:** 286,860 of `silver.waze_jam_hourly_exit` are `on_corridor = true`; 773,919 are not.
  Only on-corridor rows are used.
- **Rows per exit vary widely:**
  - Dau 34,976.
  - Paso de Blas 24,624.
  - Mexico 258, SCTEX 374, Tambubong 1,601, Tabang 2,464.

  At the sparse exits almost every hour reads "no jam" (see §5).

### Accidents and exposure (`10_traffic_state.sql` → `10_traffic_state.csv`)

- 17,880 mainline accidents fall in the window (`accidents_in_window`): NB or SB, Km 12 onward.
- 262 are left out (`accidents_prior_hour_uncollected`), because their previous hour fell on a day Waze did not
  collect.
- **17,618 are used** (17,880 − 262; the endpoint's `coverage.used`).
- **Exposure:** 20 exits (`exits`) × 1,553 days × 24 h = **745,440 exit-hours**. That is the sum of
  `exposure_hours` over all states and periods.

## 2. Method

**State.** This is the congestion model's own cut (`train_congestion_horizon.py`: SEVERE_KMH = 10, HEAVY_KMH = 20).
- The speed for an exit-hour is the length-weighted speed of the on-expressway Waze jams at that exit in that
  hour:

  Σ(speed × length × snapshots) ÷ Σ(length × snapshots)

- That speed gives the state:

  | State | Rule |
  |---|---|
  | Congested | under 10 km/h |
  | Slow | 10 to under 20 km/h |
  | Free-flow | 20 km/h or faster, **or no jam reported** |

- Free-flow is also reported in two parts:
  - **moving jam**: a jam exists but moves at 20 km/h or faster;
  - **no jam**: no on-expressway jam that hour.

**Assignment.**
- Each accident goes to the exit nearest its measured km, among the 20 exits.
- It takes that exit's state in the clock hour **before** the accident's clock hour. A crash at 14:35 takes the
  13:00–13:59 state. That way a queue the crash itself caused is not counted against it.

**Exposure.** Every exit-hour of the collected days, by its state.
- Each such hour is followed by exactly one hour in which a crash can be attributed to it.
- For the Day/Night split, an exposure hour is filed under the period of the hour that follows it, the hour the
  crash would fall in.
- **Day** = 06:00–20:59. **Night** = 21:00–05:59, by the accident's hour.

**Rate and interval.**
- Rate = crashes ÷ exit-hours × 1,000.
- The 95% interval is the exact (Garwood) Poisson interval of the count.

**Mix.**
- Type groups and severity are the same as C2: Rear End, Side Swipe, Multiple Collision, Self Accident, Hit Toll
  Plaza Equipment, Other. Fatal if any fatality, Injury if any injury, else PDO.
- Pearson chi-square tests of independence, state × type and state × severity.

## 3. Rates (`30_traffic_state_with_ci.csv`)

All hours:

| State (`state`) | Exit-hours (`exposure_exit_hours`) | Crashes (`crashes`) | NB / SB (`nb`, `sb`) | Rate per 1,000 exit-hours (`rate_per_1000_exit_hours`) | 95% CI (`ci95_lo`–`ci95_hi`) |
|---|---|---|---|---|---|
| Congested (< 10 km/h) | 146,656 | 4,029 | 2,120 / 1,909 | 27.47 | 26.63–28.33 |
| Slow (10–20 km/h) | 28,322 | 1,440 | 697 / 743 | **50.84** | 48.25–53.54 |
| Free-flow (all) | 570,462 | 12,149 | 6,003 / 6,146 | 21.30 | 20.92–21.68 |
| … moving jam (≥ 20 km/h) | 70,593 | 3,769 | 1,803 / 1,966 | **53.39** | 51.70–55.12 |
| … no jam | 499,869 | 8,380 | 4,200 / 4,180 | 16.76 | 16.41–17.13 |

The same, by period (`period` = day / night):

| State | Day rate (95% CI) | Day crashes | Night rate (95% CI) | Night crashes |
|---|---|---|---|---|
| Congested | 31.34 (30.27–32.44) | 3,232 | 18.32 (17.07–19.63) | 797 |
| Slow | 55.45 (52.29–58.75) | 1,149 | 38.30 (34.02–42.96) | 291 |
| Free-flow (all) | 27.08 (26.53–27.63) | 9,261 | 12.64 (12.19–13.11) | 2,888 |
| … moving jam | 58.44 (56.47–60.46) | 3,327 | 32.35 (29.40–35.51) | 442 |
| … no jam | 20.81 (20.29–21.35) | 5,934 | 11.39 (10.94–11.85) | 2,446 |

**Reading:**
- **Risk per hour peaks in moving, unsettled traffic, not at a standstill.**
  - Slow (10–20 km/h) and moving-jam hours (a queue still moving at 20 km/h or more) have the two highest rates:
    50.8 and 53.4.
  - That is about 3× the rate of hours with no jam (16.8): 3.03× and 3.18×.
  - Their intervals are far apart from the no-jam interval.
- **Congested (crawling) hours sit in between** at 27.5: higher than no jam, but about half the slow rate.
- **The order holds within day and within night,** so it is not just "busy daytime vs empty night". Within each
  period, moving jam and slow are highest, then congested, then no jam.
- **The plain three-way split hides this.** "Free-flow" as one state (21.3) mixes the riskiest condition
  (moving jam) with the safest (no jam).

## 4. Crash mix by state (`30_…csv`, `share_*_pct`; tests in `31_mix_tests.csv`)

All hours, share of each state's crashes:

| State | Rear end | Side swipe | Multiple | Self accident | Plaza equipment | Other | Injury | Fatal |
|---|---|---|---|---|---|---|---|---|
| Congested | 37.2% | **27.0%** | 9.7% | 9.7% | **6.6%** | 9.7% | 10.4% | 0.37% |
| Slow | **46.4%** | 22.6% | 13.5% | 7.3% | 4.4% | 5.8% | 10.8% | 0.35% |
| Moving jam | **48.8%** | 18.2% | **17.2%** | 6.6% | 2.8% | 6.2% | 10.5% | 0.16% |
| No jam | 37.6% | 18.7% | 11.3% | **14.9%** | 5.4% | 12.1% | **13.4%** | 0.37% |

Injury-or-fatal share: congested 10.8%, slow 11.1%, moving jam 10.7%, no jam 13.7%, free-flow as a whole 12.8%.
These come from `n_injury` + `n_fatal` over `crashes`.

**Chi-square tests** (`31_mix_tests.csv`: `statistic`, `df`, `pValue`, `cellsExpectedUnder5`):

| Period | States | Test | χ² | df | p | Cells with expected < 5 |
|---|---|---|---|---|---|---|
| all | 3 | type | 252.5 | 10 | 1.6 × 10⁻⁴⁸ | 0 of 18 |
| all | 3 | severity | 14.67 | 4 | 0.0054 | 1 of 9 |
| all | 4 (free-flow split) | type | 692.4 | 15 | 7.7 × 10⁻¹³⁸ | 0 of 24 |
| all | 4 | severity | 38.94 | 6 | 7.4 × 10⁻⁷ | 1 of 12 |
| day | 3 | type | 180.1 | 10 | 2.3 × 10⁻³³ | 0 |
| day | 3 | severity | 8.45 | 4 | 0.076 | 1 |
| day | 4 | severity | 19.63 | 6 | 0.0032 | 1 |
| night | 3 | type | 108.5 | 10 | 1.1 × 10⁻¹⁸ | 0 |
| night | 3 | severity | 6.68 | 4 | 0.154 | 2 |
| night | 4 | severity | 12.12 | 6 | 0.059 | 3 |

**Reading:**
- **The type of crash clearly changes with the traffic state.** This holds in every period.
  - **Queues moving at speed** (slow, moving jam): rear ends (46–49%) and multiple collisions (up to 17.2%).
    These are drivers failing to stop for slowing traffic ahead.
  - **Crawling traffic** (congested): side swipes (27.0%) and toll-plaza equipment strikes (6.6%). These are lane
    changing in queues and at plazas.
  - **Open road** (no jam): self accidents (14.9%, 1.5 to 2.3 times the other states' 6.6–9.7%), the loss-of-control crash of
    free speed.
- **Severity differs less.**
  - No-jam hours have the highest injury-or-fatal share (13.7%), consistent with higher speeds.
  - But across the three main states the difference is significant only for all hours pooled (p = 0.0054). It is
    not significant within day (p = 0.076) or within night (p = 0.154). Part of it is the day/night mix.
  - With the free-flow split it is significant for all hours (p = 7.4 × 10⁻⁷) and within day (p = 0.0032), not at
    night (p = 0.059).
  - Several of the severity tests have a cell with an expected count under 5 (fatal crashes are few), so their
    p-values are approximate.

## 5. Limits (stated on the card)

- **Association, not cause.** Congested and slow hours are also busier hours. A rate per exit-hour does not divide
  by the number of vehicles, so part of the gap can be more vehicles rather than the state itself. A per-vehicle
  rate would likely narrow the gap between the busy states and no jam.
- **No carriageway.** The Waze history has no direction, so a state belongs to the exit for both directions
  together. A southbound crash is matched with the exit's overall state.
- **"No jam" includes hours Waze simply did not report,** most night hours among them.
  - At the exits with few Waze rows (Mexico 258, SCTEX 374, Tambubong 1,601, Tabang 2,464 rows), nearly every
    hour is "no jam". Part of the no-jam exposure reflects where Waze users report, not only where traffic flows.
  - The Day / Night views compare like hours.
- **Missing days.** Days Waze did not collect are left out of the exposure, and so are the 262 accidents whose
  previous hour fell on one.
- **Nearest exit.** A crash between exits is matched to the nearest one; exits average about 4 km apart.

**Not done: the optional view by volume/capacity band.**
- The record has no measured hourly, per-direction mainline volume at each exit.
- The only route is to model it: the C2 daily conservation flow × an hourly profile ÷ lanes × capacity. That would
  rest a second estimate on the first, while the Waze state it would be crossed with still has no direction.
- It was left out rather than shown as if it were measured.

## 6. In the system

**Endpoint: `GET /api/incident/by-traffic-state`.**
- Controller: `Back-End/src/controllers/incident-exposure.controller.ts`. Service: `getTrafficStateFromDb()`.
- The result is cached 6 h server-side. Route cache: `/api/incident/*`.
- Returns 503 when the database is unreachable.
- Fields per period (all / day / night) and state: `exposureHours`, `crashes`, `ratePer1000Hours`, `ci95`, `nb`,
  `sb`, `types`, `severity`.
- The response also carries `tests` (chi-square), `coverage`, `thresholds`, `method` and `limits`.

**Card: Incident → Descriptive → "Accidents by Traffic Condition"**
(`Front-End-Dashboard/components/dashboard/AccidentsByTrafficStateCard.tsx`). It sits full width, after the
Incidents by Hour and Day card and before Response Time Breakdown.
- **Controls:** an All hours / Day / Night selector.
- **Chart:** rate bars with 95% CI whiskers for Congested, Slow and Free-flow, and the two free-flow parts.
- **Table:** each state's share of exit-hours and its type and severity mix, shaded where above the period's
  overall share.
- **Text:**
  - the chi-square results in words;
  - the window and coverage caption;
  - an ⓘ with the method, window, limits, and "an association, not proof of cause";
  - a computed insight.

## Files

| File | What it holds |
|---|---|
| `01_waze_overview.sql/.csv` | Waze window, gaps, rows per exit, on-corridor split |
| `10_traffic_state.sql/.csv` | **The served query**: exposure and crashes per state and period, with type and severity counts |
| `30_traffic_state_with_ci.csv` | `10_` + rates, exact CIs, shares; free-flow total and its two parts (postprocess) |
| `31_mix_tests.csv` | Chi-square, type and severity × state, 3 and 4 states, per period (postprocess) |
