# UML structural and behavioural diagrams (panel comments Z6 and Z4)

These diagrams answer two panel comments:
- **Z6:** "Use UML diagrams instead of flowcharts in Chapter 3."
- **Z4:** "Show where decision intelligence and the decision happen."

All diagrams use UML 2.5 notation and are drawn from the system **as built** on 11 Dec 2026. Each component, route, table and job was checked in code, config or the database catalog. The full source list for each diagram is in the comment header of its `.puml` file.

The per-module UML activity diagrams that replace the Chapter 3 swimlane flowcharts are in the sibling folder `docs/uml/activity/` (AD-01 to AD-06, a separate work package).

## Files, captions and placement

| File | Proposed caption | Where in Chapter 3 | Sources checked |
|---|---|---|---|
| UC-01_use_case | UML use case diagram of the SmartFlow NLEX operator dashboard: the three roles, their use cases and the external systems | 3.2.1.1.2 Proposed Business Process (p. 112), before the per-module process figures. It can replace the high-level swimlanes, Figs 3.2.1.1.2.7 and 3.2.1.1.2.11 | Front-End-Dashboard/lib/auth-access.ts, lib/nav.ts; Back-End/src/middleware/auth.middleware.ts, routes/*.routes.ts (authorizeRoles); Table 4.3.1 (p. 477) |
| UC-02_use_case_mobile_jobs | UML use case diagram of the commuter mobile app and the scheduled background jobs | 3.2.1.1.2, next to UC-01 (with the mobile figures 3.2.1.1.2.8 to .11) | origin/Main-Mobile: app/_layout.tsx, app/(tabs)/_layout.tsx, frontend/components/AppHeader.tsx, app/arcade/, backend/src/routes/assistant.ts; .github/workflows/*.yml; register_weather_task.ps1 |
| SD-01_sign_in_totp | UML sequence diagram of dashboard sign-in with email, password and an authenticator code (TOTP) | 3.2.1.1.2, with the sign-in process figure. 3.13.4 Security Test can cite it | Front-End-Dashboard/app/page.tsx, lib/mfa.ts, lib/sign-in-attempts.ts; Back-End/src/routes/auth.routes.ts, middleware/auth.middleware.ts, lib/device-trust.ts, lib/user-roles.ts |
| SD-02_upload_publish_undo | UML sequence diagram of a data upload through validation Gates 1 to 4, publication to silver and gold, and undo | 3.9 ETL, next to Fig 3.9.1 | app/dashboard/data-management/page.tsx; Back-End/src/routes/upload.routes.ts, etl/{index,loader,publish,toll-hourly,undo}.ts, services/upload.service.ts, middleware/route-cache.ts |
| SD-03_decision_intelligence | UML sequence diagram of decision intelligence: prescriptive recommendation, sandbox test, the operator's recorded decision and the acceptance rate (K12) | 3.11.4 Prescriptive Analytics (p. 227), continued in 3.11.5.1 Sandbox (p. 233) | services/traffic-prescriptive.service.ts, routes/ai-sandbox.routes.ts, sandbox-*.service.ts, scenario-sandbox/{simulation,recommendation}.ts; in progress: lib/decision-cards.ts, middleware/decision-gate.ts, services/decision-log.service.ts |
| CMP-01_component | UML component diagram of SmartFlow NLEX: dashboard, mobile app, API modules, scheduled jobs, warehouse and external services | 3.2.1.2 Data Flow Diagram / 3.2.1.2.1 Proposed Data Pipeline (p. 133), replacing or accompanying Figs 3.2.1.2.1.1 and 3.2.1.2.1.2 | electron/main.js, csp.js; Back-End/src/app.ts, routes/index.ts, services/*, lib/glm.client.ts, lib/mailer.ts; .github/workflows/*.yml; origin/Main-Mobile backend/src/* |
| DEP-01_deployment | UML deployment diagram of SmartFlow NLEX: devices, Render web services, AWS RDS and Lambda, GitHub Actions, Supabase and external services | 3.14.1 (p. 257), next to Table 3.14.1.1 | electron/csp.js, package.json "build"; Back-End/src/server.ts, config/db.ts; workflows; origin/Main-Mobile:render.yaml; ENVIRONMENTS.md; z6_uml_schema/06_versions.csv |
| CLS-01_warehouse_class | UML class diagram of the warehouse dimensional model (fact constellation): facts, dimensions, declared foreign keys and logical joins | 3.10 (p. 200), replacing the notation of Fig 3.10.1 | z6_uml_schema/01-05, 07 (catalog only); etl/toll-hourly.ts, etl/canonical-exit.ts, rain-effect.service.ts, sandbox-event.service.ts, corridor-status.service.ts |
| AD-DI-01_decision_loop | UML activity diagram of the decision-intelligence loop: ingestion, descriptive, predictive, prescriptive, simulation, recorded decision, review and feedback, with the screen used at each step | Opening of 3.11, or 3.11.4 (answers Z4). Chapter 1 scope can cite it | as SD-02 and SD-03, plus lib/nav.ts, workflows, weekly_retrain.py (steps 2b, 5, 6) |

For a printed page at 200 dpi:
- UC-01, UC-02, SD-01, SD-02, SD-03 and CLS-01 fit a portrait page at 14 to 15 cm wide.
- CMP-01, DEP-01 and AD-DI-01 read best at the full text width (about 16 cm), or on a landscape page.

## Things to know before inserting them

- **Decision capture (Z4) is now in the working tree** (uncommitted, 11 Dec 2026): Accept, Modify or Reject with a note → `POST /api/audit-log/activity` → `audit_logs` → K12 on the Audit Log page (Front-End-Dashboard/components/dashboard/DecisionControl.tsx, app/dashboard/audit-log/components/DecisionsSection.tsx). The earlier `<<in progress>>` markers on UC-01, SD-03, CMP-01 and AD-DI-01 were removed and the PNGs re-rendered.
- **Split of the use case diagram.** One diagram with every actor was too dense to read in print. UC-01 covers the dashboard. UC-02 covers the mobile app and the scheduled jobs.
- **Mobile arcade.** The arcade screens are real and reachable from the header of every tab (AppHeader.tsx:74-82). The hub has four games. The manuscript now mentions them with UC-02 (Section 3.2.1.3); the earlier "not in manuscript" marker was removed.
- **Left out on purpose:**
  - routes/rag.routes.ts and rag.controller.ts: an uncommitted stub that returns a fixed reply.
  - Upstash Redis in map-comparison.controller.ts: opt-in with MAP_USE_REDIS=true and off by default. The in-process route cache is drawn.
  - routes/data-management.routes.ts: not mounted in routes/index.ts.
  - security-checks.yml: runs CI checks only and is not part of the running system.
  - CLIMATIQ_API_KEY: declared, never used.
  - gold.exit_km_post: the API does not read it; lib/km-post.ts replaces it.
- **Two things the diagrams show that the manuscript does not:**
  - The four gold toll fact tables have no primary key, unique index or foreign key; their grain is the key columns.
  - The mobile backend checks the Supabase sign-in and reads community posts for the assistant.
- **Wording to fix on p. 121.** It calls the swimlane in Fig 3.2.1.1.2.5 "the activity diagram", but that figure is a flowchart. Point it to the UML activity diagram instead.

## Conflicts found

1. **Backend host.**
   - electron/csp.js (`BACKEND_ORIGINS = https://smartflow-nlex.onrender.com`), Back-End/src/server.ts ("Production (Render)") and Table 3.14.1.1 all say **Render**.
   - ENVIRONMENTS.md says **Railway** for the API and Vercel for the web front end.
   - No render.yaml or Railway config for this API is in the repository. The only render.yaml, on branch Main-Mobile, deploys the mobile backend: service smartflow-backend, Singapore, free plan.
   - DEP-01 follows the code and the manuscript. The conflict note was taken out of its legend for print and is kept here.
2. **ENVIRONMENTS.md is out of date on two more points.**
   - It describes a file:// "known gap", but the app now loads from `app://smartflow`.
   - It says there is no build block, but package.json now has appId ph.edu.ust.smartflow.nlex with an NSIS target.
3. **The Waze ingest Lambda is not in this repository.** Only etl/index.ts:25-29, register_weather_task.ps1 and Table 3.14.1.1 name it. It is drawn from those references.
4. **The weekly retrain has two launchers:** a GitHub Actions workflow (weekly-retrain.yml) and a Windows task script (register_weekly_task.ps1). The manuscript names GitHub Actions, so the diagrams show that.
5. **OpenWeather arrives only in uploaded air-quality files.** There is no live OpenWeather call. Live weather comes from Open-Meteo, through the API's live-rain service and the hourly Windows task.

## Re-rendering

The shared style is in `_style.iuml`. It uses dpi 200, Arial 12 and a neutral grey palette.

Graphviz is not needed:
- The use case, component, deployment and class diagrams use `!pragma layout smetana`.
- The sequence and activity diagrams need no layout engine.

Render with:

    java -jar plantuml.jar -tpng docs/uml/structural/*.puml

PlantUML 1.2026.10 was used.
