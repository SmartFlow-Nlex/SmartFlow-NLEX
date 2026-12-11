// Shared configuration for every SmartFlow NLEX stress scenario (smoke, load, stress, soak).
//
// What lives here:
//   - the target and the guards that keep these tests off production,
//   - the five pass criteria (STC-01 .. STC-05) and the k6 thresholds built from them,
//   - the endpoint mix (dashboard pages, as the pages request them),
//   - the request helpers that tag every request so cached and uncached paths are reported apart.
//
// Nothing here changes application code. Run commands are in README.md.

import http from 'k6/http';
import { check, sleep } from 'k6';
import exec from 'k6/execution';
import { Rate, Trend, Counter } from 'k6/metrics';

// ---------------------------------------------------------------------------------------------------------------
// Target and guards
// ---------------------------------------------------------------------------------------------------------------

export const BASE_URL = (__ENV.BASE_URL || 'http://127.0.0.1:4000').replace(/\/+$/, '');

/* Production (the Render backend every installed dashboard calls) and the shared AWS RDS host are refused outright.
   Any other non-loopback host needs ALLOW_REMOTE=1: from another machine the API's rate limits apply and the
   x-cache-bypass header is ignored (both only trust this machine), so the uncached results would not be uncached. */
const PRODUCTION = [/smartflow-nlex\.onrender\.com/i, /rds\.amazonaws\.com/i];
const LOOPBACK = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;

