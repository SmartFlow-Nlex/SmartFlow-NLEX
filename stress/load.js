// SmartFlow NLEX -- k6 load test.
// Load: ramp to 100 VUs (95 normal mix + 5 forced-uncached) over 3 min, hold 10 min, ramp down 1 min.
// Purpose: behaviour at a busy but expected level.
// Every scenario also runs a 1 req/s monitor on /api/health (uptime and database round trip).
// Override any part of the profile with -e PEAK_VUS=.. -e UNCACHED_VUS=.. -e RAMP_UP=.. -e HOLD=.. -e RAMP_DOWN=..
// Run through tools/run.ps1 (README.md), which also samples CPU/memory and dates the result files.

import { build } from './lib/scenario.js';

const s = build('load');

export const options = s.options;
export const setup = s.setup;
export const cachedVisit = s.cachedVisit;
export const uncachedRequest = s.uncachedRequest;
export const healthProbe = s.healthProbe;
export const handleSummary = s.handleSummary;
