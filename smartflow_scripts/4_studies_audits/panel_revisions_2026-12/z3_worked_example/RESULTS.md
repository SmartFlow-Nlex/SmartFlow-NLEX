# Z3: how the sandbox evaluates a strategy the operator enters by hand (headless worked example)

Panel comment Z3 asks how the system evaluates strategies the operator enters manually. This folder runs that evaluation headless, through the same engine call the sandbox's Confidence run makes. It covers the manuscript's worked example (Ch4 Tables 4.2.25 and 4.2.26) and a set of manual responses to an incident.

- **Run on:** 11 Dec 2026.
- **Code:** repo HEAD `964b9a2`. `simulation.ts` was last changed in `13c45b6` (26 Nov 2026).
- **Database:** none was used. No demand figure had to be read; every input is the manuscript's.
- **App code:** not changed.
- **Code references:** line numbers are at HEAD `964b9a2`. Another revision is editing `page.tsx` at the same time and has added 60 lines to the working tree, so the working-tree line numbers are higher.
  - The harness finds `compareVerdict` by name, not by line number.
  - It evaluated the function body with SHA-256 `70bc0dd1…`, identical to HEAD's.

## 1. In brief

- **One evaluation for every strategy.** A strategy set by hand (lane toggles and closure km range, speed-limit zone and km range, Inflow slider) or through the Command box goes through the same evaluation. It is judged three ways:
  1. **Confidence run.** `replicate()` re-runs the set-up on 3–20 seeds of 300 s each. It reports the mean and a Student-t 95% interval for each KPI.
  2. **Before/After verdict.** `compareVerdict()` gives ±1 for each KPI that moves by at least 3% (20 m for the queue). The tone is the sign of the sum.
  3. **Live recommendation.** `getRecommendation()` applies rule-based advice to the state that results.
- **What the sandbox does not do:**
  - It does not compare two strategies with each other.
  - It gives no interval on a difference.
  - The verdict ignores the intervals.
- **What this example adds:** the difference against the no-response incident, with a Welch 95% interval.
- **The manuscript's worked example no longer reproduces on the current engine.**
  - It reproduces exactly on the engine as it stood on 16 Oct and on 17 Nov 2026.
  - The two-lane row changed because of a bug fix committed on 26 Nov (audit S1). On the old engine the closed edge lane L4 could not merge out. It stood as a parked column of about 80–90 vehicles, about 700 m long, for the whole run, and that column was most of the "380 m queue".
  - On the current engine the row is 55.6 ± 1.1 km/h, 44.4 ± 1.6 veh/min and a 215 ± 31 m queue (manuscript: 53.2 ± 1.7, 43.8 ± 1.8, 380 ± 21).
  - Ch4 pp. 467, 468, 470 and 471, Ch5 p. 613 and the demo run sheet need the new numbers (Section 4).
- **Worked example: no response is two lanes blocked over 300 m at Bocaue, 5 p.m.**
  - **Real improvement:** only reopening one lane, and a diversion that removes about 20% of demand.
  - **Upstream speed-limit zones** (60 and 80 km/h) made speed, throughput and travel time worse. The verdict says "bad".
  - **Halving the blocked length** (300 → 150 m) changed no KPI beyond chance. The verdict still says "good", because speed moved by 3.3% and the queue by 23 m, both inside their intervals. This is the clearest case for adding the interval on the difference.

## 2. How a manual strategy is evaluated (code)

| Step | What it does | Code (HEAD 964b9a2) |
|---|---|---|
| Manual controls and Command box set one state | Lane toggles, closure km range, speed-limit slider (20–100 km/h, step 5; 100 = off) with zone km range, Inflow slider (step 100). Command actions call the same setters. | page.tsx:4708-4832 (InterventionControls), :4018-4027 (Inflow), :2743-2775 and :2819-2832 (Command actions) |
| Confidence run | `replicate({ ...focused.runSetup, inflowVehPerHour: focused.inflow }, { closedLanes, closurePoint, closureEnd, incidents, speedLimitKmh, speedZone, weather }, { runs: repRuns, secondsPerRun: 300 })` | page.tsx:1603-1648; useDirectionSim.ts:626-638 (runSetup) |
| Replications | Seed = 12345 + 7919·r; dt 0.05 s; metrics sampled every 5 s after the warm-up and averaged per run; mean, sample SD and Student-t 95% across runs | simulation.ts:3906-3958 (replicate), :3875-3898 (t table, summarise) |
| KPIs | Avg speed, throughput, longest queue, CO₂ (on-road + upstream idling), travel time (full crossings, last 40), unmet demand | simulation.ts:3731-3831 (metrics) |
| Before/After verdict | ±1 for each KPI that moves by 3% or more (queue: 20 m); tone = sign of the sum; unweighted; no intervals | page.tsx:5143-5161; used at :4974 and :5110 |
| Recommendation | Rule chain: all closed (:118) → incident queue (:124) → demand turned away (:136) → closure collapse (:144) → congestion building (:150) → closure absorbed (:158) → zone stable (:174) → stable (:180) | recommendation.ts:66-184; called at page.tsx:2973-2976 with roadInView :2964-2972 |

