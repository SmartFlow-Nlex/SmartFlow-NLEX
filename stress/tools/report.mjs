#!/usr/bin/env node
// SmartFlow NLEX stress report: one run's k6 summary + resource samples + server log -> STC-01..05 values and verdicts.
//
// A verdict is "Passed", "Fail" or "Not measured". Nothing passes without a measurement behind it: an empty k6
// sub-metric, a missing resource file or a missing hold window gives "Not measured", not a pass.
//
// Usage (tools/run.ps1 calls it): node tools/report.mjs --summary <json> [--resources <csv>] [--raw <csv.gz>]
//   [--out-log <file> --out-start <bytes>] [--err-log <file> --err-start <bytes>] [--server-pid <pid>] [--machine <text>] --prefix <path>

import fs from 'node:fs';
import zlib from 'node:zlib';
import readline from 'node:readline';

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
if (!args.summary || !args.prefix) {
  console.error('usage: report.mjs --summary <json> --prefix <path> [--resources <csv>] [--raw <csv.gz>] ...');
  process.exit(2);
}

const summary = JSON.parse(fs.readFileSync(args.summary, 'utf8'));
const sd = summary.setup_data || {};
const P = sd.profile || {};
const T = sd.targets || { p95Ms: 3000, serverErrorRate: 0.005, httpErrorRate: 0.01, uptime: 0.995, resourcePct: 80 };
const M = summary.metrics || {};

// ---------------------------------------------------------------------------------------------------------------
// k6 summary readers
// ---------------------------------------------------------------------------------------------------------------

const trend = (k) => (M[k] && M[k].values && M[k].values.count > 0 ? M[k].values : null);
function rate(k) {
  const v = M[k] && M[k].values;
  if (!v) return null;
  const n = (v.passes || 0) + (v.fails || 0);
  return n > 0 ? { rate: v.rate, hits: v.passes, n } : null;
}
const count = (k) => (M[k] && M[k].values ? M[k].values.count || 0 : 0);

