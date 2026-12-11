// Builds the exports one scenario script needs (options, setup, the three exec functions, handleSummary), so the
// four scripts differ only in their profile name. Profiles and criteria live in ../config.js.

import { profile, optionsFor, visitPage, requestUncached, probeHealth, NEEDS_TOKEN, SKIP_AUTH, BASE_URL, describeMix, TARGETS } from '../config.js';
import { obtainToken } from './auth.js';
import { makeSummary } from './summary.js';

export function build(testName) {
  const P = profile(testName);

  function setup() {
    let auth = { token: null, source: SKIP_AUTH ? 'skipped (SKIP_AUTH=1)' : 'not needed' };
    if (NEEDS_TOKEN) {
      auth = obtainToken(P.totalMs);
      if (!auth.token) {
        throw new Error(
          'The Emissions endpoints need a signed-in token. Set SF_TOKEN, or SF_SUPABASE_URL + SF_SUPABASE_ANON_KEY + ' +
            'SF_EMAIL + SF_PASSWORD + SF_TOTP_SECRET (see README), or run with SKIP_AUTH=1 to leave them out.',
        );
      }
    }
    return {
      test: testName,
      baseUrl: BASE_URL,
      profile: P,
      mix: describeMix(),
      targets: TARGETS,
      token: auth.token,
      tokenSource: auth.source,
      tokenExpiresAt: auth.expiresAt || null,
      // Scenarios start as soon as setup returns; tools/report.mjs uses this to find the hold window.
      scenariosStartAt: Date.now(),
    };
  }

  return {
    options: optionsFor(P),
    setup,
    cachedVisit: (data) => visitPage(P, data.token),
    uncachedRequest: (data) => requestUncached(P, data.token),
    healthProbe: () => probeHealth(),
    handleSummary: makeSummary(testName),
  };
}
