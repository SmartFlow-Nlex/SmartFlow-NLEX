# SmartFlow NLEX stress tests (k6)

Load and stress tests for the backend API, written for test cases STC-01 to STC-05.

| Test case | Criterion | Where it is measured |
| --- | --- | --- |
| STC-01 Latency | 95% of requests under 3.0 s at 500 VUs | `stress.js`, 500-VU hold window only |
| STC-02 Transactions | at most 0.5% of requests answered 5xx | `stress.js`, whole run |
| STC-03 Success rate | HTTP errors under 1% (4xx, 5xx, timeouts, refused connections) | `stress.js`, whole run |
| STC-04 Stability | at least 99.5% uptime, no manual restart | `soak.js`: 1 req/s `/api/health` monitor + server process id |
| STC-05 Resources | CPU and memory at most 80% at peak | `stress.js` hold window: `tools/sample-resources.ps1` |

## Safety rules

- **Never run against production or the shared AWS RDS database.** `config.js` refuses the production backend
  (`smartflow-nlex.onrender.com`). `tools/start-server.ps1` refuses any database URL on `rds.amazonaws.com`, and
  `tools/run.ps1` only runs against the server process that `start-server.ps1` started.
- `Back-End/.env` is not edited. The test database URL is given to the server process only.
- No application code is changed. The API already exempts this machine from its rate limits (see below).

## Layout

```
stress/
  config.js                 target, guards, STC targets and thresholds, endpoint mix, request helpers
  smoke.js load.js stress.js soak.js   one script per scenario (profiles in config.js)
  lib/auth.js               token for the Emissions endpoints (shared by all VUs)
  lib/scenario.js           builds each script's exports
  lib/summary.js            writes results/<date>_<test>_summary.json
  tools/test-db.ps1         the isolated test database: a local Docker copy of the warehouse (check, dump, restore)
  tools/start-server.ps1    starts the API against the test database, no file watcher, logs captured
  tools/run.ps1             safety check, warm-up, resource sampling, k6, report
  tools/sample-resources.ps1  CPU and memory sampler (STC-05)
  tools/warmup.js           fills the cache before a measured run (not measured)
  tools/report.mjs          STC values and verdicts from one run's files
  results/                  everything a run writes, dated
```

## Scenarios

Every scenario runs three things at once:

- **cached**: VUs that open dashboard pages. Each visit sends the page's data requests in parallel, as the browser
  does, then waits 1-3 s. The cache behaves as it does for real visitors (`X-Cache` HIT, STALE or MISS is recorded).
- **uncached**: a few VUs that send one request at a time with `x-cache-bypass: 1`. The API honours that header only
  from this machine; it skips the route cache and the services' own caches, with no request coalescing, so every
  request is built from the database. This is the worst case of a cache miss. Live feeds (Waze via Upstash, rain
  via Open-Meteo) are never bypassed, so k6 never drives those outside services directly.
- **health**: one `/api/health` request per second. Uptime for STC-04, and the database round trip the server
  reports (`dbMs`), which shows slow or dropped database connections as they happen.

| Script | VUs at hold (normal + uncached) | Ramp-up / hold / ramp-down |
| --- | --- | --- |
| `smoke.js` | 5 (4 + 1), starting from 1 | 30 s / 1 min / 10 s |
| `load.js` | 100 (95 + 5) | 3 min / 10 min / 1 min |
| `stress.js` | 500 (490 + 10) | 5 min / 10 min / 2 min |
| `soak.js` | 100 (95 + 5) | 2 min / 45 min / 1 min |

Override with `-e PEAK_VUS=.. -e UNCACHED_VUS=.. -e RAMP_UP=.. -e HOLD=.. -e RAMP_DOWN=..` (pass through
`-K6Args`). Every request is tagged `cache` (cached/uncached) and `phase` (ramp-up/hold/ramp-down), so the report
gives cached and uncached results separately, and STC-01 is judged on the hold only.

### Endpoints

