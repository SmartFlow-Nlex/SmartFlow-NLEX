// SmartFlow NLEX -- k6 stress test.
// Stress: ramp to 500 VUs (490 normal mix + 10 forced-uncached) over 5 min, hold 10 min, ramp down 2 min.
// Purpose: STC-01, STC-02, STC-03 at 500 VUs (judged on the hold window) and STC-05 (resources sampled during the hold).
// Every scenario also runs a 1 req/s monitor on /api/health (uptime and database round trip).
// Override any part of the profile with -e PEAK_VUS=.. -e UNCACHED_VUS=.. -e RAMP_UP=.. -e HOLD=.. -e RAMP_DOWN=..
// Run through tools/run.ps1 (README.md), which also samples CPU/memory and dates the result files.

import { build } from './lib/scenario.js';

const s = build('stress');

export const options = s.options;
export const setup = s.setup;
export const cachedVisit = s.cachedVisit;
export const uncachedRequest = s.uncachedRequest;
export const healthProbe = s.healthProbe;
export const handleSummary = s.handleSummary;
