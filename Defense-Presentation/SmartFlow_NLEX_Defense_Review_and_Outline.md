# SmartFlow NLEX: Final Defense Deck, Review and Outline

**Deck:** `SmartFlow_NLEX_Defense_Final.pptx`
- 21 main slides plus a backup index (slide 22) and 38 backup slides (B1–B38, slides 23–60).
- Revised 4 Dec 2026: slide 5, "How each objective is achieved", added after the objectives slide.
- 16:9, editable PowerPoint, with speaker notes on every slide.

**Demo run sheet:** `SmartFlow_NLEX_Demo_Run_Sheet_Final.md`

**Sources cross-checked:**
- Chapter 3 PDF (4 Dec), Chapter 4 draft DOCX (4 Dec, 13:22), Chapter 5 PDF in `docs/`, and Chapter 1 of the full CP-2 manuscript.
- The system source: exit km posts, roles and design tokens.

**Not done:**
- The original `SmartFlow_NLEX_Defense.pptx` was left unchanged.
- No Google Doc was edited.

---

## 1. Timing at a glance

| Section | Slides | Planned | Deck |
|---|---|---|---|
| Title / intro | 1 | 0:30 | 0:30 |
| Company background | 2 | 1:00 | 1:00 |
| Statement of the problem | 3 | 1:30 | 1:30 |
| Objectives, and how each is achieved | 4–5 | 1:00 | 1:45 |
| Scope and limitations | 6–7 | 1:30 | 1:20 |
| Conceptual framework and methodology | 8–11 | 4:00 | 3:25 |
| Results | 12–17 | 6:00 | 6:00 |
| Live demo | 18 | 10:00 | 10:00 |
| Conclusions and recommendations | 19–21 | 2:30 | 2:30 |
| **Total spoken** | | **28:00** | **28:00** |
| Buffer (transitions, technical issues) | | 2:00 | 2:00 |

Each slide's notes open with a header like `[1:00 on this slide · clock 9:30–10:30 of 30:00] HANS`, so the presenter view shows the running clock.

The objectives section takes 0:45 more than the suggested split, because slide 5 now shows how each objective is achieved. That time comes from scope (−0:10) and methodology (−0:35), since slide 5 already previews the methods. The demo still starts at 15:30, and the 2:00 buffer is unchanged.

## 2. Slide-by-slide outline