Query strings are exactly as the pages build them (the same URLs the server's cache warmer keeps warm).

| Page (share of visits) | Endpoints |
| --- | --- |
| Overview (20%) | `/api/dashboard/overview`, `/api/dashboard/corridor-status/full` (live) |
| Traffic (20%) | `/api/traffic/analytics?months=12`, `/api/traffic/forecast?months=12&split=80_20`, `/api/traffic/prescriptive`, `/api/traffic/weather-evidence` |
| Incidents (20%) | `/api/incident/analytics?months=12`, `/api/incident/event-breakdown?months=12`, `/api/incident/predictive?months=12&weather=all&volumeToggle=off`, `/api/incident/spatial`, `/api/incident/severity` |
| Emissions (15%) | `/api/emissions/analytics?months=12`, `/api/emissions/prescriptive?months=12`, `/api/emissions/fleet-mix?days=180`, `/api/emissions/forecast` (these four need a token), `/api/emissions/fleet-profile` |
| Live Map (25%) | `/api/map-comparison/real-time`, `/api/map-comparison/live-overview`, `/api/map-comparison/live-rain` (live), `/api/map-comparison/exits`, `/api/map-comparison/forecast?hours=1` |

Edit `PAGES` in `config.js` to change the mix.

## Before the first run

1. **The isolated test database.** The API reads one shared RDS instance in every environment (`ENVIRONMENTS.md`),
   so the tests use a local Docker copy, made with `tools/test-db.ps1`:

   | Step | Who | Touches RDS? |
   | --- | --- | --- |
   | `.\tools\test-db.ps1 check` | you | yes: a few catalog queries (version, size, extensions, largest tables) |
   | `.\tools\test-db.ps1 dump` | you, off-peak, team told first | yes: reads every table once, one connection |
   | `.\tools\test-db.ps1 restore` | anyone | no |

   The copy runs in the container `smartflow-stress-db` (image `postgis/postgis:17-3.5`; the warehouse uses PostGIS
   and pg_trgm) on `127.0.0.1:5433`, analyzed after the restore and capped at 2 CPUs and 1 GB like an RDS micro
   instance. RDS credentials come from `Back-End/.env` and are never printed. The dump and the generated local
   password stay in `stress/db/` (git-ignored). `.\tools\test-db.ps1 url` prints the URL for `start-server.ps1`.
   `start-server.ps1` refuses RDS URLs, then checks the API's own TCP connections after boot and stops it if any
   Postgres connection goes anywhere but the test database.
2. **A test account** for the four Emissions endpoints (TCC operator or Data analyst role, authenticator app set up).
   Give k6 a token in one of two ways:
   - `SF_TOKEN`: the access token from a signed-in dashboard session. It lasts about an hour, so copy it just before
     the run.
   - `SF_SUPABASE_URL`, `SF_SUPABASE_ANON_KEY`, `SF_EMAIL`, `SF_PASSWORD`, `SF_TOTP_SECRET` (the base32 secret of the
     account's authenticator): k6 signs in once in `setup()` with the password and a TOTP code.

   Put these lines in `stress/.env.local` (git-ignored; `run.ps1` loads only `SF_*` lines from it and clears them
   when the run ends), or set them in the shell. One token is shared by all VUs. The API remembers an accepted token for a minute, so Supabase sees about one
   check a minute. The run stops at the start if the token would expire before the end. `-e SKIP_AUTH=1` leaves the
   Emissions endpoints out instead.
3. **Close other programs.** k6 and the API share this machine, and STC-05 reports whole-machine memory as context.

## Running

PowerShell, from the `stress` folder:

```powershell
# 1. Start the API against the test database (prints the pid; logs go to results/)
.\tools\start-server.ps1 -DbUrl (.\tools\test-db.ps1 url)

# 2. Token (either way)
$env:SF_TOKEN = "<access token>"

# 3. Smoke first; look at the results before going further
.\tools\run.ps1 -Test smoke

# 4. Then
.\tools\run.ps1 -Test load
.\tools\run.ps1 -Test stress -Quiet
.\tools\run.ps1 -Test soak -Quiet

# Stop the API afterwards
Stop-Process -Id (Get-Content .\results\.server.json | ConvertFrom-Json).pid
```

The running `smartflow-stress-db` container is picked up automatically for STC-05 (`-DbContainer` names another).
Options: `-Quiet` hides k6's per-second progress lines, `-NoRaw` skips the per-request file (large for stress and
soak), `-SkipWarmup`, and `-K6Args '-e','HOLD=5m'` for any k6 argument. `-K6Args '-e','EXCLUDE_LIVE=1'` leaves the
live feeds out: use it if a live feed answers errors, because an error is never cached and every request would then
reach Upstash or Open-Meteo.

`run.ps1` waits for the server's cache warmer (two minutes after start), asks for every public URL once, starts the
resource sampler, runs k6, stops the sampler and writes the report. k6 exits with code 99 when a threshold fails;
that is a result, not a broken run.

## Output (`results/`, dated `yyyy-MM-dd_HHmm`)

| File | Contents |
| --- | --- |
| `<date>_<test>_summary.json` | full k6 summary: every threshold and sub-metric (the access token is redacted) |
| `<date>_<test>_raw.csv.gz` | every request and metric sample |
| `<date>_<test>_resources.csv` | CPU and memory every 2 s, server pid |
| `<date>_<test>_stc.csv`, `_stc.txt` | STC values, targets and verdicts, plus Actual Result and Remarks text |
| `<date>_<test>_endpoints.csv` | latency and errors per endpoint, cached and uncached |
| `<date>_<test>_server_anomalies.log` | server log lines about database connections, 5xx and unhandled errors |
| `<date>_<test>_k6.log` | k6 warnings (timeouts, refused connections) |
| `server_<date>.out.log`, `.err.log` | the API's own output for the whole time it ran |

A verdict is Passed, Fail or **Not measured**: an empty sub-metric or a missing resource file never counts as a pass.

## How STC-05 is measured

`tools/sample-resources.ps1` runs during the test, using only built-in Windows counters. It aims for one sample every
2 s; each `docker stats` call takes a few seconds itself, so with the database container sampled the real interval is
about 4-6 s, and the report states the measured interval. Process CPU is the average over each interval.

- **API process CPU**: process CPU time used between samples, divided by elapsed time and by the number of logical
  cores (the basis of Task Manager's per-process column). The verdict uses this, with the API's memory as a share
  of RAM. The same figure as a share of one
  core is also reported: Node runs its JavaScript on one thread, so a value near 100% of one core means the event
  loop is saturated even when the share of the whole machine looks small.
- **API process memory**: working set, as MB and as a share of installed RAM.
- **Whole machine**: total CPU and memory, k6 included (k6 runs on the same machine), reported as context.
- **Test database**: `docker stats` for the container: CPU as a share of its CPU cap (2), memory as a share of its
  memory cap (1 GB). Reported, not judged.

The report takes the peaks inside the hold window.

## Rate limits

`Back-End/src/middleware/rate-limit.ts` limits each client address per 15 minutes: 3000 requests of any kind, 600
reads that miss the cache, 200 writes. Requests from this machine (loopback, no proxy headers) skip every limit
(`isLocalRequest` in `middleware/client-ip.ts`). Because k6 and the API run on the same machine, no exemption is
needed, and `run.ps1` targets `127.0.0.1` for that reason. The report counts 429 responses as an anomaly; it should
be 0. Running k6 from another machine would need a test-only exemption in the application; it has not been added.

## Limits of these results

- k6, the API and the Docker test database share one laptop, so they compete for CPU and memory. A dedicated
  load-generator machine would give cleaner numbers. Stop unrelated containers and programs before a measured run.
- The test database is a local copy capped at an RDS micro instance's size, not RDS itself: no network latency to
  AWS and no burst-credit throttling, so its query times will differ from RDS.
- The soak holds 45 minutes because one Supabase access token lasts about an hour; problems that build up over
  several hours are not covered.
- Outside services are kept out of the load: live feeds are served from the API's cache and never bypassed, and all
  VUs share one token. The API checks a token with Supabase at most once a minute per token, but it does not merge
  checks that start at the same moment, so when the minute runs out, every token request arriving during that one
  check (a fraction of a second) triggers its own check.
- The health monitor and the setup sign-in run outside the "500 VUs", which count only the VUs on the request mix.
