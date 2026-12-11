// Pre-test warm-up (run by tools/run.ps1, never counted in the results): asks for every public URL in the mix once,
// one at a time, so the measured run starts on the cache a real visitor would meet. The token-only Emissions
// records are filled by the server's own warmer. Exits non-zero if any URL never answers 200.

import http from 'k6/http';
import { sleep } from 'k6';
import exec from 'k6/execution';
import { PAGES, BASE_URL } from '../config.js';

export const options = { vus: 1, iterations: 1, summaryTrendStats: ['max'] };

export default function () {
  const urls = Object.values(PAGES).flatMap((p) => p.endpoints).filter((e) => !e.auth && !(__ENV.EXCLUDE_LIVE === '1' && e.live));
  const failed = [];
  for (const ep of urls) {
    let res = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      res = http.get(BASE_URL + ep.path, { timeout: '180s', responseType: 'none', tags: { kind: 'warmup' } });
      if (res.status === 200) break;
      sleep(5);
    }
    const line = `${String(res.status).padEnd(4)} ${(res.headers['X-Cache'] || '-').padEnd(8)} ${(res.timings.duration / 1000).toFixed(2).padStart(7)} s  ${ep.path}`;
    console.log(line);
    if (res.status !== 200) failed.push(ep.path);
  }
  if (failed.length > 0) exec.test.abort(`Warm-up: ${failed.length} URL(s) never answered 200: ${failed.join(', ')}`);
}

export function handleSummary() {
  return { stdout: '' };
}