| # | Slide (insight headline) | Speaker | Time | Clock | Key talking points |
|---|---|---|---|---|---|
| 1 | **Title:** SmartFlow NLEX, full title, four members and roles, mascot | Kiarra | 0:30 | 0:00–0:30 | Greet; introduce the team; promise problem → method → findings → live system |
| 2 | NLEX Corporation operates the main artery into North Luzon | Kiarra | 1:00 | 0:30–1:30 | MNTC since 1997, Caloocan; MPTC network (SCTEX, CAVITEX, CALAX); Easytrip and MPT DriveHub; corridor Km 12–87, 20 exits; 132.8 M entries a year; three user roles |
| 3 | Operators can see the traffic now, but not what comes next | Kiarra | 1:30 | 1:30–3:00 | Illustrative Friday 5 PM; pain point 1: no predictive or prescriptive layer; pain point 2: siloed data; result: response after congestion forms |
| 4 | One general objective, four specific objectives | Kiarra | 0:45 | 3:00–3:45 | GO, close to verbatim; SO1 sandbox, SO2 dashboard, SO3 historical analysis, SO4 predictive models; verbatim text in B1 |
| 5 | **NEW:** How each objective is achieved: method, deliverable, evidence | Kiarra → Ysa | 1:00 | 3:45–4:45 | One row each for GO and SO1–SO4: how it is achieved, what it delivers in SmartFlow, key evidence. GO: six-source warehouse → three analytics levels + sandbox; CO₂ inventory (SDG 9 effect about 1%). SO1: agent-based sandbox (Bocaue 90.9 → 53.2 km/h; 10 runs in 5.5–7.3 s). SO2: Next.js/TypeScript app, TOTP, server roles (27/27 + 46/46 unit, 9/9 security; UAT pending). SO3: Python like-for-like analysis (top 3 plazas 50.8%, Fri 4 PM, 88.8% breakdowns). SO4: walk-forward vs 3 baselines, weekly retraining (5.59% vs 7.11%) |
| 6 | Scope: one corridor, three operator roles, six data sources | Ysa | 0:40 | 4:45–5:25 | Corridor strip with official km posts (from the system); who, what data (1 Jan 2022 – 24 May 2026), what it delivers; out of scope |
| 7 | Limitations: what our results can and cannot claim | Ysa | 0:40 | 5:25–6:05 | Advisory only; not in live operations; data boundaries; no measured speeds; modelled emissions; weaker forecasts and live dependencies |
| 8 | From six data sources to one operator's decision | Ysa | 1:05 | 6:05–7:10 | IPO framework (Fig. 1.6.1): inputs → ETL → warehouse → descriptive, predictive, prescriptive, sandbox → dashboard, sandbox, app; "The system advises. Operators decide." |
| 9 | CRISP-DM for the analytics, Kanban Agile for the system | Ysa | 0:30 | 7:10–7:40 | Five cadences, each with an analytics output and a system output; iterated |
| 10 | Six sources, one warehouse, and almost nothing lost in cleaning | Ysa | 0:40 | 7:40–8:20 | 1,205,963 toll rows; 99.93% / 99.99% kept; 1,605 of 1,605 days; Waze 358,998 → 36,160; 59 verified show nights; bronze, silver, gold; two corrections |
| 11 | How each level of analytics was built, and how it was tested | Ysa → Hans | 1:10 | 8:20–9:30 | Like-for-like and bootstrap; candidate models and walk-forward (26 origins, 3 baselines, 95% interval, rules fixed in advance); evidence-based prescriptive rules; sandbox with repeated runs |
| 12 | Traffic grows steadily, and half of it enters at three plazas | Hans | 1:00 | 9:30–10:30 | 132.8 M (+1.4%); Friday 4 PM about 23,210; plaza chart (top 3 = 50.8%); holidays (Good Friday −51.5%); Arena +23.0% median → staffing, event ranking, maintenance |
| 13 | Incidents are rising; crashes cluster at the southern end | Hans | 1:00 | 10:30–11:30 | 44,376 (+9.7%); 88.8% breakdowns, patrol median 9 min; section chart; 78.1% driver behaviour; weekend rain 1.41× / 1.33×; associations, not causes |
| 14 | Heavy vehicles emit half the CO₂; congestion adds only ~1% | Hans | 0:45 | 11:30–12:15 | 838,642 t (range); 321 g/vkm; 23.3% of vehicle-km → 53.1% of CO₂; delay CO₂ 1.31%; clearance strategy about 8,753 t; labelled as estimates |
| 15 | Forecasts beat simple baselines, and say when they don't | Hans | 1:15 | 12:15–13:30 | Champion vs baseline chart (5.59/7.11, 11.51/14.81, 5.63/7.32, 8.27/9.54; all significant); weak models labelled; no single model family won |
| 16 | Recommendations that state how sure they are | Hans | 1:00 | 13:30–14:30 | Six recommendations, each with its evidence: staffing, Act line, events, patrol placement, alert hours, 40-min escalation; 3 Nov method change; effect on operations not yet measured |
| 17 | Core forecast and sandbox KPIs are met; UAT is still open | Jertz (or Hans) | 1:00 | 14:30–15:30 | KPI scorecard vs Table 3.6.5 (K1, K2, K5, K10–K11 met; K3–K4 weak; baselines set; K12 pending); test tiles; "Not yet complete" box |
| 18 | Live demo: one Saturday afternoon at Bocaue | Demo team | 10:00 | 15:30–25:30 | Monitor → Analyze → Predict → Recommend → Simulate → Decide (see the run sheet) |
| 19 | Conclusions: the general objective was largely met | Kiarra | 1:15 | 25:30–26:45 | GO largely met (small SDG 9 effect; benefits need live use); SO1 met; SO2 largely met (UAT pending); SO3 met; SO4 met (weaker forecasts labelled) |
| 20 | Recommendations: pilot it, plan from it, close the gaps | Kiarra | 0:55 | 26:45–27:40 | Five for NLEX, five for future work; KPIs and timing in B27–B29 |
| 21 | **Closing:** "Friday, 5:00 PM, again." Before vs with SmartFlow; "The best time to manage a queue is before it forms."; Thank you | Kiarra | 0:20 | 27:40–28:00 | Stay on this slide for Q&A; jump to evidence through the backup index |

