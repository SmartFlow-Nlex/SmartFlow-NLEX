# Chapter 4 Review Checklist (checked against Chapter 3)

Checked on 4 Dec 2026.

Page numbers refer to two PDFs:
- **Ch4 p.X** is a page of the 332-page *Chapter4_Draft.pdf*.
- **Ch3 p.X** is a page of the full manuscript PDF (*Final_Group4_CP-2_Manuscript*).

Each item says which chapter to change.

---

## PART A. FORMATTING: make Chapter 4 look like Chapter 3

These values were measured from both PDFs.

| | Chapter 3 (target) | Chapter 4 now |
|---|---|---|
| Body text column | Starts 0.5" inside the left margin, about 5.5" wide (most pages) | Starts about 1.75" inside the margin, only about 4.25" wide (114 pages); 149 pages start 1.5" or more in |
| Heading indents | 4.x at the margin; 4.x.x and 4.x.x.x at 0.5" | Steps 0.5" deeper per level, down to 1.5" at 4.x.x.x.x |
| Figures | Up to the full text width (6"), centred on the text area | About 5" wide but starting at the deep indent, so off-centre to the right; **155 images run past the right margin** |
| Figure captions | Below the figure, centred, Arial 11, **not italic**, not bold | Italic (339 of 347) |
| Table captions | Above the table, centred, **bold** | Italic, left-aligned and wrapping (49 of 54) |
| Numbering | Section number + running number, no letters (Table 3.5.1.1 = 1st table in 3.5.1) | Chapter.section.running number with letters (Figure 4.2.2A–J); 154 captions use letters; Functional Testing uses the Ch3 style, so the chapter mixes two systems |

**Images past the right margin** are on Ch4 pp. 34, 51, 66–67, 72–73, 90–93, 116–117, 125, 133, 152, 155–156, 159, 162, 165–166, 169, 176–177, 191, 215 and 255, and on every test-case page from 258 to 303.

### A1. How to apply it in Google Docs
1. **Body paragraphs.** Format → Align & indent → Indentation options → Left **0.5"**, Special **First line 0.5"**. Keep the text justified.
2. **Headings.**
   - 4.1, 4.2, 4.3, 4.4: Left indent 0.
   - All deeper headings: Left 0.5".
   - Then Format → Line & paragraph spacing → **Keep with next**.
3. **Each figure.**
   1. Click the image → Image options → Size: width up to **6"** (lock aspect ratio). Set wrapping to **In line**.
   2. Put the cursor on the image's line → Indentation Left 0, First line None → **Centre**.
   3. With the cursor still on that line → **Keep with next**, so the image never separates from its caption.
4. **Figure captions.** Centre, Left indent 0, Arial 11, **remove italics**, not bold.
5. **Table captions.** Centre, Left indent 0, **Bold**, remove italics, **Keep with next**.
6. **Tables.**
   - Make each table the text width.
   - Widen columns so headers don't break mid-word (Table 4.2.15, p.154, shows "Ra|nk" and "rea|che|d").
   - Right-click → **Pin header row** so long tables repeat the header on each page.
   - Table properties → uncheck "Allow row to overflow across pages".
7. **Paragraphs split across pages.** Select all → Format → Line & paragraph spacing → **Keep lines together**.

### A2. Layout problems to fix by hand
- **Captions pushed to the next page, away from their figure:**
  - p.70: Fig 4.2.15
  - p.256: Fig 4.3.25B
  - p.271: Fig 4.3.5.2.1.29
  - p.286: Fig 4.3.5.2.1.62
  - p.288: Fig 4.3.5.2.1.67
  - p.292: Fig 4.3.5.2.1.78
  - p.296: Fig 4.3.5.2.1.87
  - p.298: Fig 4.3.5.2.1.92
  - p.301: Fig 4.3.5.2.1.101
- **Table 4.3.8:** the caption is the last line of p.303 and the table starts on p.304.
- **Heading "4.3.5.3 TCC Operators"** sits alone at the bottom of p.307, with no text under it.

### A3. [SCREENSHOT] placeholders still in the text (11)

| Figure | Page | Screenshot needed |
|---|---|---|
| 4.2.49F | p.179 | Scenario Sandbox, Event day (My Chemical Romance, venue strip) |
| 4.2.49G | p.179 | Event day note, Busy night |
| 4.3.3 | p.220 | "Waiting for access" screen for a no-role account |
| 4.3.4A | p.221 | Traffic Descriptive, Weather: Wet |
| 4.3.5A | p.224 | Traffic Predictive, "Does weather change the forecast?" |
| 4.3.8A | p.227 | Incidents Descriptive, Wet, like-for-like line |
| 4.3.17B | p.240 | Live Map flood pin and jam card |
| 4.3.21C | p.249 | Data Management "What should happen to this file?" |
| 4.3.22A | p.251 | Check-only run, "Days in this file" |
| 4.3.22B | p.251 | Undo upload preview |
| 4.3.24E | p.254 | Audit Log "Where maintenance waits" / "Most active users" |

### A4. Figure and table numbering errors
- **Duplicate figure numbers:**
  - 4.2.17D appears twice (pp.78 and 80).
  - 4.2.30G appears twice (p.117).
  - 4.3.5.2.1.6 appears twice (pp.260–261), and .15 is skipped.
- **Figure numbers that don't exist:**
  - 4.2.7 itself and 4.2.7E
  - 4.2.41B
  - 4.2.47A–B
  - 4.2.48A–B
  - 4.2.49C–E (4.2.49E is still cited in the text)
- **Table 4.3.7 is missing:** the numbering jumps from 4.3.6 to 4.3.8.
- **Wrong heading number:** "4.3.5.2.1 Dashboard Functional Testing" (p.258) sits under 4.3.4.2, so it should be **4.3.4.2.1**. Its 108 figures then become 4.3.4.2.1.1–.108.
- **Table 4.2.2 title** (p.26) ends with a stray ")".
- **Fig 4.3.17B** (flood report, p.240) is filed under 4.3.17 "Forecast Map Set to a Later Hour", which is a different topic.

> **To match Chapter 3 fully**, Ch4 would switch to section-based numbering with no letters (e.g. Figure 4.2.1.1.2.1) and update every in-text reference. That is about 400 captions. It is safe to do with a script on a .docx export, but risky by hand.

---

## PART B. MUST-FIX (a panel would catch these)

### B1. Test cases for REMOVED features are marked "Passed" (Ch4)
Ch4 says the booth plan, fleet-size placement, TOPSIS rankings and clearance optimisation were removed on 3 Nov 2026 (p.213, p.310). These test cases still test them, and all are marked Passed:

| Test case | Page | What it tests |
|---|---|---|
| TC-D-TR-12 | p.270 | Booth Staffing Plan ("Booths per plaza per hour", 150–800 veh/h slider) |
| TC-D-TR-14 | p.270 | "Read the TOPSIS ranking" |
| TC-D-IN-14 | p.277 | Resource Staging (MCLP), Fleet size and Coverage radius sliders |
| TC-D-IN-16 | p.278 | Clearance Protocol, "Max units 1 and 6, β, Δ" |
| TC-D-IN-17 | p.278 | "Dispatch N units… with EVPI and VSS" |
| TC-D-EM-06 | p.282 | "TOPSIS ranking… dynamic tolling recommendation" |

Also check TC-D-IN-18 (scenario/sensitivity tables) and TC-D-TR-13 ("top 3 get counter-flow alert").

- **Fix:** re-test the current features and replace these forms. Or mark them "Not Applicable – Feature removed", as was already done for TC-D-IN-04.
- **Ch3 has the same problem.** These UAT scenarios test removed features:
  - UAT-IO-2: "Fleet size 4, radius 8 km" (p.241)
  - UAT-IO-3: "default costs" (p.242)
  - UAT-TC-2: "350 veh/booth-h" (p.243)

### B2. 4.4 Summary contradicts the 4.2 body (Ch4 pp.308–310)
- **4.4.1** has five errors:
  - "20 of 21 holidays" should be **21 of 21**.
  - "12.1%" should be **12.0%**.
  - "7.3% more crashes" should be **6.3%**. Also change "about 7%" on p.63.
  - "58 show nights, median 17.2%" should be **46 nights at 23.0% plus 11 Clark nights at 9.8%**.
  - "crashes within 5 km of the arena were **58.7%** higher" appears nowhere in the body. Delete it, or add the analysis to 4.2.
- **4.4.2 traffic volume KPI.** It judges the KPI on the 48-hour model (11.51%). Ch3 Table 3.6.1 defines K1 as the **daily corridor forecast, days 1–14**, so report **5.32% → Green**. The 48-hour result can stay as a second result.
- **4.4.2 clearance KPI.**
  - It calls Table 3.6.2 "Mean Time to Resolve", but Ch3's name is **Incident Clearance Time (MTTC)**.
  - It says crashes cleared in **27.2 min**. The body says accidents **29 min (Green)**, injury accidents **68 min (Red)** and breakdowns **74 min (Red)**. The figure 27.2 appears nowhere else.
- **4.4.2 CO₂ KPI.** Ch3 Table 3.6.3 measures accuracy against the inventory, not measured emissions. So rate it **5.63% → Green**.
- **4.4.2 simulation KPI.** Run time was 5.5–7.3 s against the 120 s target, so it is **Green**. Acceptance waits for UAT.
- **4.4.2 missing pieces:**
  - K6 (coverage) and K14 (secondary-incident rate) are never reported, and K4's C-index is missing.
  - Add a short K1–K14 red/amber/green summary.
- **4.4.3** says "The dashboard objective is met" before UAT has been run. Soften it until there are results.

### B3. Table 4.2.27 has old values (Ch4 p.213)

| Row | Table 4.2.27 says | Body says |
|---|---|---|
| Held-out test | 294 days / 111,504 plaza-hours / 11.87% | 364 days / 136,487 / **10.28%** |
| Event ranking | "7 of 19, each from 118 past event days" | 5 exits from **57** verified nights |
| Incident forecast vs. repeating last week | "12.4% / 12.5% vs 17.1% / 18.4%" | 14.6 a day (12.0%) vs 15.8 (13.0%) |
| Alert hours | 73 | **74** |
| Fatal accidents | 10 | **12** |
| Saving range | 1,072–2,723 t | **4,904–12,864 t** |

Also on p.213:
- The summary line under the table still says "11.87%".
- "Days 15 to 90 failed" contradicts p.170, which uses 74 passing days.

**Table 4.2.16 title** (p.160) says "1–14 July 2026", but the text and totals are for **25 May – 7 June 2026**.

### B4. Stress test (Ch4 p.303 vs Ch3 3.13.6)
- Ch4 says the plan is in "Section **3.13.2**", but 3.13.2 is the Unit Test. The stress test is **3.13.6** (p.238).
- **The criteria differ:**
  - Ch3: 4 criteria, 4 scenarios, 50 concurrent operators.
  - Ch4: 5 criteria, 5 scenarios, 500 virtual users.
  - STC-01 to STC-04 mean different things in each chapter.
- **Decide which plan is final**, then change the other chapter to match.

### B5. UAT (Ch4 4.3.5 p.307 vs Ch3 3.13.7 pp.240–243)
- Ch3 plans 10 operators, 5 analysts and **15 commuters**, two rounds, and an SUS benchmark of 68.
- Ch4 has no sample sizes, no commuters and no SUS benchmark, and its 4.3.5.1–.3 headings are empty.
- If commuters are dropped, also update Ch3 Table 3.13.7.4 and the usability requirement (p.134), which says the **mobile app** must pass UAT.

### B6. Unit and integration tests (Ch3 3.13.2–3.13.3 vs Ch4 Table 4.3.6 pp.256–257)
- **Ch3 promises:**
  - 24 unit tests (TC-UT-01–24) and 23 integration tests (TC-IT-01–23).
  - Write tests run "only against a copy of the database".
- **Ch4 reports:**
  - Different counts and no test IDs.
  - Integration: 26 cases, 15 passed, 6 failed, and 5 "not run because they would write to the database".
- **Fix:** update the counts and IDs in Ch3. Run the 5 write tests on a database copy as Ch3 promises, or explain why they weren't run.

---

## PART C. CHANGE CHAPTER 3 (Ch3 is out of date; Ch4 matches the system)

1. **Role permissions.** Ch4 Table 4.3.1 is what the code enforces and what was tested. Update these Ch3 parts to match:
   - Table 3.2.1.1.2.1 (p.85)
   - the role narratives (pp.90–98)
   - section 3.3
   - FR-15 and FR-18 (p.132)
   - swimlanes 3.2.1.1.2.3–.7

   The differences:
   - Emissions: Ch3 gives it to TCC and Analysts; Ch4 gives it to **Analysts only**.
   - Maintenance editing: Ch3 says TCC only; Ch4 says **Analyst and TCC**.
   - Sandbox: Ch3 opens it to all three roles; Ch4 says **not the Incident Operator**.
   - Data Management: Ch3 gives TCC and Incident Operators view access; Ch4 says **Analysts only**.

   Also add the "Waiting for access" state.
2. **Old prescriptive methods are still in Ch3 outside 3.11.4**, which Ch3's own 3.11.4 contradicts. Remove them from:
   - 3.12.3 items 19–21 (p.230)
   - Table 3.11.6.1 rows (pp.213–224):
     - TOPSIS weights
     - "Act if urgency ≥ 0.7"
     - 350 veh/booth-hour
     - 1–6 units
     - unit cost of 1,500 PHP
     - radius 8 km / fleet 4
     - ±1/√n
   - Table 3.13.1.1 (EVPI/VSS, p.233)
   - the unit-test list (p.234)
   - Ch2 (pp.45–62)

   After that, Ch4 p.147 and p.310 should stop saying "Chapter 3 planned fuzzy rules and LP". Say "an earlier development version used…" instead. Our Chapter 5 needs the same one-word change.
3. **KPI tables:**
   - Tables 3.6.1 and 3.6.5 still say "80/20 split" (p.135). Ch3 3.11.2.1 and Ch4 use 26 rolling origins.
   - The Table 3.6.2 data source says "2022–2025".
   - Ch3 refers to **K15/K16** (pp.208, 219), but the table stops at K14.
4. **Rain-day rule:**
   - Ch3 (p.210) uses the daily mean above 0.3 mm and peak-hour bands.
   - Ch4 (p.8, Table 4.1.9) uses a daily **sum ≥ 1.0 mm**, the bands 1–10 / 10–30 / 30+ mm, plus exclusions (24 Dec – 2 Jan, under 20 h of readings).
5. **Hotspot ranking:**
   - Ch3 3.11.1.4 (p.180) ranks per km.
   - Ch4 ranks by count, and so does Ch3's own Table 3.11.6.1.
   - Change 3.11.1.4 to "ranked by count".
6. **Delay-induced CO₂:**
   - Ch3 (p.183) says 1,338 t (0.16%), the queue clears on reopening, and cites the U.S. DOE.
   - Ch4 (p.89) says **10,994 t (1.31%)**, the queue drains as the lane reopens, and cites Argonne.
   - Use one model and one citation in both.
7. **Methods Ch4 uses that Ch3 doesn't describe:**
   - Toll-file day screen (Ch4 p.13)
   - 2022–2024 toll scaling (Ch4 p.8)
   - Weather-free model for future days (Ch3 p.170 still says climatology)
   - Like-for-like crashes per million vehicles
   - Rainy-hour jams
   - Flood reports within 1.5 km
   - Response time by service
   - Air quality by month
8. **Daily volume model:**
   - Ch3 pp.184–185 has the "20%/10% of days" test, "14 days" and "no holiday regressor".
   - Ch4 p.94 has **26 origins, 90 days, three baselines and Prophet with holidays**.
9. **Other models:**
   - Spatial models (Ch3 p.190): update to "tested on 26 start dates; neither beat a simple guess".
   - Jam-speed SARIMAX, gridlock and secondary-incident models (Ch3 pp.189, 194) have no results in Ch4. Remove them or report them.
10. **Retraining:**
    - Ch3 gives 22:23 (p.198), 22:00 (p.226) and a 25% tolerance.
    - Ch4 (p.250) gives **10 p.m. Sunday** and champion vs challenger.
    - Also: Lambda vs a "separate host", and 3 vs 4 retrain jobs, in Ch3 3.14 (pp.245–246).
11. **Staffing error:** Ch3 p.201 says 17% / 6.5%. Ch4 says **10.28% / 5.59%**.
12. **Sandbox and AI:**
    - Ch3 p.207 says 1,532 checks on 21 Oct. Ch4 says **1,534** checks, and 65 on **10 Nov**.
    - Ch3 mentions "booth closures", which Ch4 doesn't show.
    - Ch3 says OpenRouter zero data retention is "optional". Ch4 says it is **required on every request**.
13. **3.14 Deployment (p.247)** lists as future work three things Ch4 says are done: roles in server metadata, verified TLS and security headers.
14. **Mobile app:**
    - Forecast horizon: Ch3 says 168 h (FR-10 p.131, 3.8e p.157); Ch4 says 1–24 h (p.322).
    - Languages: "English, Tagalog or a mix" vs "English or Tagalog".
    - Photos: one vs up to four photos or videos.
    - Ch3 says the assistant's tools return forecasts. Ch3 itself (p.208) and Ch4 say they don't.
15. **Data sources:**
    - Events: 159 vs 145 of 155.
    - Waze end date: 18 vs **19** April 2026.
    - The "Apprehension and Undercap" table is only in Ch4 Table 4.1.1, and is unused.
    - CO factor: only Ch4 has one.
    - Community reports wording (Ch4 p.4).
16. **Page names:** use the Ch4 sidebar names in both chapters (Simulation/Scenario Sandbox, Mobile App Control Centre, Overview, Live Map).
17. **Functional tests:** Ch3 has no functional-test plan, although Ch4 runs 108 TC-D cases. Add a short subsection to 3.13.

## PART D. CHANGE CHAPTER 4

1. **Model selection rule (p.138).** It says a model is used only if it is significantly better. But the Random Forest, XGBoost and Cox models are served while "not significant" (p.117). Restate the rule as Ch3 does (p.188), where significance only breaks ties.
2. **Incident forecast "validated days".** p.161 says days 1–14, p.170 says 74 days, and Table 4.2.27 says something else. Use one rule.
3. **48-hour model:**
   - p.95 says weather is used in the "hourly" forecast. Ch3 p.192 says forecast-hour rainfall is never an input.
   - WAPE is 11.51% in one place and 10.6% in Table 4.2.12 (p.113).
4. **Sandbox vs. event forecast:**
   - p.179 says CDV "not clearly above a normal day", but p.107 gives 1.204.
   - p.180 says "7 exits, 1.4–10.4%", but the event forecast ranks 5 exits.
   - p.177 gives fleet mix a "seven-day horizon"; the fleet-mix forecast is 30 days.
5. **p.140 and p.310 misstate Ch3.** Ch3 already names Prophet and the volume-derived CO₂ model.
6. **Incident Random Forest (p.117).** It says the model uses "rain", but Ch3 p.188 says the served form is weather-free. Say which form is served.
7. **Bronze layer (p.8).** "every file" should be "every **incident** file". Toll data skips bronze.
8. **Assistant name:** "Navie" (p.327) vs "**Lex**" (p.328). Pick one. Also name the Qwen model in 4S.
9. **Maintenance clash rule:**
   - Table 4.3.5 (p.245) says a clashing job is *refused*.
   - Ch4's own figures (p.247) show a clash *warning* and a saved conflict.
   - Ch3 says warn and allow.
   - Check the app and fix the table.
10. **Security tests (Table 4.3.9):**
    - Ch3 3.13.5 also lists second-factor bypass, tampered tokens, injection, a dependency audit and a secrets scan.
    - Masking of a **name** isn't tested, although Ch3 says names are masked.
    - Add these tests or mark them not run.

## PART E. SMALL SLIPS INSIDE CHAPTER 4

**Wrong numbers**
- p.16: total entries are 132,804,737, but Table 4.2.1 gives 132,760,939.
- Table 4.2.7 (p.75): the May 2026 row is a full 31-day month, past the 24 May cutoff. The rows sum to 855,598 t, not 838,642.
- Plaza shares of 50.8% and 25.8% include SCTEX. Without it they are 51.0% and 25.9%.
- Human error is 4,380 in the text but 4,379 in Table 4.2.5. Vehicle faults are 400 vs 401.
- p.41: "1,328 days… 502 dry" doesn't fit 401 rain days.
- Test dispatches: 10,322 vs 10,311 (pp.127–128).
- Km posts: Balagtas 34 vs 33, and Sta. Ines 87 vs 88 (Tables 4.2.15 and 4.2.16).
- Pulilan–San Simon: about 12 incidents a day (p.124) vs 16.6 a day (p.161).
- Macro-F1: 0.637 (Table 4.2.11) vs 0.631 (Table 4.2.13). Add a note explaining the difference.
- Incidents cards: "four" in the text vs "(6)" in Table 4.3.3 (p.228).
- Flood delay: 36 min (p.221) vs 37 min (p.239).
- Bisaya: included at p.206, missing at p.258.

**Wrong references**
- p.47: "4.2.1.2.4 / 4.2.1.2.6" should be 4.2.1.2.3 / 4.2.1.2.5.
- p.258: "Sections 4.3.1 to 4.3.4". The sandbox is in 4.2.3.4 and the Mobile App Control Centre is in 4S.1.

**Text slips**
- p.221: an editing note was left in the text: "…use the figure your screenshot shows."
- p.62: duplicated phrases.
- pp.324–325: a repeated paragraph ("The corridor view gives drivers the full picture…").
- Missing full stops:
  - p.221: "22 dry ones Holidays"
  - p.309: "clearance times The CO₂"

## Note on the code
The working tree has new uncommitted files: `Back-End/src/controllers/rag.controller.ts` and `rag.routes.ts`. They are only a stub that returns a fixed reply, so Ch3's line "No retrieval-augmented generation index is used" (p.208) is still true. If the RAG feature ships before submission, update Ch3 3.11.5 and Ch4.