const sec = (ms) => (ms == null ? '-' : `${(ms / 1000).toFixed(2)} s`);
const msx = (ms) => (ms == null ? '-' : ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`);
const span = (ms) => (ms == null ? '?' : ms < 60000 ? `${Math.round(ms / 1000)} s` : `${(ms / 60000).toFixed(ms % 60000 ? 1 : 0)} min`);
const pct = (r, d = 2) => (r == null ? '-' : `${(r * 100).toFixed(d)}%`);
const int = (n) => (n == null ? '-' : Number(n).toLocaleString('en-US'));
const verdict = (measured, ok) => (!measured ? 'Not measured' : ok ? 'Passed' : 'Fail');

const holdStart = sd.scenariosStartAt && P.rampUpMs != null ? sd.scenariosStartAt + P.rampUpMs : null;
const holdEnd = holdStart != null ? holdStart + P.holdMs : null;
const fmtTime = (ms) => new Date(ms).toLocaleString('en-PH', { hour12: false });

// ---------------------------------------------------------------------------------------------------------------
// Resource samples (STC-05) and server pid (STC-04)
// ---------------------------------------------------------------------------------------------------------------

function readCsv(file) {
  if (!file || !fs.existsSync(file)) return null;
  const lines = fs.readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];
  const head = lines[0].split(',');
  return lines.slice(1).map((l) => {
    const cells = splitCsv(l);
    const o = {};
    head.forEach((h, i) => { o[h] = cells[i]; });
    return o;
  });
}

function splitCsv(line) {
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out;
}

const num = (v) => (v === undefined || v === null || v === '' ? null : Number(v));
function peak(rows, col) {
  let best = null;
  let at = null;
  for (const r of rows) {
    const v = num(r[col]);
    if (v != null && !Number.isNaN(v) && (best == null || v > best)) { best = v; at = Number(r.epoch_ms); }
  }
  return best == null ? null : { value: best, at };
}

const resources = readCsv(args.resources);
const holdRows = resources && holdStart != null ? resources.filter((r) => Number(r.epoch_ms) >= holdStart && Number(r.epoch_ms) <= holdEnd) : [];
/** Median gap between resource samples, in seconds (docker stats takes a few seconds itself, so it is not exactly 2). */
const sampleEvery = (() => {
  const src = holdRows.length > 2 ? holdRows : resources || [];
  const gaps = [];
  for (let i = 1; i < src.length; i++) gaps.push((Number(src[i].epoch_ms) - Number(src[i - 1].epoch_ms)) / 1000);
  gaps.sort((a, b) => a - b);
  return gaps.length ? gaps[Math.floor(gaps.length / 2)] : null;
})();
const everyText = sampleEvery == null ? 'periodically' : `about every ${sampleEvery.toFixed(1)} s`;

// ---------------------------------------------------------------------------------------------------------------
// Server log: database connection trouble and 5xx during this run only (from the byte offsets run.ps1 recorded)
// ---------------------------------------------------------------------------------------------------------------

const DB_KEYS = new Set(['db_never_opened', 'db_connect_timeout', 'db_pool_replaced', 'db_terminated', 'db_idle_error', 'db_query_timeout', 'db_boot_failed']);
const PATTERNS = [
  ['db_never_opened', /connection never opened/i, 'DB connection never opened (server retried once)'],
  ['db_connect_timeout', /timeout exceeded when trying to connect/i, 'DB pool connect timeout (waited 45 s for a connection)'],
  ['db_pool_replaced', /replacing the connection pool/i, 'DB pool replaced after repeated connect timeouts'],
  ['db_terminated', /Connection terminated/i, 'DB connection terminated'],
  ['db_idle_error', /idle client error/i, 'DB idle client error (connection dropped)'],
  ['db_query_timeout', /statement timeout|canceling statement|Query read timeout/i, 'DB query or statement timeout'],
  ['db_boot_failed', /CONNECTION FAILED/, 'DB connection failed'],
  ['net_errors', /ECONNRESET|ETIMEDOUT|ECONNREFUSED|EPIPE/, 'Socket reset/timeout lines (any upstream)'],
  ['error_500', /^\[error [a-z0-9]+\]/, 'Unhandled error answered 500'],
  ['unhandled_rejection', /Unhandled promise rejection/i, 'Unhandled promise rejection (server kept running)'],
  ['auth_refused', /\[auth\] Supabase refused/i, 'Supabase refused a token'],
];
const ANSI = /\x1b\[[0-9;]*m/g;
const MORGAN = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) (\S+) (\d{3}) ([\d.]+) ms/;

async function scanLog(file, start) {
  const counts = Object.fromEntries(PATTERNS.map(([k]) => [k, 0]));
  let dbLines = 0; // lines with any DB connection message, each counted once
  const lines = [];
  const morgan = { total: 0, s5xx: 0, by5xxPath: {} };
  if (!file || !fs.existsSync(file)) return { counts, lines, morgan, dbLines, scanned: false };
  const stream = fs.createReadStream(file, { start: Number(start) || 0, encoding: 'utf8' });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  for await (const raw of rl) {
    const line = raw.replace(ANSI, '');
    const m = MORGAN.exec(line);
    if (m) {
      morgan.total++;
      if (m[3].startsWith('5')) {
        morgan.s5xx++;
        const path = m[2].split('?')[0];
        morgan.by5xxPath[path] = (morgan.by5xxPath[path] || 0) + 1;
      }
      continue;
    }
    let hit = false;
    let db = false;
    for (const [k, re] of PATTERNS) if (re.test(line)) { counts[k]++; hit = true; if (DB_KEYS.has(k)) db = true; }
    if (db) dbLines++;
    if (hit && lines.length < 2000) lines.push(line);
  }
  return { counts, lines, morgan, dbLines, scanned: true };
}

// ---------------------------------------------------------------------------------------------------------------
// Raw k6 samples (optional): per-endpoint latency, error timeline, database round trips over 1 s
// ---------------------------------------------------------------------------------------------------------------

function percentile(sorted, q) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

async function scanRaw(file) {
  if (!file || !fs.existsSync(file)) return null;
  const input = fs.createReadStream(file).pipe(zlib.createGunzip());
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  let head = null;
  const groups = new Map();
  const errorsByMinute = new Map();
  const db = { slow: 0, n: 0, max: 0, down: 0, downReasons: {} };
  for await (const line of rl) {
    if (!head) { head = Object.fromEntries(splitCsv(line).map((h, i) => [h, i])); continue; }
    const c = splitCsv(line);
    const metric = c[head.metric_name];
    if (metric !== 'http_req_duration' && metric !== 'db_check_ms' && metric !== 'db_up') continue;
    const tags = Object.fromEntries((c[head.extra_tags] || '').split('&').filter(Boolean).map((kv) => kv.split('=')));
    const value = Number(c[head.metric_value]);
    if (metric === 'db_check_ms') { db.n++; if (value > 1000) db.slow++; if (value > db.max) db.max = value; continue; }
    if (metric === 'db_up') { if (value === 0) { db.down++; const r = tags.dbError || 'unknown'; db.downReasons[r] = (db.downReasons[r] || 0) + 1; } continue; }
    if (tags.kind !== 'mix') continue;
    const status = Number(c[head.status]);
    const ts = Number(c[head.timestamp]) * 1000;
    const key = `${tags.cache}|${tags.endpoint}`;
    let g = groups.get(key);
    if (!g) { g = { cache: tags.cache, endpoint: tags.endpoint, all: [], hold: [], s5xx: 0, s4xx: 0, s0: 0 }; groups.set(key, g); }
    g.all.push(value);
    if (tags.phase === 'hold') g.hold.push(value);
    if (status >= 500) g.s5xx++;
    else if (status >= 400) g.s4xx++;
    else if (status === 0) g.s0++;
    if (status >= 500 || status === 0) {
      const minute = sd.scenariosStartAt ? Math.max(0, Math.floor((ts - sd.scenariosStartAt) / 60000)) : 0;
      errorsByMinute.set(minute, (errorsByMinute.get(minute) || 0) + 1);
    }
  }
  const rows = [...groups.values()].map((g) => {
    g.all.sort((a, b) => a - b);
    g.hold.sort((a, b) => a - b);
    return {
      cache: g.cache, endpoint: g.endpoint, n: g.all.length,
      p50: percentile(g.all, 0.5), p95: percentile(g.all, 0.95), max: g.all[g.all.length - 1],
      holdN: g.hold.length, holdP95: percentile(g.hold, 0.95),
      s5xx: g.s5xx, s4xx: g.s4xx, s0: g.s0,
    };
  }).sort((a, b) => (a.cache === b.cache ? (b.p95 || 0) - (a.p95 || 0) : a.cache < b.cache ? -1 : 1));
  return { rows, errorsByMinute: [...errorsByMinute.entries()].sort((a, b) => a[0] - b[0]), db };
}

// ---------------------------------------------------------------------------------------------------------------
// Build the report
// ---------------------------------------------------------------------------------------------------------------

const out = await scanLog(args['out-log'], args['out-start']);
const err = await scanLog(args['err-log'], args['err-start']);
const logCounts = Object.fromEntries(PATTERNS.map(([k]) => [k, (out.counts[k] || 0) + (err.counts[k] || 0)]));
const morgan = out.morgan;
const raw = await scanRaw(args.raw);

const endpointsTotal = sd.mix ? sd.mix.pages.reduce((s, p) => s + p.endpoints.length, 0) : null;
const runLine =
  `${sd.test || '?'} test against ${sd.baseUrl || '?'}: ${P.peak} VUs at peak (${P.cached} on the normal dashboard mix + ` +
  `${P.uncached} forced-uncached) plus a 1 req/s /api/health monitor; ramp-up ${P.rampUp}, hold ${P.hold}, ` +
  `ramp-down ${P.rampDown}; ${endpointsTotal ?? '?'} read endpoints across ${sd.mix ? sd.mix.pages.length : '?'} dashboard pages` +
  `${[sd.mix && sd.mix.skippedAuthEndpoints ? 'token-only Emissions endpoints left out' : '', sd.mix && sd.mix.excludedLiveFeeds ? 'live feeds left out' : ''].filter(Boolean).map((x, i, a) => (i === 0 ? ' (' : '') + x + (i === a.length - 1 ? ')' : '')).join('; ')}` +
  `; think time 1-3 s.`;
const holdLine = holdStart != null ? `Hold window: ${fmtTime(holdStart)} to ${fmtTime(holdEnd)}.` : 'Hold window: unknown.';
const at500 = P.peak === 500;

const rows = []; // CSV rows
const text = [];
const push = (tc, scope, metric, measured, target, result, samples) => rows.push({ tc, scope, metric, measured, target, result, samples });

// Anomalies common to several test cases
const c429 = count('status_429');
const cAuth = count('status_401_403');
const cNet = count('net_errors');
const xc = (cache) => ['HIT', 'STALE', 'MISS', 'REFRESH', 'none'].map((x) => [x, count(`x_cache{cache:${cache},xcache:${x}}`)]).filter(([, n]) => n > 0);
const xcText = (cache) => xc(cache).map(([x, n]) => `${x} ${int(n)}`).join(', ') || 'no requests';
const bypass = rate('uncached_bypass_honoured');
const dbUp = rate('db_up');
const dbMs = trend('db_check_ms');
const dbLogTotal = out.dbLines + err.dbLines;
function anomalyText() {
  const parts = [];
  parts.push(`429 responses: ${int(c429)}`);
  parts.push(`401/403: ${int(cAuth)}`);
  parts.push(`timeouts/refused connections: ${int(cNet)}`);
  if (dbUp) parts.push(`DB health check up ${pct(dbUp.rate)} of ${int(dbUp.n)} probes`);
  if (dbMs) parts.push(`DB round trip p95 ${msx(dbMs['p(95)'])}, max ${msx(dbMs.max)}`);
  if (raw && raw.db.n) parts.push(`DB round trips over 1 s: ${int(raw.db.slow)}`);
  parts.push(out.scanned || err.scanned ? `server log lines with DB connection errors: ${int(dbLogTotal)}` : 'server log not scanned');
  return parts.join('; ');
}

// ---- STC-01 -------------------------------------------------------------------------------------------------
// Headline = all requests; the cached-only and uncached-only figures go in the remarks (user's sheet layout).
const machine = args.machine || 'one laptop';
const outsideNote = 'Outside services were not load-tested: ' + [
  sd.mix && sd.mix.excludedLiveFeeds
    ? 'the live-feed endpoints (Upstash, Open-Meteo) were left out of the mix'
    : "the live-feed endpoints (Upstash, Open-Meteo) were served from the API's own cache and never sent the bypass header",
  sd.tokenSource && /SF_TOKEN|supabase/.test(sd.tokenSource) ? 'all VUs shared one Supabase token' : 'no Supabase token was used',
].join(', and ') + '.';
const scopeText = (label, value, v, n) => `${label}: ${value} (${v}, n=${int(n)})`;
{
  const scopes = [
    ['all requests, hold', 'http_req_duration{kind:mix,phase:hold}'],
    ['cached path, hold', 'http_req_duration{kind:mix,cache:cached,phase:hold}'],
    ['uncached path, hold', 'http_req_duration{kind:mix,cache:uncached,phase:hold}'],
    ['all requests, whole run', 'http_req_duration{kind:mix}'],
  ];
  text.push(`STC-01 Latency: 95% of requests under ${T.p95Ms / 1000} s at 500 VUs`);
  if (!at500) text.push(`  NOTE: this run peaked at ${P.peak} VUs; the sheet's STC-01 is judged on the 500-VU stress run.`);
  const res = {};
  for (const [scope, key] of scopes) {
    const t = trend(key);
    const v = verdict(!!t, t && t['p(95)'] < T.p95Ms);
    res[scope] = { t, v };
    push('STC-01', scope, 'p95 latency', t ? sec(t['p(95)']) : '-', `< ${T.p95Ms / 1000} s`, v, t ? t.count : 0);
    text.push(`  ${scope.padEnd(26)} p95 ${sec(t && t['p(95)']).padStart(8)}  median ${sec(t && t.med).padStart(8)}  max ${sec(t && t.max).padStart(8)}  n=${int(t && t.count).padStart(9)}  ${v}`);
  }
  const h = res['all requests, hold'];
  const c = res['cached path, hold'];
  const u = res['uncached path, hold'];
  text.push(`  Actual Result: p95 = ${sec(h.t && h.t['p(95)'])} across all ${int(h.t && h.t.count)} requests during the ${P.hold} hold at ${P.peak} VUs ` +
    `(median ${sec(h.t && h.t.med)}, max ${sec(h.t && h.t.max)}).`);
  text.push(`  Remarks: ${h.v}${at500 ? '' : ` (at ${P.peak} VUs, not 500)`}. ${runLine} ` +
    `${scopeText('Cached path only', `p95 ${sec(c.t && c.t['p(95)'])}`, c.v, c.t && c.t.count)}; ` +
    `${scopeText('uncached path only (both cache layers bypassed, no request coalescing: the worst case)', `p95 ${sec(u.t && u.t['p(95)'])}`, u.v, u.t && u.t.count)}. ` +
    `Cached path answers: ${xcText('cached')}. ${outsideNote} ${anomalyText()}.`);
  text.push('');
}