**Speaker load:**

| Speaker | Slides | Time |
|---|---|---|
| Kiarra | 1–5, 19–21 | 7:15, plus the 0:15 demo lead-in and step 6 |
| Ysa | 6–11 | 4:45, plus speaking in demo steps 1–2 |
| Hans | 12–16 | 5:00, plus speaking in demo steps 3–5 |
| Jertz | 17 | 1:00 (Hans takes it if Jertz is absent) |

All assignments are adjustable. The old deck's notes said Jertz could not attend; confirm attendance and update slide 1's notes and slide 17's speaker if needed.

## 3. Demo sequence (summary)

| Step | Time | Module | What it shows |
|---|---|---|---|
| Monitor | 1:15 | Overview, Live Map | Live vs forecast at Bocaue |
| Analyze | 1:45 | Traffic and Incidents › Descriptive | Plaza ranking, peak hours, Arena effect, hotspots |
| Predict | 2:15 | Traffic › Predictive | Validation evidence, event surge, congestion map |
| Recommend | 2:00 | Traffic and Incidents › Prescriptive | Staffing, Act line, event ranking, alert hours, clearance rule |
| Simulate | 2:00 | Scenario Sandbox | Two lanes closed at Bocaue SB by a Tagalog command; before vs after; optional confidence run |
| Decide | 0:30 | Mobile App Control Centre, Audit Log | Advisory preview; action recorded |

The lead-in (0:15) brings the total to 10:00. Full clicks, lines, pre-flight checks and fallbacks are in the run sheet. Backup slides B31–B38 follow the same order.

## 4. Inconsistencies found: fix before the defense, or have an answer ready

### 4.1 Old deck vs the current manuscript (already corrected in the new deck)

| Topic | Old deck | Manuscript / system now | Action |
|---|---|---|---|
| Record period | Jan 2022 – Dec 2025 | 1 Jan 2022 – 24 May 2026 (later toll days broken; held until NLEX re-extracts) | New deck uses 24 May 2026 everywhere |
| Event calendar | "159-event calendar" | 155 listings scraped, 145 kept, 59 verified show nights | New deck uses 155 → 59 |
| Waze gap end | 3 Aug | 4 Aug 2026 (Ch4, Ch5) | New deck uses 4 Aug |
| Descriptive range in old run sheet | Custom 1 Jan 2022 – 31 Dec 2025 | Ch4 reports the latest 12 months (25 May 2025 – 24 May 2026), the dashboard default | New run sheet uses the default range |

### 4.2 Inside the manuscript (fix in the documents, or prepare an answer)

1. **Table 4.2.27 (summary table) is stale against the Chapter 4 body.** The deck follows the body text and notes the difference on backups B16, B19 and B20.

   | Item | Table 4.2.27 | Body text |
   |---|---|---|
   | Staffing replay | 294 days / 11.87% | 364 days / 10.28% |
   | Event ranking | 7 of 19 exits, 118 days | 5 exits, 57 nights |
   | Alert hours | 73 | 74 |
   | Fatal accidents | 10 | 12 |
   | Emission likely range | 1,072–2,723 t | 4,904–12,864 t |
   | Patrol error | 12.4% / 17.1% | 12.0% / 13.0% |

