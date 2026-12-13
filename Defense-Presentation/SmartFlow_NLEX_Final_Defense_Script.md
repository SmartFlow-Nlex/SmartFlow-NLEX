# SmartFlow NLEX: Final Defense Speaker Script and Demo Run Sheet

Deck: `SmartFlow_NLEX_Final_Defense.pptx`. It has 17 main slides, then 31 backup slides for Q&A only (slide 18 is the clickable backup index). Every slide's full notes are also in the PowerPoint speaker notes.

Presenters: Kiarra, Ysa and Hans. Jertz stays on the title slide as a team member.

## Timing (30 minutes total)

| # | Slide | Speaker | Time | Running |
|---|---|---|---:|---:|
| 1 | Title | Kiarra | 0:30 | 0:30 |
| 2 | Company background | Kiarra | 1:00 | 1:30 |
| 3 | Statement of the problem | Kiarra | 1:00 | 2:30 |
| 4 | General and specific objectives | Kiarra | 1:00 | 3:30 |
| 5 | Scope and limitations | Ysa | 1:00 | 4:30 |
| 6 | Conceptual framework | Ysa | 1:30 | 6:00 |
| 7 | Methodology | Ysa | 1:30 | 7:30 |
| 8 | Results: traffic (descriptive) | Hans | 1:00 | 8:30 |
| 9 | Results: incidents and emissions (descriptive) | Hans | 1:00 | 9:30 |
| 10 | Results: forecasts vs baselines (predictive) | Hans | 1:15 | 10:45 |
| 11 | Results: recommendations (prescriptive) | Hans | 1:00 | 11:45 |
| 12 | Results: validation (KPIs, tests) | Hans | 0:45 | 12:30 |
| 13 | **Actual System Demonstration** (cue) | all | 12:00 | 24:30 |
| 14 | Attainment of research objectives | Kiarra | 1:30 | 26:00 |
| 15 | Conclusions | Kiarra | 1:00 | 27:00 |
| 16 | Recommendations | Kiarra | 1:00 | 28:00 |
| 17 | Closing / Thank you | Kiarra | 0:30 | 28:30 |
| – | Transitions and technical buffer | – | 1:30 | 30:00 |

If you run long, shorten slide 9 (say only the four big numbers) and demo step 2 (Analyze). Never cut the Attainment slide.

## Demo run sheet (12:00, Monitor → Analyze → Predict → Recommend → Simulate → Decide)

Before the defense:
- Sign in with the test account.
- Open the Overview tab.
- Warm the API by loading each tab once, because the free hosting tier is slow after idling.
- Keep backups B23–B30 one click away.

Hans operates the mouse while Kiarra or Ysa speaks. Ysa operates while Hans speaks.

| Step | Time | Speaker | Show | Say (what it is for, not every number) |
|---|---:|---|---|---|
| 1 Monitor | 1:30 | Kiarra | Overview, then Live Map (Waze now beside the forecast map) | "This is what operators see first: the corridor right now, and beside it what the model expects." |
| 2 Analyze | 2:00 | Kiarra | Traffic › Descriptive: Volume by Plaza, hour-and-day heat map, Arena Event Impact. Incidents › Descriptive: sections and causes | Point to where slide 8–9 findings live; do not reread the numbers. Use the Dry/Wet filter once. |
| 3 Predict | 2:30 | Ysa | Traffic › Predictive: Validation evidence (champion vs baselines), the 48-hour model, the congestion map | "Every forecast shows its own score against a simple guess, on days it never saw." |
| 4 Recommend | 2:30 | Ysa | Staffing Priority (Bocaue, Saturday); Congestion Response Advisory (Act line); Event Intervention Ranking; Incidents › Clearance Response Protocol (40-minute rule) | Read one recommendation and its "how sure" line. |
| 5 Simulate | 2:30 | Hans | Scenario Sandbox at Bocaue Barrier, 5 PM: save baseline → close two lanes → confidence run of 10 → optional Tagalog command (Preview, then Apply) | "Speed drops and a queue forms; the 95% ranges don't overlap, so the difference is real, but these are simulated speeds." |
| 6 Decide | 1:00 | Hans | Mobile App Control Centre: publish an advisory; Audit Log shows the action | "The system advises; the operator publishes; every action is logged." |

Avoid these during the demo:
- The mobile Dashboard travel-time card (the manuscript says there is no travel time).
- The "Corridor outlook" toggle.
- Re-reading result numbers already shown on slides 8–12.

## Things to be ready for in Q&A

- **"Why is SO2 not simply 'Met'?"** The dashboard is built and passes its unit and security tests, but SO2 also promises a "highly usable" platform with "widespread adoption", and that needs the UAT results (K12 and the SUS score). Show backup B2.
- **"Is the SDG 9 claim real?"** Under our method, delays behind lane-blocking crashes are about 1.3% of corridor CO₂, and faster clearance could avoid about 1%. Heavy vehicles drive most CO₂. Reductions are estimates, not observed (B16, B20).
- **"Why no optimization?"** We built LP, MCLP, fuzzy rules and TOPSIS. We replaced them on 3 Nov 2026 because each rested on values we chose, such as booth capacity, fleet size and weights. Now every number is measured (B17).
- **"Aren't your daily errors optimistic?"** Yes, slightly. The same 26 origins chose and scored the daily models. The 48-hour model was tested on 139 days never used for any choice (B6).
- **"Speeds?"** The toll export's speed column is synthetic, so speeds come from Waze jams. Sandbox speeds are simulated and not validated (B8, B18).