// ---- STC-02 / STC-03 ------------------------------------------------------------------------------------------
function errorCase(tc, title, metric, target, cmp, targetText) {
  const scopes = [
    ['all requests, whole run', `${metric}{kind:mix}`],
    ['all requests, hold', `${metric}{kind:mix,phase:hold}`],
    ['cached path, whole run', `${metric}{kind:mix,cache:cached}`],
    ['uncached path, whole run', `${metric}{kind:mix,cache:uncached}`],
  ];
  text.push(`${tc} ${title}`);
  const res = {};
  for (const [scope, key] of scopes) {
    const r = rate(key);
    const v = verdict(!!r, r && cmp(r.rate, target));
    res[scope] = { r, v };
    push(tc, scope, metric === 'server_errors' ? '5xx rate' : 'HTTP error rate', r ? pct(r.rate, 3) : '-', targetText, v, r ? r.n : 0);
    text.push(`  ${scope.padEnd(26)} ${pct(r && r.rate, 3).padStart(9)}  (${int(r && r.hits)} of ${int(r && r.n)})  ${v}`);
  }
  const split = (s) => scopeText(s === 'cached' ? 'Cached path only' : 'uncached path only (cache bypassed)',
    pct(res[`${s} path, whole run`].r && res[`${s} path, whole run`].r.rate, 3), res[`${s} path, whole run`].v, res[`${s} path, whole run`].r && res[`${s} path, whole run`].r.n);
  const hold = res['all requests, hold'];
  res.splitText = `${split('cached')}; ${split('uncached')}. During the ${P.peak}-VU hold alone: ${pct(hold.r && hold.r.rate, 3)} (${hold.v}).`;
  return res;
}
{
  const res = errorCase('STC-02', `Transactions: at most ${T.serverErrorRate * 100}% of requests end in a 5xx`, 'server_errors', T.serverErrorRate, (a, b) => a <= b, `<= ${T.serverErrorRate * 100}%`);
  const w = res['all requests, whole run'];
  const top = Object.entries(morgan.by5xxPath).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([p, n]) => `${p} ${n}`).join(', ');
  text.push(`  Actual Result: ${int(w.r && w.r.hits)} of ${int(w.r && w.r.n)} requests (${pct(w.r && w.r.rate, 3)}) ended in a 5xx over the whole run.`);
  text.push(`  Remarks: ${w.v}. ${runLine} ${res.splitText} Server log during the run: ${int(morgan.s5xx)} 5xx responses${top ? ` (${top})` : ''}, ` +
    `${int(logCounts.error_500)} unhandled errors, ${int(dbLogTotal)} log lines with DB connection errors. ${anomalyText()}.`);
  text.push('');
}
{
  const res = errorCase('STC-03', `Success rate: HTTP errors under ${T.httpErrorRate * 100}%`, 'http_req_failed', T.httpErrorRate, (a, b) => a < b, `< ${T.httpErrorRate * 100}%`);
  const w = res['all requests, whole run'];
  text.push(`  Actual Result: ${int(w.r && w.r.hits)} of ${int(w.r && w.r.n)} requests failed (${pct(w.r && w.r.rate, 3)}; success rate ${w.r ? pct(1 - w.r.rate, 3) : '-'}) over the whole run.`);
  text.push(`  Remarks: ${w.v}. ${runLine} Failures counted: any 4xx or 5xx, timeouts and refused connections. ${res.splitText} ${anomalyText()}.`);
  text.push('');
}