if (PRODUCTION.some((r) => r.test(BASE_URL))) {
  throw new Error(`Refusing to run: ${BASE_URL} is production. Point BASE_URL at the local or staging backend.`);
}
if (!LOOPBACK.test(BASE_URL) && __ENV.ALLOW_REMOTE !== '1') {
  throw new Error(
    `BASE_URL ${BASE_URL} is not this machine. Rate limits and the cache-bypass header only trust loopback callers; ` +
      'set ALLOW_REMOTE=1 if you have applied the test-only rate-limit exemption and accept that "uncached" ' +
      'requests will be served from cache.',
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Pass criteria (test case sheet)
// ---------------------------------------------------------------------------------------------------------------

export const TARGETS = {
  p95Ms: 3000, //          STC-01  95% of requests under 3.0 s at 500 VUs
  serverErrorRate: 0.005, // STC-02  at most 0.5% of requests end in a 5xx
  httpErrorRate: 0.01, //   STC-03  HTTP errors (4xx, 5xx, timeouts, refused connections) under 1%
  uptime: 0.995, //         STC-04  at least 99.5% uptime, no manual restart
  resourcePct: 80, //       STC-05  CPU and memory at most 80% at peak (measured outside k6: tools/sample-resources.ps1)
};

// ---------------------------------------------------------------------------------------------------------------
// Endpoint mix
// ---------------------------------------------------------------------------------------------------------------

/* Read endpoints grouped by the dashboard page that loads them, with the query strings exactly as the pages build
   them (the same URLs the server's cache warmer keeps warm, so "cached" means what a real visitor gets).
   weight = share of page visits. auth = needs a signed-in TCC operator / Data analyst token.
   live = a live feed that calls an outside service on a miss (Upstash Redis for Waze, Open-Meteo for rain); live
   feeds are never sent the cache-bypass header, so k6 never drives those services directly. */
export const PAGES = {
  overview: {
    weight: 20,
    endpoints: [
      { name: 'dashboard/overview', path: '/api/dashboard/overview' },
      { name: 'dashboard/corridor-status/full', path: '/api/dashboard/corridor-status/full', live: true },
    ],
  },
  traffic: {
    weight: 20,
    endpoints: [
      { name: 'traffic/analytics', path: '/api/traffic/analytics?months=12' },
      { name: 'traffic/forecast', path: '/api/traffic/forecast?months=12&split=80_20' },
      { name: 'traffic/prescriptive', path: '/api/traffic/prescriptive' },
      { name: 'traffic/weather-evidence', path: '/api/traffic/weather-evidence' },
    ],
  },
  incidents: {
    weight: 20,
    endpoints: [
      { name: 'incident/analytics', path: '/api/incident/analytics?months=12' },
      { name: 'incident/event-breakdown', path: '/api/incident/event-breakdown?months=12' },
      { name: 'incident/predictive', path: '/api/incident/predictive?months=12&weather=all&volumeToggle=off' },
      { name: 'incident/spatial', path: '/api/incident/spatial' },
      { name: 'incident/severity', path: '/api/incident/severity' },
    ],
  },
  emissions: {
    weight: 15,
    endpoints: [
      { name: 'emissions/analytics', path: '/api/emissions/analytics?months=12', auth: true },
      { name: 'emissions/prescriptive', path: '/api/emissions/prescriptive?months=12', auth: true },
      { name: 'emissions/fleet-mix', path: '/api/emissions/fleet-mix?days=180', auth: true },
      { name: 'emissions/forecast', path: '/api/emissions/forecast', auth: true },
      { name: 'emissions/fleet-profile', path: '/api/emissions/fleet-profile' },
    ],
  },
  liveMap: {
    weight: 25,
    endpoints: [
      { name: 'map-comparison/real-time', path: '/api/map-comparison/real-time', live: true },
      { name: 'map-comparison/live-overview', path: '/api/map-comparison/live-overview', live: true },
      { name: 'map-comparison/live-rain', path: '/api/map-comparison/live-rain', live: true },
      { name: 'map-comparison/exits', path: '/api/map-comparison/exits' },
      { name: 'map-comparison/forecast', path: '/api/map-comparison/forecast?hours=1' },
    ],
  },
};

/** SKIP_AUTH=1 drops the token-only endpoints (for a first smoke run before a test account exists). */
export const SKIP_AUTH = __ENV.SKIP_AUTH === '1';
/* EXCLUDE_LIVE=1 drops the live feeds, so no request in the run can reach Upstash or Open-Meteo. Use it whenever a live
   feed answers errors: an error is never cached, so each request would rerun the handler and its outside call. */
export const EXCLUDE_LIVE = __ENV.EXCLUDE_LIVE === '1';

function activePages() {
  const out = [];
  for (const [page, def] of Object.entries(PAGES)) {
    const endpoints = def.endpoints.filter((e) => !(SKIP_AUTH && e.auth) && !(EXCLUDE_LIVE && e.live));
    if (endpoints.length > 0) out.push({ page, weight: def.weight, endpoints });
  }
  return out;
}
const ACTIVE_PAGES = activePages();
const TOTAL_WEIGHT = ACTIVE_PAGES.reduce((s, p) => s + p.weight, 0);

/** Endpoints the uncached stream may hit: everything except live feeds, each carrying its page's weight. */
const UNCACHED_POOL = ACTIVE_PAGES.flatMap((p) =>
  p.endpoints.filter((e) => !e.live).map((e) => ({ ...e, page: p.page, weight: p.weight / p.endpoints.length })),
);
const UNCACHED_WEIGHT = UNCACHED_POOL.reduce((s, e) => s + e.weight, 0);

export const NEEDS_TOKEN = ACTIVE_PAGES.some((p) => p.endpoints.some((e) => e.auth));

export function describeMix() {
  return {
    pages: ACTIVE_PAGES.map((p) => ({ page: p.page, weightPct: +((100 * p.weight) / TOTAL_WEIGHT).toFixed(1), endpoints: p.endpoints.map((e) => e.path) })),
    uncachedEndpoints: UNCACHED_POOL.map((e) => e.path),
    skippedAuthEndpoints: SKIP_AUTH,
    excludedLiveFeeds: EXCLUDE_LIVE,
  };
}

function pickPage() {
  let r = Math.random() * TOTAL_WEIGHT;
  for (const p of ACTIVE_PAGES) if ((r -= p.weight) <= 0) return p;
  return ACTIVE_PAGES[ACTIVE_PAGES.length - 1];
}

function pickUncached() {
  let r = Math.random() * UNCACHED_WEIGHT;
  for (const e of UNCACHED_POOL) if ((r -= e.weight) <= 0) return e;
  return UNCACHED_POOL[UNCACHED_POOL.length - 1];
}

// ---------------------------------------------------------------------------------------------------------------
// Load profiles
// ---------------------------------------------------------------------------------------------------------------

const dur = (v, fallback) => v || fallback;

/** Parse "90s", "5m", "1h", "1h30m" into ms. */
export function toMs(d) {
  let ms = 0;
  const re = /(\d+(?:\.\d+)?)(ms|s|m|h)/g;
  let m;
  while ((m = re.exec(d)) !== null) ms += parseFloat(m[1]) * { ms: 1, s: 1e3, m: 6e4, h: 3.6e6 }[m[2]];
  return ms;
}

/* Each profile is ramp-up -> hold -> ramp-down. `peak` is the total VUs on the request mix at the hold; `uncached`
   of them run the forced-uncached stream and the rest the normal (cache as it happens) mix. Every value can be
   overridden from the command line, e.g. -e PEAK_VUS=300 -e HOLD=5m. */
export function profile(name) {
  const defaults = {
    smoke: { peak: 5, uncached: 1, start: 1, rampUp: '30s', hold: '1m', rampDown: '10s' },
    load: { peak: 100, uncached: 5, start: 0, rampUp: '3m', hold: '10m', rampDown: '1m' },
    stress: { peak: 500, uncached: 10, start: 0, rampUp: '5m', hold: '10m', rampDown: '2m' },
    soak: { peak: 100, uncached: 5, start: 0, rampUp: '2m', hold: '45m', rampDown: '1m' },
  }[name];
  const p = {
    name,
    peak: parseInt(__ENV.PEAK_VUS || defaults.peak, 10),
    uncached: parseInt(__ENV.UNCACHED_VUS || defaults.uncached, 10),
    start: defaults.start,
    rampUp: dur(__ENV.RAMP_UP, defaults.rampUp),
    hold: dur(__ENV.HOLD, defaults.hold),
    rampDown: dur(__ENV.RAMP_DOWN, defaults.rampDown),
  };
  p.cached = Math.max(p.peak - p.uncached, 1);
  p.rampUpMs = toMs(p.rampUp);
  p.holdMs = toMs(p.hold);
  p.rampDownMs = toMs(p.rampDown);
  p.totalMs = p.rampUpMs + p.holdMs + p.rampDownMs;
  return p;
}

function stages(target, p) {
  return [
    { duration: p.rampUp, target },
    { duration: p.hold, target },
    { duration: p.rampDown, target: 0 },
  ];
}

/** The k6 options for a profile: the cached mix, the uncached stream, and a 1 req/s health monitor. */
export function optionsFor(p) {
  const scenarios = {
    cached: {
      executor: 'ramping-vus',
      exec: 'cachedVisit',
      startVUs: Math.min(p.start, p.cached),
      stages: stages(p.cached, p),
      gracefulRampDown: '30s',
      gracefulStop: '60s',
    },
    health: {
      executor: 'constant-arrival-rate',
      exec: 'healthProbe',
      rate: 1,
      timeUnit: '1s',
      duration: `${Math.round(p.totalMs / 1000)}s`,
      preAllocatedVUs: 2,
      maxVUs: 5,
    },
  };
  if (p.uncached > 0) {
    scenarios.uncached = {
      executor: 'ramping-vus',
      exec: 'uncachedRequest',
      startVUs: Math.min(p.start, p.uncached),
      stages: stages(p.uncached, p),
      gracefulRampDown: '30s',
      gracefulStop: '60s',
    };
  }
  return {
    scenarios,
    thresholds: thresholds(),
    discardResponseBodies: true,
    summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)', 'count'],
    // k6 itself must not be the bottleneck: these are a browser's limits, per VU.
    batch: 6,
    batchPerHost: 6,
    noConnectionReuse: false,
    userAgent: 'smartflow-k6-stress/1.0',
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Metrics and thresholds
// ---------------------------------------------------------------------------------------------------------------

export const serverErrors = new Rate('server_errors'); //   STC-02: share of requests answered 5xx
export const status429 = new Counter('status_429'); //       rate limiter refusals (should be 0 from loopback)
export const authRefused = new Counter('status_401_403'); // token problems
export const netErrors = new Counter('net_errors'); //       status 0: timeout, refused or reset connection
export const xCache = new Counter('x_cache'); //             tagged xcache=HIT|STALE|MISS|REFRESH|none
export const bypassHonoured = new Rate('uncached_bypass_honoured'); // uncached answer really was REFRESH
export const healthUp = new Rate('health_up'); //            STC-04: monitor got 200 + status ok
export const dbUp = new Rate('db_up'); //                    /api/health reported db "up"
export const dbCheckMs = new Trend('db_check_ms', true); //  SELECT 1 round trip the server reported

const CACHE_PATHS = ['cached', 'uncached'];
const XCACHE_VALUES = ['HIT', 'STALE', 'MISS', 'REFRESH', 'none'];

/* Every request on the mix is tagged kind=mix, cache=cached|uncached, phase=ramp-up|hold|ramp-down. A threshold is
   declared for each slice the report needs, because k6 only puts sub-metrics in the summary when a threshold names
   them. The count>=0 entries are bookkeeping, not criteria. */
export function thresholds() {
  const t = {};
  const add = (key, rule) => { (t[key] = t[key] || []).push(rule); };
  for (const scope of ['', ',phase:hold']) {
    add(`http_req_duration{kind:mix${scope}}`, `p(95)<${TARGETS.p95Ms}`);
    add(`server_errors{kind:mix${scope}}`, `rate<=${TARGETS.serverErrorRate}`);
    add(`http_req_failed{kind:mix${scope}}`, `rate<${TARGETS.httpErrorRate}`);
    for (const c of CACHE_PATHS) {
      add(`http_req_duration{kind:mix,cache:${c}${scope}}`, `p(95)<${TARGETS.p95Ms}`);
      add(`server_errors{kind:mix,cache:${c}${scope}}`, `rate<=${TARGETS.serverErrorRate}`);
      add(`http_req_failed{kind:mix,cache:${c}${scope}}`, `rate<${TARGETS.httpErrorRate}`);
    }
  }
  add('health_up', `rate>=${TARGETS.uptime}`);
  add('db_up', 'rate>=0');
  add('db_check_ms', 'max>=0');
  add('uncached_bypass_honoured', 'rate>=0');
  add('status_429', 'count>=0');
  add('status_401_403', 'count>=0');
  add('net_errors', 'count>=0');
  for (const c of CACHE_PATHS) {
    add(`status_429{cache:${c}}`, 'count>=0');
    add(`net_errors{cache:${c}}`, 'count>=0');
    for (const x of XCACHE_VALUES) add(`x_cache{cache:${c},xcache:${x}}`, 'count>=0');
  }
  return t;
}

// ---------------------------------------------------------------------------------------------------------------
// Request helpers
// ---------------------------------------------------------------------------------------------------------------

const BASE_HEADERS = { Accept: 'application/json', 'Accept-Encoding': 'gzip, deflate, br' };

/** Which part of the profile this moment falls in, from the scenario's own start. */
export function phaseNow(p) {
  const elapsed = Date.now() - exec.scenario.startTime;
  if (elapsed < p.rampUpMs) return 'ramp-up';
  if (elapsed < p.rampUpMs + p.holdMs) return 'hold';
  return 'ramp-down';
}

function paramsFor(ep, page, cache, phase, token) {
  const headers = { ...BASE_HEADERS };
  if (ep.auth) headers.Authorization = `Bearer ${token}`;
  // Honoured by the server only from this machine (middleware/route-cache.ts): skips the route cache AND the
  // controllers' own TTL caches, with no request coalescing -- the worst case of a cache miss.
  if (cache === 'uncached') headers['x-cache-bypass'] = '1';
  return {
    headers,
    timeout: '60s',
    tags: { kind: 'mix', cache, phase, page, endpoint: ep.name, name: ep.name, auth: ep.auth ? 'yes' : 'no' },
  };
}

function record(res, params) {
  const tags = params.tags;
  serverErrors.add(res.status >= 500, tags);
  if (res.status === 429) status429.add(1, tags);
  if (res.status === 401 || res.status === 403) authRefused.add(1, tags);
  if (res.status === 0) netErrors.add(1, tags);
  const xc = res.headers['X-Cache'] || 'none';
  xCache.add(1, { ...tags, xcache: xc });
  if (tags.cache === 'uncached' && res.status === 200) bypassHonoured.add(xc === 'REFRESH', tags);
  check(res, { 'status is 200': (r) => r.status === 200 }, tags);
}

const thinkTime = () => sleep(1 + Math.random() * 2); // 1-3 s between page visits

/** One operator opening one dashboard page: its data requests go out in parallel, as the browser sends them. */
export function visitPage(p, token) {
  const page = pickPage();
  const phase = phaseNow(p);
  const reqs = page.endpoints.map((ep) => {
    const params = paramsFor(ep, page.page, 'cached', phase, token);
    return { method: 'GET', url: BASE_URL + ep.path, params };
  });
  const responses = http.batch(reqs);
  responses.forEach((res, i) => record(res, reqs[i].params));
  thinkTime();
}

/** One request that must be built from the database: both cache layers skipped. */
export function requestUncached(p, token) {
  const ep = pickUncached();
  const params = paramsFor(ep, ep.page, 'uncached', phaseNow(p), token);
  const res = http.get(BASE_URL + ep.path, params);
  record(res, params);
  thinkTime();
}

/** The uptime monitor (STC-04) and the database watch: /api/health runs SELECT 1 and reports its round trip. */
export function probeHealth() {
  const res = http.get(`${BASE_URL}/api/health`, {
    timeout: '10s',
    responseType: 'text',
    tags: { kind: 'probe', name: 'health' },
  });
  let body = null;
  try { body = res.json(); } catch (_) { body = null; }
  const data = body && body.data;
  const up = res.status === 200 && !!data && data.status === 'ok';
  healthUp.add(up);
  if (up) {
    dbUp.add(data.db === 'up', { dbError: data.dbError || 'none' });
    if (typeof data.dbMs === 'number') dbCheckMs.add(data.dbMs);
  }
}
