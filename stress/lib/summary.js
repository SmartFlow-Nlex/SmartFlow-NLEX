// End-of-test output shared by every scenario: the full k6 summary as JSON in results/, and a short table on the
// console. tools/report.mjs turns the JSON (plus the resource samples and the server log) into the STC report.

function pad(n) { return String(n).padStart(2, '0'); }

export function runStamp() {
  if (__ENV.RUN_STAMP) return __ENV.RUN_STAMP;
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
}

function fmt(v, unit) {
  if (v == null || Number.isNaN(v)) return '-';
  if (unit === 'ms') return v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${v.toFixed(0)} ms`;
  if (unit === '%') return `${(v * 100).toFixed(3)}%`;
  return String(v);
}

function line(data, key, stat, unit) {
  const m = data.metrics[key];
  if (!m) return `  ${key.padEnd(62)} not recorded`;
  const v = m.values[stat];
  const count = m.values.count != null ? m.values.count : (m.values.passes != null ? m.values.passes + m.values.fails : null);
  const th = m.thresholds ? Object.entries(m.thresholds).filter(([r]) => !/>=0$/.test(r)) : [];
  const verdict = th.length ? (th.every(([, o]) => o.ok) ? 'ok  ' : 'FAIL') : '    ';
  return `  ${verdict} ${key.padEnd(58)} ${stat.padEnd(6)} ${fmt(v, unit).padStart(10)}   n=${count == null ? '-' : count}`;
}

export function makeSummary(testName) {
  return function handleSummary(data) {
    // Never write the access token to disk.
    if (data.setup_data && data.setup_data.token) data.setup_data = { ...data.setup_data, token: '[redacted]' };
    const stamp = runStamp();
    const file = `results/${stamp}_${testName}_summary.json`;
    const rows = [
      `SmartFlow NLEX k6 ${testName} -- ${stamp}  (target ${data.setup_data ? data.setup_data.baseUrl : '?'})`,
      'k6 thresholds (the STC verdicts come from tools/report.mjs):',
      line(data, 'http_req_duration{kind:mix,phase:hold}', 'p(95)', 'ms'),
      line(data, 'http_req_duration{kind:mix,cache:cached,phase:hold}', 'p(95)', 'ms'),
      line(data, 'http_req_duration{kind:mix,cache:uncached,phase:hold}', 'p(95)', 'ms'),
      line(data, 'http_req_duration{kind:mix}', 'p(95)', 'ms'),
      line(data, 'server_errors{kind:mix}', 'rate', '%'),
      line(data, 'http_req_failed{kind:mix}', 'rate', '%'),
      line(data, 'health_up', 'rate', '%'),
      line(data, 'db_up', 'rate', '%'),
      line(data, 'db_check_ms', 'max', 'ms'),
      line(data, 'status_429', 'count'),
      line(data, 'status_401_403', 'count'),
      line(data, 'net_errors', 'count'),
      line(data, 'uncached_bypass_honoured', 'rate', '%'),
      `Full summary: stress/${file}`,
      '',
    ];
    return {
      [file]: JSON.stringify(data, null, 2),
      stdout: rows.join('\n'),
    };
  };
}