// ---- STC-04 -------------------------------------------------------------------------------------------------
{
  const h = rate('health_up');
  const pids = resources ? [...new Set(resources.map((r) => Number(r.server_pid)).filter((p) => p > 0))] : [];
  const gaps = resources ? resources.filter((r) => Number(r.server_pid) === 0).length : null;
  const expectedPid = args['server-pid'] ? Number(args['server-pid']) : null;
  const pidMeasured = !!resources && resources.length > 0;
  const noRestart = pidMeasured && pids.length === 1 && gaps === 0 && (expectedPid == null || pids[0] === expectedPid);
  const measured = !!h && pidMeasured;
  const v = verdict(measured, h && h.rate >= T.uptime && noRestart);
  const downs = h ? h.n - h.hits : null;
  text.push(`STC-04 Stability: at least ${T.uptime * 100}% uptime, no manual restart`);
  text.push(`  uptime (health monitor)    ${pct(h && h.rate, 3).padStart(9)}  (${int(h && h.hits)} of ${int(h && h.n)} probes answered 200, ${int(downs)} failed)`);
  text.push(`  server process             ${pidMeasured ? `pid ${pids.join(', ') || 'none'}; ${gaps} samples with no listener; ${noRestart ? 'same process throughout' : 'CHANGED or missing'}` : 'not sampled'}`);
  text.push(`  verdict                    ${v}`);
  push('STC-04', 'health monitor, whole run', 'uptime', h ? pct(h.rate, 3) : '-', `>= ${T.uptime * 100}%`, verdict(!!h, h && h.rate >= T.uptime), h ? h.n : 0);
  push('STC-04', 'server process', 'restarts', pidMeasured ? (noRestart ? '0' : 'restart or exit seen') : '-', '0', verdict(pidMeasured, noRestart), resources ? resources.length : 0);
  text.push(`  Actual Result: ${pct(h && h.rate, 3)} uptime over ${span(P.totalMs)} (${int(h && h.hits)} of ${int(h && h.n)} health probes OK, ${int(downs)} failed); ` +
    `${pidMeasured ? (noRestart ? `the server (pid ${pids[0]}) ran the whole test with no restart` : 'the server process changed or stopped during the test') : 'restart check not taken'}.`);
  const soakNote = sd.test === 'soak'
    ? `Limitation: the soak held ${P.hold} (${span(P.totalMs)} with ramps) because one Supabase access token lasts about an hour; problems that build up over several hours, such as slow memory growth, are not covered.`
    : `From the ${sd.test} run; the sheet's STC-04 is judged on the soak run.`;
  text.push(`  Remarks: ${v}. ${runLine} Uptime is the share of 1-per-second /api/health probes answered 200 within 10 s; restarts are read from the ` +
    `server's process id, sampled ${everyText} (the server ran without a file watcher). ${soakNote} ${anomalyText()}.`);
  text.push('');
}

