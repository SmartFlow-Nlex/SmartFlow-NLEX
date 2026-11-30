/* TC-IT-RB  Roles and Access / the role checks hold on the server, cache included (30 Nov 2026)
 *
 * The user's role matrix is enforced by the API, not only by what the dashboard hides. Without a token:
 *   - the Emissions records (TCC operator / Data analyst) are refused, in every path spelling Express routes;
 *   - x-cache-bypass, or a made-up warmer key, does not stand in for a token;
 *   - once the server's own warmer has filled the cache with an Emissions answer, a caller without a token is
 *     still refused: the role gate runs before the cache (middleware/role-gate.ts);
 *   - the fleet profile the sandbox reads (every role) stays public;
 *   - saving the mobile app's settings, and reading Data Management, still need a signed-in account.
 * The per-role answers (TCC allowed, Incident refused, ...) need live accounts: scripts/authz-check.ts group D. */
import { dbUnavailable, closeAll } from "./readonly-db.js";
import { start, stop, get, call } from "./http.js";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { WARMER_KEY } from "../../src/middleware/route-cache.js";
import { gateFor } from "../../src/middleware/role-gate.js";

const T = { timeout: 300_000 };
before(start);
after(async () => { await stop(); await closeAll(); });

const refused = (status: number) => status === 401 || status === 503; // 503: auth not configured -- still no data

test("TC-IT-RB1: the gate recognises every spelling Express routes to an Emissions record", () => {
  for (const p of ["/emissions/forecast", "/Emissions/Forecast", "/emissions/forecast/", "//emissions//forecast",
    "/emissions/%66orecast", "/EMISSIONS/ANALYTICS", "/emissions/prescriptive", "/emissions/fleet-mix"]) {
    assert.deepEqual(gateFor(p), ["data-analyst", "tcc-operator"], p);
  }
  for (const p of ["/emissions/fleet-profile", "/emissions/forecasts", "/traffic/forecast"]) assert.equal(gateFor(p), undefined, p);
});

test("TC-IT-RB2: no token -> Emissions records refused, in every spelling, bypass header or not", T, async () => {
  const paths = ["/api/emissions/analytics?months=12", "/api/emissions/forecast", "/api/emissions/prescriptive?months=12",
    "/api/emissions/fleet-mix?days=180", "/api/emissions/index", "/api/Emissions/Forecast", "/api/emissions/forecast/",
    "/api//emissions/analytics", "/api/emissions/%66orecast"];
  for (const p of paths) {
    const plain = await get(p, { "x-cache-bypass": "0" });
    assert.ok(refused(plain.status), `${p}: ${plain.status}`);
    const bypass = await get(p);
    assert.ok(refused(bypass.status), `${p} (x-cache-bypass): ${bypass.status}`);
    const forged = await get(p, { "x-cache-warmer": randomBytes(24).toString("hex") });
    assert.ok(refused(forged.status), `${p} (forged warmer key): ${forged.status}`);
  }
});

test("TC-IT-RB3: a cached Emissions answer is never served to a caller without a token", T, async (t) => {
  const why = await dbUnavailable();
  if (why) return t.skip(why);
  const path = "/api/emissions/fleet-mix?days=180";
  const warm = await get(path, { "x-cache-warmer": WARMER_KEY }); // fills the route cache, as the warmer does
  assert.equal(warm.status, 200, `warmer: ${warm.status}`);
  const anon = await get(path, { "x-cache-bypass": "0" });
  assert.ok(refused(anon.status), `anonymous after fill: ${anon.status} x-cache=${anon.headers.get("x-cache")}`);
  assert.equal(anon.body?.data, undefined);
  // ...and it IS kept for the callers the gate lets in, so the slow records stay fast for the allowed roles.
  const again = await get(path, { "x-cache-bypass": "0", "x-cache-warmer": WARMER_KEY });
  assert.equal(again.status, 200);
  assert.equal(again.headers.get("x-cache"), "HIT", `x-cache=${again.headers.get("x-cache")}`);
});

test("TC-IT-RB4: the sandbox's fleet profile stays public; mobile settings and Data Management need an account", T, async (t) => {
  const why = await dbUnavailable();
  if (!why) {
    const fp = await get("/api/emissions/fleet-profile");
    assert.equal(fp.status, 200, `fleet-profile: ${fp.status}`);
  } else t.diagnostic(`fleet-profile not read: ${why}`);
  const put = await call("PUT", "/api/mobile-config", {}, {});
  assert.ok(refused(put.status), `PUT mobile-config: ${put.status}`);
  const hist = await get("/api/upload/history?limit=1");
  assert.ok(refused(hist.status), `upload history: ${hist.status}`);
  const cmd = await call("POST", "/api/ai-sandbox/command", {}, {});
  assert.ok(refused(cmd.status), `sandbox command: ${cmd.status}`);
});
