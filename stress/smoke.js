// SmartFlow NLEX -- k6 smoke test.
// Smoke: 1 -> 5 VUs (4 on the normal mix + 1 forced-uncached), 30 s ramp, 1 min hold, 10 s ramp-down.
// Purpose: prove the scripts, the token and the server work before any real load. Run this first.
// Every scenario also runs a 1 req/s monitor on /api/health (uptime and database round trip).
// Override any part of the profile with -e PEAK_VUS=.. -e UNCACHED_VUS=.. -e RAMP_UP=.. -e HOLD=.. -e RAMP_DOWN=..
// Run through tools/run.ps1 (README.md), which also samples CPU/memory and dates the result files.

import { build } from './lib/scenario.js';

const s = build('smoke');

export const options = s.options;
export const setup = s.setup;
export const cachedVisit = s.cachedVisit;
export const uncachedRequest = s.uncachedRequest;
export const healthProbe = s.healthProbe;
export const handleSummary = s.handleSummary;