// ---- STC-05 -------------------------------------------------------------------------------------------------
{
  const L = T.resourcePct;
  text.push(`STC-05 Resources: CPU and memory at most ${L}% at peak (sampled ${everyText} during the hold)`);
  const measured = holdRows.length > 0;
  const cpu = peak(holdRows, 'server_cpu_pct_machine');
  const core = peak(holdRows, 'server_cpu_pct_one_core');
  const ws = peak(holdRows, 'server_ws_pct_ram');
  const wsMb = peak(holdRows, 'server_ws_mb');
  const sysCpu = peak(holdRows, 'system_cpu_pct');
  const sysMem = peak(holdRows, 'system_mem_pct');
  const k6cpu = peak(holdRows, 'k6_cpu_pct_machine');
  const dbCpu = peak(holdRows, 'db_cpu_pct_of_limit');
  const dbMem = peak(holdRows, 'db_mem_pct');
  const dbMeasured = !!(dbCpu || dbMem);
  // Verdict basis (user's choice): the API process's share of the whole machine, and its memory share of RAM.
  const ok = measured && cpu && ws && cpu.value <= L && ws.value <= L;
  const v = verdict(measured && !!cpu && !!ws, ok);
  const f = (p, unit = '%') => (p ? `${p.value.toFixed(1)}${unit}` : '-');
  text.push(`  samples in hold window      ${holdRows.length}`);
  text.push(`  API process CPU             peak ${f(cpu)} of the whole machine (${f(core)} of one core)`);
  text.push(`  API process memory          peak ${f(ws)} of RAM (${f(wsMb, ' MB')} working set)`);
  text.push(`  whole machine (incl. k6)    CPU peak ${f(sysCpu)}, memory peak ${f(sysMem)}; k6 itself peak ${f(k6cpu)} CPU`);
  text.push(`  test database container     ${dbMeasured ? `CPU peak ${f(dbCpu)} of its CPU cap, memory peak ${f(dbMem)} of its memory cap` : 'not measured'}`);
  text.push(`  verdict (basis: API process CPU as a share of the whole machine; memory as a share of RAM)   ${v}`);
  const notes = [];
  if (core && core.value > L) notes.push(`the API process used ${core.value.toFixed(0)}% of one core: Node runs its JavaScript on one thread, so it was close to its limit even though its share of the whole machine was ${f(cpu)}`);
  if (sysCpu && sysCpu.value > L) notes.push(`the whole laptop reached ${f(sysCpu)} CPU, k6 included (k6 alone peaked at ${f(k6cpu)})`);
  if (sysMem && sysMem.value > L) notes.push(`the whole laptop reached ${f(sysMem)} memory, other programs included`);
  if (dbMeasured && ((dbCpu && dbCpu.value > L) || (dbMem && dbMem.value > L))) notes.push(`the test database exceeded ${L}% of its cap (CPU ${f(dbCpu)}, memory ${f(dbMem)})`);
  if (!dbMeasured) notes.push('the database was not measured');
  push('STC-05', 'API process, hold', 'peak CPU % of whole machine', f(cpu), `<= ${L}%`, verdict(!!cpu, cpu && cpu.value <= L), holdRows.length);
  push('STC-05', 'API process, hold', 'peak CPU % of one core', f(core), 'reported, not judged', '', holdRows.length);
  push('STC-05', 'API process, hold', 'peak memory % of RAM', f(ws), `<= ${L}%`, verdict(!!ws, ws && ws.value <= L), holdRows.length);
  push('STC-05', 'whole laptop, hold', 'peak CPU %', f(sysCpu), 'reported, not judged (includes k6)', '', holdRows.length);
  push('STC-05', 'whole laptop, hold', 'peak memory %', f(sysMem), 'reported, not judged', '', holdRows.length);
  push('STC-05', 'test DB container, hold', 'peak CPU % of its cap', f(dbCpu), 'reported, not judged', '', holdRows.length);
  push('STC-05', 'test DB container, hold', 'peak memory % of its cap', f(dbMem), 'reported, not judged', '', holdRows.length);
  text.push(`  Actual Result: during the ${P.hold} hold at ${P.peak} VUs the API process peaked at ${f(cpu)} CPU as a share of the whole machine ` +
    `(${f(core)} of one core) and ${f(ws)} of RAM (${f(wsMb, ' MB')}).`);
  text.push(`  Remarks: ${v}. Pass/fail uses the API process's share of the whole machine; its single-core share is reported alongside because Node runs ` +
    `its JavaScript on one thread. k6, the API and the Docker test database shared one laptop (${machine}), so they competed for CPU and memory. ` +
    `${dbMeasured ? `Test database (capped at the size of an RDS micro instance): CPU peak ${f(dbCpu)} of its cap, memory peak ${f(dbMem)}. ` : ''}` +
    `Whole laptop: CPU peak ${f(sysCpu)}, memory peak ${f(sysMem)}. Sampled ${everyText} (${holdRows.length} samples in the hold) with Windows ` +
    `process counters and docker stats (tools/sample-resources.ps1); process CPU is averaged over each interval.${notes.length ? ' Note: ' + notes.join('; ') + '.' : ''}`);
  text.push('');
}

