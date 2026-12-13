/* TC-UT-25  Scenario Sandbox / Response strategies (Specific Objective 1)
 * buildStrategies lists the responses that apply to a situation, evaluateStrategies runs each on the same seeds,
 * and verdict/pickStrategy rank them against doing nothing. Two situations are checked on a 2 km, 4-lane stretch at
 * the Bocaue Barrier peak (3,620 veh/h): two lanes closed over 300 m, and a demand surge with nothing blocked. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildStrategies, evaluateStrategies, pickStrategy, verdict } from "../../app/dashboard/scenario-sandbox/strategies.ts";

const road = { length: 2000, laneCount: 4, inflowVehPerHour: 3620, warmupS: 60, secondaryIncidents: true as const };
const clear = { closedLanes: [false, false, false, false], closurePoint: 1000, closureEnd: 1300, incidents: [], speedLimitKmh: null, speedZone: [0, 0] as [number, number] };
const other = { inflowVehPerHour: 2800, laneCount: 4 };
const evaluate = (list: ReturnType<typeof buildStrategies>) => {
  const g = evaluateStrategies(list, { runs: 3, secondsPerRun: 240 });
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value;
};

test("a two-lane closure offers the blockage responses and ranks reopening a lane above doing nothing", () => {
  const list = buildStrategies({ cfg: road, iv: { ...clear, closedLanes: [false, false, true, true] }, other });
  assert.deepEqual(list.map((s) => s.id), ["as-is", "slow-approach", "reopen-one", "lend-lane", "clear"]);
  const results = evaluate(list);
  const byId = Object.fromEntries(results.map((r) => [r.strategy.id, r]));
  assert.equal(verdict(byId["as-is"]), "reference");
  assert.equal(verdict(byId["reopen-one"]), "better");
  assert.equal(verdict(byId["clear"]), "better");
  const pick = pickStrategy(results);
  assert.ok(pick && pick.strategy.id !== "clear", "clearing is reported as the value of clearing, not picked");
});

test("a surge with nothing blocked offers harmonisation and a borrowed lane, not the blockage responses", () => {
  const list = buildStrategies({ cfg: { ...road, inflowVehPerHour: 7800 }, iv: clear, other: { inflowVehPerHour: 2000, laneCount: 4 } });
  assert.deepEqual(list.map((s) => s.id), ["as-is", "harmonise", "lend-lane"]);
  const lend = list.find((s) => s.id === "lend-lane")!;
  assert.equal(lend.cfg.laneCount, 5);
  assert.equal(lend.iv.closedLanes.length, 5, "existing lanes shift one index out for the lent lane");
});

test("no lane is borrowed when the other carriageway would drop below two lanes", () => {
  const list = buildStrategies({ cfg: road, iv: clear, other: { inflowVehPerHour: 1000, laneCount: 2 } });
  assert.ok(!list.some((s) => s.id === "lend-lane"));
});

test("the operator's own response is judged as 'Your setup' against the situation without it", () => {
  const blocked = { ...clear, closedLanes: [false, false, true, true] };
  // A hand-set 80 km/h limit (primary slot) and a borrowed lane: the lent lane is engine lane 0.
  const sit = {
    cfg: { ...road, laneCount: 5, borrowed: { lanes: 1, crossM: 150 } },
    iv: { ...blocked, closedLanes: [false, ...blocked.closedLanes], speedLimitKmh: 80, speedZone: [0, 2000] as [number, number] },
    other,
    operatorSpeedLimit: true,
  };
  const list = buildStrategies(sit);
  assert.deepEqual(list.map((s) => s.id).slice(0, 2), ["as-is", "operator"]);
  const nothing = list[0];
  assert.equal(nothing.cfg.laneCount, 4, "doing nothing has no borrowed lane");
  assert.equal(nothing.cfg.borrowed, undefined);
  assert.equal(nothing.iv.speedLimitKmh, null, "doing nothing has no hand-set limit");
  assert.deepEqual(nothing.iv.closedLanes, [false, false, true, true], "the closure (the problem) stays");
  assert.equal(list[1].cfg.laneCount, 5);
  assert.ok(!list.some((s) => s.id === "lend-lane"), "no second borrowed lane is offered");
});