2. **Congestion model score.** Table 4.2.11 gives a balanced score of 0.637; Table 4.2.13 gives macro-F1 0.631. They come from different test windows, so state the window when quoting either (noted on B6).
3. **Holiday percentages.** The text of §4.2.1.1.3 gives New Year's Eve −36.0% and New Year's Day −30.6%. Computing from Table 4.2.3's averages gives −36.5% and −31.6%. The deck uses the published text values. Make the table and text agree, or explain the basis (per-year median vs pooled average).
4. **Bocaue Barrier share.** The Ch4 text says 18.5%; the dashboard and table give 18.4%.
5. **Corridor length.** §1.3 says 105 km; §1.1(d) says about 76 km (Km 12–87). The deck shows Km 12 → Km 87 and does not quote a length.
6. **KPIs not reported against their Chapter 3 targets.** Ch4 does not report K3 (incident-count MASE < 1), K4 (clearance-time C-index > 0.5), K6 (emission inventory coverage) or K14 (secondary-incident rate). The deck shows K3–K4 as "Weak", because Table 4.2.11 shows no significant gain over baselines, and lists K6 and K14 as not yet reported. If the team can compute them, add them to Ch4 and update slide 17.
7. **UAT design drift.**
   - Ch5 still mentions a System Usability Scale and commuter participants.
   - The updated Ch3 and Ch4 dropped SUS.
   - Ch3 §3.13.6 still lists 15 commuters, while Ch4 has none.

   Make Ch3, Ch4 and Ch5 agree before the defense.
8. **Pending evaluation.**
   - UAT results are not reported (K12 pending).
   - The k6 500-user stress test has not been run.
   - 6 of 26 integration tests fail; TC-ACC-01 (Data Analyst screen test) is pending.

   The deck states all of these openly on slide 17. **Do not add UAT numbers unless they are real and in the manuscript.**
9. **Several event-night counts, each for a different purpose.** Be ready to explain:

   | Count | Where it comes from |
   |---|---|
   | 59 | Verified show nights (data preparation) |
   | 57 | Nights in the event-ranking bootstrap |
   | 47 | Nights in the event model's walk-forward test |
   | 42 of 46 | Show nights that rose at the CDV/PH Arena exit (Arena Event Impact view) |

10. **Champion models differ between Ch2/Ch3 and Ch4.** For example, Holt-Winters and Gradient Boosting were favoured earlier. Answer: one common protocol, written before the re-test; the earlier favourites did not hold up (B3 notes).
11. **"4-year" dataset in the objectives.** The record is about 4.4 years. The deck keeps the approved wording and notes it on B1.
12. **Prescriptive method change (3 Nov 2026).** Ch3 planned fuzzy logic, LP, TOPSIS and MCLP; Ch4 replaced them. This is a likely panel question, answered on slide 16 and B21.

### 4.3 Not provided, so worked from the text brief

- The rubric file and the "reference image" were not attached. The structure and rubric criteria follow the written brief.

## 5. Rubric alignment

| Criterion | Where it is addressed |
|---|---|
| Project results / outcomes | Slide 5 (each objective → method, deliverable, evidence); slides 12–17: significant findings only, each with "Why it matters to NLEX / How SmartFlow uses it"; champion vs baseline chart; KPI scorecard; demo |
| Conclusions and recommendations | Slide 19 (per objective, proportional: "largely met", UAT pending), set up by slide 5; slide 20 (NLEX actions and future work); B27–B29 (KPI and timing for each) |
| Application of knowledge | Objective-to-method mapping (5); CRISP-DM × Kanban (9); warehouse design (10, B10); walk-forward validation and bootstrap (11, B7); survival analysis, Poisson, F1-chosen thresholds (16, B17, B19); ABM (B22–B23); IS architecture and security (B11, B12, B25) |
| Clarity and organization | Eight-stop section tracker on every main slide; one message per slide; insight headlines; required order kept, with the demo between Results and Conclusions |
| Visual aids | Native, editable charts (plaza, sections, CO₂ shares, WMAPE comparison, holidays, sandbox); KPI cards; IPO diagram; corridor strip; real system screenshots (B30–B38); system palette and mascot |
| Delivery and timing | Per-slide time and running clock in the notes; 28:00 + 2:00 buffer; speaker handoffs marked; demo cut order in the run sheet |
| Depth of understanding | Limitations slide (7); "where to use with care" (15); "how sure" on every recommendation (16); validation and pending items (17) |
| Handling of critique | 38 backup slides, each with a likely panel question and a suggested answer in its notes; index with hyperlinks and a "◂ Backup index" link on every backup |
| Critical thinking and extension | Method change with its rationale (B21); honest SDG 9 framing (5, 14, B20); research directions (B29); stated assumptions not from NLEX data (B23) |