// ---- Anomalies ----------------------------------------------------------------------------------------------
text.push('Anomalies');
text.push(`  429 (rate limiter):            ${int(c429)}  (cached ${int(count('status_429{cache:cached}'))}, uncached ${int(count('status_429{cache:uncached}'))})`);
text.push(`  401/403 (token):               ${int(cAuth)}`);
text.push(`  timeouts / refused (status 0): ${int(cNet)}  (cached ${int(count('net_errors{cache:cached}'))}, uncached ${int(count('net_errors{cache:uncached}'))})`);
text.push(`  X-Cache, cached path:          ${xcText('cached')}`);
text.push(`  X-Cache, uncached path:        ${xcText('uncached')}${bypass ? `  (bypass honoured on ${pct(bypass.rate)} of 200s)` : ''}`);
text.push(`  DB health probe:               ${dbUp ? `up ${pct(dbUp.rate)} of ${int(dbUp.n)}` : 'no data'}${dbMs ? `; round trip p95 ${msx(dbMs['p(95)'])}, max ${msx(dbMs.max)}` : ''}`);
if (raw && raw.db.n) {
  text.push(`  DB round trips over 1 s:       ${int(raw.db.slow)} of ${int(raw.db.n)}${raw.db.down ? `; reported down ${raw.db.down} times (${Object.entries(raw.db.downReasons).map(([r, n]) => `${r}: ${n}`).join(', ')})` : ''}`);
}
for (const [k, , label] of PATTERNS) text.push(`  log: ${label.padEnd(56)} ${int(logCounts[k])}`);
text.push(`  log: lines with any DB connection error (each once)       ${int(dbLogTotal)}`);
text.push(`  log: requests seen by the server: ${int(morgan.total)}, of which 5xx: ${int(morgan.s5xx)}`);
if (raw && raw.errorsByMinute.length) {
  text.push(`  5xx/timeouts by minute since start: ${raw.errorsByMinute.map(([m, n]) => `m${m}: ${n}`).join(', ')}`);
}
text.push('');
text.push(holdLine);
text.push(`Token: ${sd.tokenSource || '?'}${sd.tokenExpiresAt ? ` (expires ${sd.tokenExpiresAt})` : ''}.`);

