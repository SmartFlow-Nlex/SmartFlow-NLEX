# SmartFlow NLEX: Final Defense Live Demo Run Sheet

This covers slide 18 (Live System Demonstration), clock 15:30–25:30 of a 30:00 talk, 10:00 in total. It replaces the older 23:55 tab-by-tab tour in `SmartFlow_NLEX_Demo_Run_Sheet.md`.

**Scenario.** One Saturday afternoon on the Bocaue–Arena stretch, followed from monitoring to a decision. Bocaue was chosen because it is:
- the busiest plaza (24.6 M entries);
- the second-busiest incident section (Km 25–29);
- the exit beside the Philippine Arena.

**Principle.** The slides establish the evidence; the demo shows how operators act on it. Do not re-read the result numbers. Point to where each finding lives in the system and what the operator does with it.

**Roles.** When one person speaks, the other operates:
- Steps 1–2: Ysa speaks, Hans operates.
- Steps 3–5: Hans speaks, Ysa operates.
- Step 6: Kiarra speaks, Hans operates.
- Kiarra gives the time signals during steps 1–5.

## Sequence

| # | Clock | Time | Step | Speaker / operator | Screen and clicks | Say (operational meaning) | Builds on slide |
|---|---|---|---|---|---|---|---|
| 0 | 15:30–15:45 | 0:15 | Lead-in | Kiarra / — | Slide 18, then Alt+Tab to the dashboard (already signed in) | "Our results showed what the data revealed. Now we show how SmartFlow puts those findings to work, following one Saturday afternoon at Bocaue." | 18 |
| 1 | 15:45–17:00 | 1:15 | **Monitor** | Ysa / Hans | **Overview:** freshness line ("Live"), headline card, slowest reading. **Sidebar → Live Map:** compare "Waze Real-Time Traffic" with "Forecasted Traffic"; timeline "Next 24 h"; "Jump to exit…" → Bocaue Barrier | "Six sources meet here. The live Waze feed refreshes about every two minutes, and the forecast sits right beside it, so the operator sees now and next together." If the feed shows stale: say so, it is a stated limitation. | 8, 10 |
| 2 | 17:00–18:45 | 1:45 | **Analyze** | Ysa / Hans | **Traffic › Descriptive** (default range is the latest 12 months, the same period as the slides): Volume by Plaza → Average Volume by Hour and Day → Arena Event Impact. **Incidents › Descriptive:** Hotspots by Km Segment (Bocaue sections) | "These are the patterns from our results: Bocaue first among plazas, Friday 4 PM the peak, show nights lifting the Arena exit. Operators can filter them by date, direction and weather (Dry/Wet)." | 12, 13 |
| 3 | 18:45–21:00 | 2:15 | **Predict** | Hans / Ysa | **Traffic › Predictive:** Traffic Volume Walk-Forward Forecast → open **"Validation evidence"** (champion rank #1 against the simple baselines) → Event Surge Impact by Exit (next event on the calendar) → Predictive Congestion State Map (next 24 h around Bocaue) | "This is where our accuracy results live in the system. Every forecast shows how it scored against a simple guess on days it never saw. Where a model is weak, the card says so." | 15 |
| 4 | 21:00–23:00 | 2:00 | **Recommend** | Hans / Ysa | **Traffic › Prescriptive:** Staffing Priority (Bocaue Barrier and Interchange, Sat 1–4 PM) → Congestion Response Advisory (Act line and "how sure") → Event Intervention Ranking (CDV/PH Arena first). **Incidents › Prescriptive:** Patrol Alert Schedule (Saturday 3 PM) → Clearance Response Protocol set to Injury (escalate at 40 min) | "Each recommendation states how sure it is. Because NLEX's real toll export ends on 24 May 2026, the staffing week shown is the first week after the record. The dates are past, but the method updates as soon as NLEX re-extracts the later days." | 16 |
| 5 | 23:00–25:00 | 2:00 | **Simulate** | Hans / Ysa | **Scenario Sandbox:** Carriageway "SB"; km range around Bocaue Barrier (Km ~25–29) → "Set a km range"; forecast day Sat 30 May 2026 [REHEARSAL: hour, 14:00 or 17:00]; Play at 10× → "Capture baseline". Command box, in Tagalog: *"Isara ang dalawang lane sa Bocaue southbound"* → Execute → **Apply** (nothing changes until Apply) → Play → read "Before / after" (speed, throughput, queue, CO₂). Optional: Confidence run (10 runs) | "In Chapter 4's worked example at the 5 PM peak, one closed lane was absorbed, but two closed lanes cut speed from 90.9 to 53.2 km/h and built a queue of about 380 m. The 95% ranges do not overlap, so the difference is real. The operator tests the closure before ordering it." | 11, 17 |
| 6 | 25:00–25:30 | 0:30 | **Decide** | Kiarra / Hans | **Sidebar → Mobile App Control Centre:** Advisories → Manage → Add advisory (pre-typed text) → **Preview** (publish only if rehearsed). Optionally Sidebar → Audit Log | "The operator decides and informs commuters, and every action is recorded in the Audit Log. The system advises; operators decide." Alt+Tab back to PowerPoint → slide 19 | 8 |

**Total:** 0:15 lead-in + 9:45 of steps = 10:00.

## Time signals (Kiarra)

Kiarra signals at three points:
- **18:45:** Predict should be starting.
- **21:00:** Recommend should be starting.
- **23:00:** Simulate should be starting.

If the team is behind, cut in this order:
1. Skip the Confidence run.
2. Skip Incidents › Descriptive in step 2.
3. Skip the Patrol Alert Schedule and show only the Clearance Protocol.

Do not cut Validation evidence (step 3) or the sandbox comparison (step 5). They carry the evidence that a strict panel will look for.

## Pre-flight checklist (by 30 minutes before)

- [ ] **Sign in beforehand** with a **Data Analyst** account, the only role that sees every tab. Keep the authenticator app on Hans's phone in case the session expires.
- [ ] Set the window to the projector resolution (1920×1080 or 1440×900). Settings › Appearance → **Light** theme, to match the slides.
- [ ] Warm every tab used above 15–30 minutes before the defense. The API runs on a free tier and is slow after a pause; Live Map tiles need 20–35 s the first time.
- [ ] Descriptive views: **leave the default range** (latest 12 months, 25 May 2025 – 24 May 2026), the period used on slides 12–14. Do not use the old "Custom 2022–2025" range from the previous run sheet.
- [ ] Overview freshness line: check "Live" vs "Feed stale". If stale on the day, say so; do not hide it.
- [ ] Sandbox: rehearse "Capture baseline" → command → **Apply** → Play, and confirm that "Before / after" fills. Note the hour chosen for Sat 30 May 2026. The live numbers will differ from Chapter 4's 5 PM example, so read them off the screen.
- [ ] Mobile Control Centre: pre-type the advisory text. If it is published, **delete it after the defense**.
- [ ] Keep PowerPoint in Slide Show on slide 18 so Alt+Tab returns to it.
- [ ] **Record a backup video** of this exact 10-minute sequence during the final rehearsal (Win+G, or OBS). Keep it on the desktop next to the deck. Backup slides B31–B38 hold static screenshots of the same steps.

## Fallbacks

- **A tab loads slowly.** Keep talking about what it will show. After 20 s, move on and return if time allows.
- **The internet or Waze feed is down.** Say that live features depend on the connection and the Waze feed, a stated limitation. Continue with the history tabs, which read from our own database.
- **The sandbox command (language model) fails.** Say it uses an outside AI service, then make the same change with the manual controls (close a lane → set stretch).
- **The whole system is unavailable.** Play the backup video, or go to the backup index (slide 22) and walk B31 → B38 in the same order.
- **Someone asks for a number that is not on screen.** "We would rather not quote that from memory. We can show it in the system or in the manuscript."

## Which finding each step operationalizes

| Step | Finding on the slides | What the operator does with it |
|---|---|---|
| Monitor | Six sources fused; live Waze beside forecast (slides 8, 10) | Sees now and next on one map |
| Analyze | Half of entries at three plazas; Friday 4 PM peak; Arena show-night uplift; southern incident hotspots (slides 12–13) | Knows where and when pressure recurs |
| Predict | Champions beat baselines (5.59% vs 7.11%; 48 h 11.51% vs 14.81%); weak models labelled (slide 15) | Knows how far to trust each forecast |
| Recommend | Staffing chance from 364-day error; 16% Act line; event ranking by 95% lower bound; 40-min escalation (slide 16) | Acts with a stated level of certainty |
| Simulate | Two closed lanes: 90.9 → 53.2 km/h, about 380 m queue, non-overlapping 95% CIs (slides 11, 17, B22) | Tests a response before ordering it |
| Decide | Advisory-only design; Audit Log (slide 8) | Publishes and is accountable |