## 6. Slide-by-slide QA (rendered through PowerPoint, 1600×900)

**Checks on all 60 slides:**
- [x] Every main-slide title fits on one line; no text overflows its container.
- [x] All body text is 11–14 pt or larger; captions and sources are 10 pt.
- [x] Section tracker, logo, wordmark and slide number are on the layouts.
- [x] Speaker notes are present on all 60 slides; main-slide timings sum to 28:00.
- [x] Backup index links resolve to B1–B38 (slides 23–60); each backup links back to slide 22.
- [x] `validate.py` passes (schema, relationships, charts).
- [x] The theme carries the system palette:
  - ink 10275A
  - primary blue 1F5FE0
  - incidents C4620F
  - emissions 0F8A63
  - predictive violet 5B47C9
  - gold FFC531
- [x] Arial is used because Inter and Saira (the system's web fonts) are not installed on Windows. Arial renders the same on any projector PC.

**Data checks against the sources:**
- [x] Every main-slide number traced to Ch4 or Ch5 text or tables.
- [x] Corridor km posts match `Front-End-Dashboard/lib/km-post.ts`.
- [x] Holiday chart uses published values; rain tables match Tables 4.2.3A and 4.2.6.
- [x] "Significant" is used only where Table 4.2.11 marks a significant difference.
- [x] Estimates and simulations are labelled: emissions marked "Modelled estimates", sandbox speeds marked simulated, the staffing week flagged as after the record, and the problem scenario marked illustrative.

**Fixed during QA:**
- Wrapped titles.
- Wordmark wrapping.
- Overflow in the implication bands.
- Chart caption overlap.
- Mascot overlapping a demo card.
- The closing title.
- Demo screenshot sizing.
- B13 relabelled to "≥ 2.5 mm rain hours" (it previously said "heavy rain").
- Revision: new slide 5 checked for overflow (GO label, SO3 evidence and a column header shortened to fit); backup links re-checked after the slide numbers shifted.
- Event order on the prescriptive slide (now 16) corrected to CDV/PH Arena → Bocaue Barrier → Tambubong → Marilao, the Table 4.2.15A ranking.

## 7. What changed from the previous deck, and why

| Change | Why |
|---|---|
| Structure rebuilt to the required eight sections (13 slides → 21 main + 38 backup) | Matches the brief |
| Slide 5 added: how each objective is achieved (method, deliverable, evidence) | Shows up front that every objective has a concrete method and proof, before the results |
| Demo cut from 23:55 tab-by-tab to a 10:00 scenario | Shows how operators act on the findings without repeating the slides |
| Results section added (descriptive, predictive, prescriptive, validation) with "why it matters / how SmartFlow uses it" | Establishes credibility before the demo |
| Validation and limitations made explicit (UAT pending, stress test not run, weak models) | A strict panel rewards stating these openly |
| Recommendations now trace to objectives, KPIs and timing | Supports the conclusions and recommendations criterion |

## 8. Before the defense

1. **UAT:** if results exist by defense day and are in the manuscript, update slide 17 (K12), slide 19 (SO2) and the SO2 evidence cell on slide 5. Otherwise leave "pending".
2. **Jertz:** confirm attendance. Adjust the slide 1 notes and the slide 17 speaker.
3. **Rehearse twice with a timer.** Record the second run of the demo as the backup video (the deck cannot embed a recording made here).
4. **Fix the manuscript items in §4.2** (Table 4.2.27, holidays, KPIs, UAT wording) so the panel cannot find a mismatch between documents.
5. **Projector PC:** open the PPTX once to check that the charts render. They are native PowerPoint charts, so the data can be edited with right-click → Edit Data.