// ---- Files --------------------------------------------------------------------------------------------------
const csvCell = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
fs.writeFileSync(`${args.prefix}_stc.csv`,
  ['test_case,scope,metric,measured,target,result,samples', ...rows.map((r) => [r.tc, r.scope, r.metric, r.measured, r.target, r.result, r.samples].map(csvCell).join(','))].join('\n') + '\n');
fs.writeFileSync(`${args.prefix}_stc.txt`, text.join('\n') + '\n');
if (raw) {
  fs.writeFileSync(`${args.prefix}_endpoints.csv`,
    ['cache,endpoint,requests,p50_ms,p95_ms,max_ms,hold_requests,hold_p95_ms,status_5xx,status_4xx,status_0',
      ...raw.rows.map((r) => [r.cache, r.endpoint, r.n, r.p50?.toFixed(1), r.p95?.toFixed(1), r.max?.toFixed(1), r.holdN, r.holdP95?.toFixed(1), r.s5xx, r.s4xx, r.s0].map(csvCell).join(','))].join('\n') + '\n');
}
const anomalyLines = [...out.lines, ...err.lines];
if (anomalyLines.length) fs.writeFileSync(`${args.prefix}_server_anomalies.log`, anomalyLines.join('\n') + '\n');

console.log('\n' + text.join('\n'));
console.log(`\nWritten: ${args.prefix}_stc.csv, ${args.prefix}_stc.txt${raw ? `, ${args.prefix}_endpoints.csv` : ''}${anomalyLines.length ? `, ${args.prefix}_server_anomalies.log` : ''}`);