## 3. Set-up (identical for every scenario)

| Item | Value | Source |
|---|---|---|
| Segment | 2,000 m, 4 lanes, no ramps, plazas or lent lanes | manuscript p. 468; 22 Oct 2026 script |
| Inflow | 3,620 veh/h (Bocaue Barrier, weekday 5 p.m.) | manuscript pp. 467–468 |
| Fleet mix | Class 1/2/3 = 0.777 / 0.139 / 0.083 (shares only, so the engine's default CO₂ factors are used) | manuscript p. 467; 22 Oct 2026 script |
| Incident | L3 + L4 closed from 1,000 to 1,300 m (`closurePoint = L·0.5`, `closureEnd = L·0.65`). L4 is the outermost lane (index 0 = L1, the fast lane). | 22 Oct 2026 script |
| Warm-up / measurement | 60 s / 300 s per run (metrics sampled from 65 s to 300 s) | page.tsx:1630; useDirectionSim.ts:64 |
| Runs and seeds | 10 runs: 12345, 20264, 28183, 36102, 44021, 51940, 59859, 67778, 75697, 83616 | simulation.ts:3924 |
| Page-only fields | `secondaryIncidents: true`, `weather: null`, empty ramps and facilities, the inert default speed zone. The three rows shared with the 22 Oct config are bit-identical with and without these fields (the run log prints "C0=identical, R6=identical, I0=identical"). | useDirectionSim.ts:626-638, :720-721 |

**Where the manuscript's set-up came from.** The manuscript's numbers were produced on 22 Oct 2026 (local time) by a throw-away script, `_run_tmp.ts`, which was deleted after it ran. It was recovered verbatim from the Claude Code session log of that day, together with its printed output ("base speed 90.9±0.6 … 2 closed … queue 380±21 … wall {baseline10: 5511, oneLane10: 5632, twoLanes10: 7349, single: 542}"). Stage A of `z3_worked_example.ts` and `engine_history.ts` reuse its config unchanged.

## 4. Reproduction of Ch4 Tables 4.2.25 and 4.2.26

Each cell gives mean ± Student-t 95% half-width over 10 runs of 300 s. Values for travel time (TT) and unmet demand are means.

| Row | Source | Avg speed (km/h) | Flow (veh/min) | Longest queue (m) | CO₂ (kg/min) | TT (s) | Unmet (veh/h) | 10 runs (s) |
|---|---|---|---|---|---|---|---|---|
| No closure | Manuscript | 90.9 ± 0.6 | 59.1 ± 1.5 | 0 ± 0 | 33.17 ± 0.85 | 86 | 14 | 5.5 |
| | Engine of 16 Oct / 17 Nov 2026 | 90.9 ± 0.6 | 59.1 ± 1.5 | 0 ± 0 | 33.17 ± 0.85 | 86 | 14 | 6.7 / 8.0 |
| | **Current engine** | **90.1 ± 1.0** | **59.2 ± 1.7** | **0 ± 0** | **33.44 ± 1.31** | **86** | **13** | **4.9** |
| Outer lane closed (300 m) | Manuscript | 86.2 ± 1.3 | 58.4 ± 1.2 | 2 ± 2 | 32.73 ± 1.45 | 90 | 13 | 5.6 |
| | Engine of 16 Oct / 17 Nov 2026 | 86.2 ± 1.3 | 58.4 ± 1.2 | 2 ± 2 | 32.73 ± 1.45 | 90 | 13 | 7.3 / 10.4 |
| | **Current engine** | **85.5 ± 1.2** | **57.9 ± 0.8** | **2 ± 2** | **33.24 ± 1.09** | **90** | **13** | **6.9** |
| Two lanes closed (300 m) | Manuscript | 53.2 ± 1.7 | 43.8 ± 1.8 | 380 ± 21 | 30.34 ± 0.50 | 93 | 13 | 7.3 |
| | Engine of 16 Oct / 17 Nov 2026 | 53.2 ± 1.7 | 43.8 ± 1.8 | 380 ± 21 | 30.34 ± 0.50 | 93 | 13 | 10.6 / 8.7 |
| | **Current engine** | **55.6 ± 1.1** | **44.4 ± 1.6** | **215 ± 31** | **26.63 ± 0.34** | **105** | **14** | **8.9** |

Sources:
- Current engine: `z3_reproduction.csv` (columns `current_mean`, `current_ci95`, `wall_s_10_runs_current`), which matches `repro_engine_current.csv`.
- Old engines: `repro_engine_e1_oct16.csv` and `repro_engine_e3_nov17.csv` (columns `mean`, `ci95`, `wall_ms`).
- Manuscript: printed pp. 468 and 471.
- Wall times depend on the machine's load. The old-engine runs were taken on the same laptop with other work running.

### Why the numbers differ

- **Not the cause.** Seeds, closure position and set-up are not the cause. The 22 Oct script run unchanged on `simulation.ts`@`5e13ce7` (16 Oct) and on `@98aee48` (17 Nov), each with `facilities.ts`@`8ca8692`, gives the manuscript's figures to every printed digit.
- **The cause.** Everything moved with `13c45b6` (26 Nov 2026), which holds the "19 Nov 2026 audit" engine changes. The ones that matter here:
  1. **Audit S1 (simulation.ts:2010-2025, :1867-1874).** With two lanes closed at one point and one of them at the road's edge (`[F,F,T,T]`, exactly this row), the edge lane's only neighbour closed at the same point. The engine therefore treated it as blocked, and "nothing in the edge lane could ever leave it, and it stood as a parked column back to the entrance". The fix lets those drivers cross the closing lane, and adds zipper turn-taking.
     - `diag_two_lane_queue.ts` shows the effect at t = 300 s, seeds 12345, 20264 and 28183:
       - On the 17 Nov engine the whole queue was in L4: 680–729 m, 78–90 vehicles stopped, the oldest on the road 298–299 s (since the start). L1 and L2 were free.
       - On the current engine L4 is empty, and the queue is in the open lanes L2 (196–388 m) and L3 (100–181 m), formed by the merge.
       - Source: `diag_two_lane_queue_e3_nov17.csv`, `diag_two_lane_queue_current.csv`.
     - So the manuscript's 380 m was mainly trapped vehicles, not merge congestion.
  2. **Travel time (audit S12; and S1).** Vehicles trapped in L4 never finished, so they never entered the "last 40 completions" average, which made 93 s too low. They now finish, and TT is 105 s.
  3. **CO₂ (simulation.ts:2333-2345 and :3787-3793, audit S17).** The CO₂ model no longer multiplies the per-metre factor by up to 2.2 below 30 km/h, and no longer charges a stopped vehicle "six metres a second". It now adds idling at the Emissions module's rate, plus the idling of demand held upstream. CO₂ in the old and new tables is therefore not the same quantity.
  4. **Small shifts in rows 1–2** (90.9 → 90.1, 86.2 → 85.5; the intervals overlap). These come from other changes in the same commit, such as straddling vehicles in the lane index (S9), the improved IDM above the desired speed (S8) and the zipper rule. They were not isolated one by one.
- **What still holds in the manuscript.**
  - Two closed lanes cut flow by about a quarter: 44.4 / 59.2 = −25%.
  - The one-lane and two-lane intervals do not overlap (85.5 ± 1.2 against 55.6 ± 1.1).
  - Run time is far inside K11.

**Manuscript text to update** (printed pages; the content was located in the manuscript's extracted text):
- **p. 467:** 90.9 / 86.2 / 53.2 km/h, 59.1 / 58.4 / 43.8 veh/min, "a 380 m upstream queue". The CO₂ sentence still holds: 33.44 → 26.63 kg/min.
- **p. 468:** Table 4.2.25 and "grows to about 380 m".
- **p. 470:** the ± sentence and the 5.5–7.3 s and 0.5 s run times.
- **p. 471:** Table 4.2.26.
- **Ch5 p. 613:** "from 90.9 to 53.2 km/h and built a queue of about 380 m … 5.5 to 7.3 seconds".
- **Outside the manuscript:** `Defense-Presentation/SmartFlow_NLEX_Demo_Run_Sheet_Final.md:74`.
- **Replacement values:** use the "Current engine" rows above. The fuller set, with SD, is in `z3_summary.csv` (scenarios C0, R6, I0).

## 5. Worked example: manual responses to two lanes blocked over 300 m

**I0** (the incident with no response) is the Before for every Δ and every verdict. The responses were fixed before any was run.

- **Levers used.** Only levers that exist in the single-carriageway UI: closure lanes and km range, speed-limit zone and km range, and inflow.
- **Inflow values.** Demand can only be set in steps of 100 veh/h:
  - the Inflow slider moves in steps of 100 (page.tsx:4022);
  - the Command box rounds to 100 (Back-End `sandbox-command.service.ts:1033`).
  - So "−10%" and "−20%" are entered as 3,300 and 2,900 veh/h (−8.8% and −19.9%).
- **Speed-zone position.** The zones cover the 1 km before the closure, which here starts at the segment's entrance (0–1,000 m).

How to read the table:
- **KPI cells:** mean ± Student-t 95% half-width (the Confidence run's own interval).
- **Δ:** strategy − I0, with a Welch 95% half-width. "(n.s.)" means the interval on Δ includes 0.
- **Verdict:** `compareVerdict` on the replicated means; votes are given for Speed / Flow / Queue / CO₂.
  - The "per seed" tally applies the same function seed by seed (strategy run r against I0 run r). It shows how often a single Before/After would have said each tone.
- **Recommendation cell:** the rule that fires on the replicated means. The baseline is the incident for R1–R7 and the clear road for C0 and I0. The cell also gives the rule most often seen at the end of the 10 runs.

| ID | Strategy | Set in the UI | Avg speed (km/h) | Throughput (veh/min) | Longest queue (m) | CO₂ (kg/min) | Travel time (s) | Unmet demand (veh/h) | Verdict votes S/F/Q/C → tone (vs I0) | Recommendation (rule, runs) |
|---|---|---|---|---|---|---|---|---|---|---|
| C0 | Clear road (reference) | No lane closed | 90.1 ± 1.0<br>Δ +34.5 ± 1.4 | 59.2 ± 1.7<br>Δ +14.7 ± 2.2 | 0 ± 0<br>Δ −215 ± 31 | 33.44 ± 1.31<br>Δ +6.82 ± 1.33 | 86 ± 1<br>Δ −19 ± 2 | 13 ± 0<br>Δ −1 ± 1 (n.s.) | +1 / +1 / +1 / −1 → **good**<br>per seed: 10 good, 0 bad, 0 flat | stable (:180) [good]; end-of-run 10/10 stable |
| I0 | Incident, no response | L3+L4 closed, Km +1.00 to +1.30 (300 m) | **55.6 ± 1.1** | **44.4 ± 1.6** | **215 ± 31** | **26.63 ± 0.34** | **105 ± 2** | **14 ± 1** | — (this is Before) | closure-collapse (:144) [bad]; end-of-run 6/10 congestion-building |
| R1 | 60 km/h zone, 1 km upstream | I0 + Speed limit zone 60, zone Km +0.00 to +1.00 | 46.0 ± 0.8<br>Δ −9.6 ± 1.3 | 38.1 ± 1.2<br>Δ −6.4 ± 1.8 | 174 ± 16<br>Δ −41 ± 34 | 25.95 ± 0.66<br>Δ −0.68 ± 0.70 (n.s.) | 129 ± 2<br>Δ +24 ± 2 | 14 ± 0<br>Δ −0 ± 1 (n.s.) | −1 / −1 / +1 / 0 → **bad**<br>per seed: 0 good, 7 bad, 3 flat | congestion-building (:150) [warn]; end-of-run 10/10 closure-collapse |
| R2 | 80 km/h zone, 1 km upstream | I0 + Speed limit zone 80, zone Km +0.00 to +1.00 | 51.3 ± 0.9<br>Δ −4.3 ± 1.3 | 41.8 ± 1.4<br>Δ −2.7 ± 2.0 | 208 ± 23<br>Δ −7 ± 36 (n.s.) | 26.00 ± 0.74<br>Δ −0.63 ± 0.78 (n.s.) | 113 ± 2<br>Δ +8 ± 3 | 13 ± 0<br>Δ −1 ± 1 (n.s.) | −1 / −1 / 0 / 0 → **bad**<br>per seed: 2 good, 7 bad, 1 flat | congestion-building (:150) [warn]; end-of-run 8/10 closure-collapse |
| R3 | Diversion advisory, demand −8.8% | I0 + Inflow 3,300 veh/h | 61.6 ± 2.7<br>Δ +6.0 ± 2.9 | 43.1 ± 1.5<br>Δ −1.3 ± 2.0 (n.s.) | 156 ± 32<br>Δ −59 ± 42 | 25.13 ± 0.59<br>Δ −1.49 ± 0.65 | 102 ± 2<br>Δ −3 ± 3 (n.s.) | 35 ± 1<br>Δ +21 ± 1 † | +1 / −1 / +1 / +1 → **good**<br>per seed: 10 good, 0 bad, 0 flat | congestion-building (:150) [warn]; end-of-run 10/10 congestion-building |
| R4 | Diversion advisory, demand −19.9% | I0 + Inflow 2,900 veh/h | 73.5 ± 2.8<br>Δ +17.9 ± 2.9 | 41.6 ± 1.4<br>Δ −2.9 ± 2.0 | 51 ± 17<br>Δ −164 ± 34 | 23.53 ± 0.88<br>Δ −3.10 ± 0.91 | 97 ± 2<br>Δ −8 ± 3 | 14 ± 3<br>Δ +0 ± 3 (n.s.) | +1 / −1 / +1 / +1 → **good**<br>per seed: 10 good, 0 bad, 0 flat | closure-absorbed (:158) [warn]; end-of-run 5/10 congestion-building |
| R5 | Faster partial clearance: 150 m blocked | L3+L4 closed, Km +1.00 to +1.15 (150 m) | 57.4 ± 2.2<br>Δ +1.8 ± 2.4 (n.s.) | 45.4 ± 1.8<br>Δ +1.0 ± 2.2 (n.s.) | 192 ± 25<br>Δ −23 ± 37 (n.s.) | 26.57 ± 0.61<br>Δ −0.06 ± 0.66 (n.s.) | 105 ± 3<br>Δ +0 ± 3 (n.s.) | 14 ± 0<br>Δ −0 ± 1 (n.s.) | +1 / 0 / +1 / 0 → **good**<br>per seed: 5 good, 3 bad, 2 flat | congestion-building (:150) [warn]; end-of-run 9/10 congestion-building |
| R6 | Reopen one lane (L3) | L4 only closed, Km +1.00 to +1.30 | 85.5 ± 1.2<br>Δ +29.9 ± 1.5 | 57.9 ± 0.8<br>Δ +13.4 ± 1.7 | 2 ± 2<br>Δ −213 ± 31 | 33.24 ± 1.09<br>Δ +6.61 ± 1.11 | 90 ± 1<br>Δ −14 ± 2 | 13 ± 0<br>Δ −1 ± 1 (n.s.) | +1 / +1 / +1 / −1 → **good**<br>per seed: 10 good, 0 bad, 0 flat | closure-absorbed (:158) [good]; end-of-run 10/10 closure-absorbed |
| R7 | 80 km/h zone + demand −8.8% | I0 + zone 80 (Km +0.00 to +1.00) + Inflow 3,300 | 56.6 ± 1.2<br>Δ +1.0 ± 1.5 (n.s.) | 41.2 ± 1.3<br>Δ −3.3 ± 1.9 | 162 ± 21<br>Δ −53 ± 35 | 24.92 ± 0.80<br>Δ −1.71 ± 0.84 | 111 ± 1<br>Δ +6 ± 2 | 35 ± 1<br>Δ +21 ± 1 † | 0 / −1 / +1 / +1 → **good**<br>per seed: 5 good, 0 bad, 5 flat | congestion-building (:150) [warn]; end-of-run 10/10 congestion-building |

Source: `z3_tables.md`, generated by `z3_worked_example.ts`. Every value comes from `z3_summary.csv`:
- `mean` and `ci95_student_t` give the KPI cell;
- `diff_vs_I0`, `diff_ci95_welch` and `ci_excludes_zero` give the Δ;
- `welch_df` holds the Welch degrees of freedom.

Per-run values, the per-seed verdicts and the per-run recommendations are in `z3_runs_raw.csv`.

† **The unmet-demand rise in R3 and R7 is a counting artefact, not an effect of the strategy.**
- A clear road at 3,300 veh/h also reads 34.5 ± 0.1 veh/h, against 12.8 at 2,900 and 13.3 at 3,620.
- Cause: the engine accrues `demanded` continuously but `admitted` in whole vehicles, and divides by the time since the warm-up, which is 5 s at the first sample (simulation.ts:3341-3366, :3824).
- All of these readings are below the recommendation's own "turned away" threshold, max(50 veh/h, 3% of inflow) (recommendation.ts:60-61, :103), so none of them changes the advice.
- The probe: `unmet_probe.ts`, run once from the scratchpad and not kept. It is three replicate calls of the C0 set-up at 2,900, 3,300 and 3,620 veh/h.

### Reading the example

- **R6, reopen one lane:** the only response that removes the incident's cost. Δ speed is +29.9 ± 1.5 km/h and Δ queue −213 ± 31 m, which is the same as the one-lane row.
  - CO₂ rises (+6.61 ± 1.11 kg/min) because more vehicles move further at speed. The verdict counts that as −1.
- **R4, demand −19.9%:** large, real improvements. Δ speed is +17.9 ± 2.9, queue −164 ± 34 m, travel time −8 ± 3 s, CO₂ −3.10 ± 0.91.
  - Throughput falls by 2.9 ± 2.0 veh/min because less traffic arrives. The verdict counts this as −1, but it is the intended effect of a diversion.
  - The sandbox cannot show where the diverted traffic goes.
- **R3, demand −8.8%:** smaller but real improvements in speed (+6.0 ± 2.9), queue (−59 ± 42 m) and CO₂ (−1.49 ± 0.65). Throughput and travel time did not change beyond chance.
- **R1 and R2, upstream speed-limit zones:** worse on speed, throughput and travel time (R1: +24 ± 2 s; R2: +8 ± 3 s).
  - The 60 km/h zone shortens the time-averaged queue (−41 ± 34 m), but by t = 300 s the queue is as long as with no response: 368 m against 369 m on average at the end of the run (Section 5.1). The zone delays the queue rather than preventing it.
  - In this engine a lower limit upstream did not raise flow through the merge.
- **R5, 150 m instead of 300 m blocked:** no KPI moved beyond chance. The verdict still says "good":
  - speed +3.3% and queue −23 m pass the 3% and 20 m thresholds, but their Welch intervals are [−0.6, +4.2] km/h and [−61, +14] m;
  - seed by seed, a single Before/After would have said good 5 times, bad 3 times and flat twice.
- **R7, 80 km/h zone plus −8.8% demand:** queue −53 ± 35 m and CO₂ −1.71 ± 0.84 are real. Speed did not change (+1.0 ± 1.5); throughput fell (−3.3 ± 1.9) and travel time rose (+6 ± 2 s).
  - The verdict says good, but seed by seed it is 5 good and 5 flat.
- **What the verdict misses.** It weights the four KPIs equally, ignores their intervals and treats throughput as better when higher even when demand was lowered on purpose. It is a summary sentence, not a test.
  - The difference with its Welch interval tells a real effect from chance. R5 is the clearest case.

### 5.1 The 300 s window ends while the queue is still building

| ID | Time-averaged longest queue (m), mean | End-of-run (t = 300 s) longest queue (m): mean [min–max] | Time-averaged speed (km/h) | End-of-run speed (km/h): mean [min–max] |
|---|---|---|---|---|
| C0 | 0 | 0 [0–0] | 90.1 | 89.3 [87.8–91.8] |
| I0 | 215 | 369 [196–687] | 55.6 | 39.7 [37.5–42.6] |
| R1 | 174 | 368 [190–483] | 46.0 | 34.0 [31.6–36.5] |
| R2 | 208 | 331 [157–603] | 51.3 | 36.0 [31.5–41.3] |
| R3 | 156 | 308 [140–515] | 61.6 | 47.7 [44.2–52.4] |
| R4 | 51 | 105 [0–221] | 73.5 | 64.1 [52.0–72.8] |
| R5 | 192 | 303 [139–493] | 57.4 | 42.0 [37.7–46.9] |
| R6 | 2 | 0 [0–0] | 85.5 | 86.1 [80.8–90.0] |
| R7 | 162 | 318 [162–508] | 56.6 | 42.7 [40.7–46.2] |

Source: `z3_runs_raw.csv`, columns `longest_queue_m`, `end_queue_m`, `avg_speed_kmh` and `end_speed_kmh`, aggregated over the 10 runs of each scenario.

- The Confidence run averages the measured 240 s. With two lanes blocked the queue is still growing when the run ends.
- The interval therefore describes the first five minutes of the incident, not its full duration.
- `secondsPerRun: 300` is fixed in the page (page.tsx:1630).

### 5.2 What `getRecommendation` says

Inputs are the ones page.tsx:2973-2976 passes:
- `closedLanes` as set;
- incidents = 0 (a lane closure is not an incident object);
- the speed limit as set;
- supply `{ inflow, inflowFrom: "record" at 3,620 or "operator" when the slider was moved, anchor: 3,620 }`;
- roadInView `{ onRamps: 0, tollPlazas: 0, rampInflowVehPerHour: 0 }`.

"Means" applies the rules to a Metrics object filled with the replicated means. "End-of-run" applies them to each run's live Metrics at t = 300 s, which is what the page would be showing. The baseline is the same seed's time-averaged speed.

| ID | Rule on the means, baseline = clear road | Rule on the means, baseline = incident | End-of-run tally, baseline = incident (10 runs) | Text (means; baseline = incident for R*, clear road for C0/I0) |
|---|---|---|---|---|
| C0 | stable (:180) [good] | stable (:180) [good] | 10× stable [good] | Flow is stable at 90 km/h and 59 vehicles/min clearing the segment. Maintain the current configuration. |
| I0 | closure-collapse (:144) [bad] | congestion-building (:150) [warn] | 6× congestion-building [warn]; 4× closure-collapse [bad] | With 2 of 4 lanes closed, flow has collapsed to 56 km/h (38% below baseline). Reopen a lane or schedule this closure during off-peak demand. |
| R1 | closure-collapse (:144) [bad] | congestion-building (:150) [warn] | 10× closure-collapse [bad] | Congestion is building: 20 vehicles stopped, queue 174 m, with 2 of 4 lanes closed. Reopen a lane first, or consider opening an additional travel lane or metering inflow upstream. |
| R2 | closure-collapse (:144) [bad] | congestion-building (:150) [warn] | 8× closure-collapse [bad]; 2× congestion-building [warn] | Congestion is building: 22 vehicles stopped, queue 208 m, with 2 of 4 lanes closed. Reopen a lane first, or consider opening an additional travel lane or metering inflow upstream. |
| R3 | closure-collapse (:144) [bad] | congestion-building (:150) [warn] | 10× congestion-building [warn] | Congestion is building: 11 vehicles stopped, queue 156 m, with 2 of 4 lanes closed. Reopen a lane first, or consider opening an additional travel lane or metering inflow upstream. |
| R4 | closure-absorbed (:158) [warn] | closure-absorbed (:158) [warn] | 5× congestion-building [warn]; 5× closure-absorbed [warn] | 2 of 4 lanes closed. The 2 still open carry 2,900 veh/h, about 94% of the ~3,100 they can take, at 74 km/h, level with the baseline. The closure is absorbed at this demand; past about 3,100 veh/h it will not be, so keep it out of the peak. |
| R5 | closure-collapse (:144) [bad] | congestion-building (:150) [warn] | 9× congestion-building [warn]; 1× closure-collapse [bad] | Congestion is building: 16 vehicles stopped, queue 192 m, with 2 of 4 lanes closed. Reopen a lane first, or consider opening an additional travel lane or metering inflow upstream. |
| R6 | closure-absorbed (:158) [good] | closure-absorbed (:158) [good] | 10× closure-absorbed [good] | 1 of 4 lanes closed. The 3 still open carry 3,620 veh/h, about 78% of the ~4,650 they can take, at 85 km/h, level with the baseline. The closure is absorbed at this demand; past about 4,650 veh/h it will not be, so keep it out of the peak. |
| R7 | closure-collapse (:144) [bad] | congestion-building (:150) [warn] | 10× congestion-building [warn] | Congestion is building: 13 vehicles stopped, queue 162 m, with 2 of 4 lanes closed. Reopen a lane first, or consider opening an additional travel lane or metering inflow upstream. |

Source: `z3_tables.md`; per run, `z3_runs_raw.csv` columns `rec_vs_clear_rule`, `rec_vs_incident_rule`, `rec_vs_incident_text`.

- **The recommendation re-judges the new state.** It does not rank strategies or say whether a response was a good choice.
- **The answer depends on the baseline.** With the clear road as baseline, every two-lane response except R4 still reads "collapse". With the incident as baseline, they read "congestion building".
- **The live reading can be worse than the replicated mean.** The end-of-run state is worse than the run average (Section 5.1), so R1 and R2 read "collapse" at t = 300 s against the incident's average speed.
- **Only two responses leave the "reopen a lane" advice.** R6 (absorbed, good) and R4 (absorbed but at 94% of the ~3,100 veh/h the two open lanes can carry, warn).

## 6. Run time (K11: at most 120 s per scenario)

| ID | 10 runs, replicate() wall time (s) | Mean single run (s) | Max single run (s) |
|---|---|---|---|
| C0 | 5.59 | 0.57 | 0.62 |
| I0 | 8.37 | 0.88 | 1.05 |
| R1 | 13.06 | 1.47 | 1.90 |
| R2 | 11.98 | 1.22 | 1.29 |
| R3 | 7.84 | 0.78 | 0.84 |
| R4 | 7.00 | 0.71 | 0.78 |
| R5 | 9.25 | 0.88 | 1.00 |
| R6 | 7.08 | 0.68 | 0.85 |
| R7 | 9.06 | 0.92 | 0.99 |

Source: `z3_tables.md`; `z3_summary.csv` column `wall_s_10_runs`; `z3_runs_raw.csv` column `run_wall_ms`.

- **Machine:** Node v22.15.0, AMD Ryzen 7 4800H (16 logical CPUs), Windows 11. The laptop was shared with other work while these ran.
- **Single runs** are timed on the per-run loop, which mirrors `replicate()` step for step and also reads end-of-run metrics.
- **K11 is met by a wide margin.** Every scenario took 5.6–13.1 s for 10 runs (manuscript: 5.5–7.3 s), at most 1.9 s for one run.
- **Speed zones run slowest,** because more vehicles are on the road at once.
- **The browser is slower.** It drives the same generator in 25 ms slices between frames (page.tsx:1632-1647), so in the browser a run takes longer than these headless timings.

## 7. Limits

1. **No timed events.** The Confidence run is off when timed scenario events are present (page.tsx:1607, :4233). So:
   - an incident with phases, or a response that starts or ends at a set time, cannot be replicated;
   - "clear the lane 20 minutes sooner" cannot be evaluated as a time;
   - R5 (a shorter blocked length) is only a static stand-in for faster partial clearance.
   - The incident here is a static lane closure, not an incident object, so it carries no responders and no secondary-incident risk. With `secondaryIncidents: true`, secondary incidents arise only behind an incident object (simulation.ts:2601-2609).
2. **One carriageway only.** The Confidence run is off in Both view (page.tsx:1606, :4233).
   - Lane reallocation (contraflow) is offered in Both view only (page.tsx:4085-4087), and it takes lanes from the other carriageway.
   - A single-carriageway replication can include lent lanes on the receiving side (`runSetup.borrowed`), but it cannot show the cost on the side that lends them. Contraflow is therefore left out.
3. **Booth closures are not replicated.** The Confidence run passes lanes, closure, incidents, speed limit and weather only (page.tsx:1620-1629). Booths are shut on the live run and its twin only (useDirectionSim.ts:703-713).
   - Toll-lane or booth responses cannot be evaluated this way.
   - This example has no plaza in its window anyway, like the manuscript's plain 2 km segment. On the live page, the window around Bocaue Barrier would also contain the barrier plaza.
4. **Diversion appears only as lower inflow.** The sandbox cannot show where diverted traffic goes or what it costs elsewhere. Lower throughput then counts against the strategy in the verdict.
5. **300 s per run is fixed** (page.tsx:1630). The interval covers minutes 1–5 of the incident while the queue is still growing (Section 5.1).
6. **The verdict ignores uncertainty and weights the KPIs equally** (page.tsx:5143-5161). The page shows one Confidence-run result at a time (page.tsx:1564), so it has no A-against-B view and no interval on the difference. The Welch intervals here were computed outside the app.
7. **Welch assumes independent samples.** Strategy and incident runs share the same 10 seeds (common random numbers), so the samples are positively correlated. Welch then gives wider intervals than a paired test would, so the "(n.s.)" calls lean toward caution.
8. **CO₂ uses the engine's default factors**, as the manuscript's set-up did. The live page passes the warehouse factors (`classProfile.co2PerM`, `idleKgPerMin`), so absolute CO₂ on the page differs. Speed, flow and queue are unaffected, because the CO₂ factors do not enter the dynamics.
9. **No speed validation.** The engine is calibrated on demand only (README of `sandbox_validation`). These are model comparisons, not field-validated predictions.

## 8. Reproduce

The run is deterministic, and the same commands give the same numbers. Wall times will vary.

```bash
cd Back-End
# Main harness: Stage A (reproduction on the current engine) and Stage B (worked example). About 3 min.
./node_modules/.bin/tsx ../smartflow_scripts/4_studies_audits/panel_revisions_2026-12/z3_worked_example/z3_worked_example.ts

# Engine history: the manuscript set-up on the 16 Oct and 17 Nov engines and on the current one, plus the per-lane diagnostic.
# Uses `git show` into a work folder only; nothing in the repo is changed.
cd ..
bash smartflow_scripts/4_studies_audits/panel_revisions_2026-12/z3_worked_example/engine_history.sh [workDir]
```

Type check (strict) of the three scripts, run from `Front-End-Dashboard`. It passed (exit 0):

```bash
./node_modules/.bin/tsc --noEmit --strict --target es2022 --module esnext --moduleResolution bundler --skipLibCheck --types node --typeRoots ./node_modules/@types ../smartflow_scripts/4_studies_audits/panel_revisions_2026-12/z3_worked_example/{z3_worked_example,engine_history,diag_two_lane_queue}.ts
```

Checks built into the harness:
- **Same run.** For every scenario, the per-run mirror loop must reproduce `replicate()`'s mean and SD to 1e-9, or the script stops.
- **Votes match the verdict.** The vote tally must agree with the tone returned by the page's own `compareVerdict`.
- **Quantile check.** The Welch quantile function gives t(0.975, 9) = 2.2622 (engine table: 2.262).

## 9. Files

| File | What it is |
|---|---|
| `z3_worked_example.ts` | Main harness: Stage A reproduction and Stage B strategies. Writes the CSVs, `z3_tables.md` and `z3_run_log.txt`. |
| `engine_history.ts`, `engine_history.sh` | The 22 Oct set-up on any engine folder, and the script that materialises the 16 Oct and 17 Nov engines from git and runs them |
| `diag_two_lane_queue.ts` | Per-lane queue, stopped vehicles and oldest age upstream of the closure at t = 300 s |
| `z3_runs_raw.csv` | One row per scenario × run (90 rows): seed, settings, time-averaged KPIs, end-of-run metrics, run time, per-seed verdict, recommendation rule, tone and text |
| `z3_summary.csv` | One row per scenario × KPI (54 rows): mean, SD, Student-t CI, Δ vs I0, Welch half-width, df, bounds, excludes-zero, 10-run wall time |
| `z3_reproduction.csv` | The manuscript's three rows against the current engine |
| `repro_engine_e1_oct16.csv`, `repro_engine_e3_nov17.csv`, `repro_engine_current.csv` | The same three rows on each engine version |
| `diag_two_lane_queue_e3_nov17.csv`, `diag_two_lane_queue_current.csv` | Diagnostic output (seeds 12345, 20264, 28183) |
| `z3_tables.md`, `z3_run_log.txt` | Generated tables and the full console log of the main run |
