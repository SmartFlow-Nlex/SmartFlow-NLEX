// SmartFlow NLEX -- k6 soak test.
// Soak: ramp to 100 VUs (95 normal mix + 5 forced-uncached) over 2 min, hold 45 min, ramp down 1 min.
// Purpose: STC-04 -- uptime from the 1 req/s health monitor, and no restart (the resource sampler logs the server PID).
// 45 min keeps the run inside one access token's hour; see README for longer soaks.
// Every scenario also runs a 1 req/s monitor on /api/health (uptime and database round trip).
// Override any part of the profile with -e PEAK_VUS=.. -e UNCACHED_VUS=.. -e RAMP_UP=.. -e HOLD=.. -e RAMP_DOWN=..
// Run through tools/run.ps1 (README.md), which also samples CPU/memory and dates the result files.

import { build } from './lib/scenario.js';

const s = build('soak');

export const options = s.options;
export const setup = s.setup;
export const cachedVisit = s.cachedVisit;
export const uncachedRequest = s.uncachedRequest;
export const healthProbe = s.healthProbe;
export const handleSummary = s.handleSummary;
