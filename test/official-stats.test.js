import test from "node:test";
import assert from "node:assert/strict";
import {
  createGame, advance, encodeSave, decodeSave, replay, rewindTo, compareWorlds,
  japanTakeHomeEstimate, japanPensionTakeHome, deathChance, MAX_AGE,
} from "../public/engine.js";
import { japanAgeBenchmarks, japanAverageIncomeCurve, japanIncomeBracket } from "../public/careers.js";
import { simulationProfile } from "../scripts/simulate-life-realism.mjs";
import { readyAI, replyFor, ollamaText } from "./fixtures/ai-replies.js";

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

test("progressive tax, social insurance, and pension deduction apply in actual cash flow", () => {
  const lowP = simulationProfile({ age: 30, income: 350, savings: 200 });
  const highP = simulationProfile({ age: 45, income: 1800, savings: 2000 });
  const low = advance({ ...createGame(lowP, "steady", 11), incidentFrom: MAX_AGE }, "rest");
  const high = advance({ ...createGame(highP, "steady", 11), incidentFrom: MAX_AGE }, "rest");
  const lowH = low.history[0], highH = high.history[0];
  const lowRate = lowH.budget.income / lowH.salary;
  const highRate = highH.budget.income / highH.salary;
  assert.ok(lowRate > 0.77 && lowRate < 0.84, `lowRate=${lowRate}`);
  assert.ok(highRate > 0.62 && highRate < 0.72, `highRate=${highRate}`);
  assert.ok(lowRate > highRate + 0.08, "progressive taxation must lower take-home ratio for high earners");

  // Budget sum invariant holds exactly with progressive tax & social insurance.
  for (const h of [lowH, highH]) {
    close(
      Object.entries(h.budget).filter(([k]) => k !== "net").reduce((s, [, v]) => s + v, 0),
      h.budget.net,
    );
  }

  // Pension deduction & lower social insurance for 65+ retirees.
  const retired = advance({ ...createGame(simulationProfile({ age: 65, pension: 180, income: 0 }), "steady", 7), incidentFrom: MAX_AGE }, "rest");
  const pH = retired.history[0];
  const pEst = japanPensionTakeHome(180);
  close(pH.budget.pension, pEst.net);
  assert.ok(pEst.effectiveRate > 0.84 && pEst.effectiveRate < 0.94, `pensionRate=${pEst.effectiveRate}`);

  // Legacy pre-statsV2 saves keep the 76% rule identically.
  const legacyG = createGame(highP, "steady", 11, ...Array(22).fill(0), "standard", 0, 0, 0, 0, MAX_AGE);
  const legH = advance({ ...legacyG, incidentFrom: MAX_AGE }, "rest").history[0];
  close(legH.budget.income, legH.salary * 0.76);
  close(japanTakeHomeEstimate(highH.salary).net, highH.budget.income);
});

test("deathChance follows MHLW 2024 simplified life table scale and gender ordering", () => {
  const mk = (age, gender) => ({
    ...createGame(simulationProfile({ age, gender }), "steady", 1),
    health: 55,
    year: 2026,
  });
  const m30 = deathChance(mk(30, "man")), f30 = deathChance(mk(30, "woman"));
  const m50 = deathChance(mk(50, "man")), f50 = deathChance(mk(50, "woman"));
  const m70 = deathChance(mk(70, "man")), f70 = deathChance(mk(70, "woman"));
  const m80 = deathChance(mk(80, "man")), f80 = deathChance(mk(80, "woman"));
  assert.ok(m30 > f30 && m50 > f50 && m70 > f70 && m80 > f80);
  assert.ok(m30 < m50 && m50 < m70 && m70 < m80);
  assert.ok(m30 > 0.0004 && m30 < 0.0008, `m30=${m30}`);
  assert.ok(m80 > 0.025 && m80 < 0.05, `m80=${m80}`);
  const u50 = deathChance(mk(50, "undisclosed"));
  assert.ok(u50 > f50 && u50 < m50);
});

test("two-sided non-compounding bonus shifts up in growing/expansion success and down in setback", () => {
  let sawUp = false, sawDown = false;
  for (let seed = 1; seed <= 250 && !(sawUp && sawDown); seed++) {
    const g = {
      ...createGame(simulationProfile({ age: 36, companyType: "large", income: 600, rank: "manager" }), "steady", seed * 19),
      position: { rank: "manager", unit: "", joined: 2020, since: 2020 },
      incidentFrom: MAX_AGE,
    };
    const next = advance(g, "focus");
    const h = next.history[0];
    if (h.bonusShift === "up") {
      sawUp = true;
      assert.ok(h.salary > h.baseSalary, "bonus up pays above baseSalary");
    }
    if (h.bonusShift === "down") {
      sawDown = true;
      assert.equal(h.bonusCut, true);
      assert.ok(h.salary < h.baseSalary, "bonus down pays below baseSalary");
    }
  }
  assert.ok(sawUp, "expected bonusShift='up' on success in expansion/growing year");
  assert.ok(sawDown, "expected bonusShift='down' on setback year");
});

test("peer benchmarks match NTA Reiwa 6 and J-FLEC 2024 published figures", () => {
  assert.equal(japanIncomeBracket(478).source, "国税庁「令和6年分 民間給与実態統計調査」");
  assert.match(japanIncomeBracket(478).topPercentLabel, /478万円/);
  const b32 = japanAgeBenchmarks(32, "undisclosed", false);
  assert.equal(b32.avgIncome, 449);
  assert.equal(b32.medianAssets, 90);
  const b45m = japanAgeBenchmarks(45, "man", true);
  assert.equal(b45m.avgIncome, 663);
  assert.equal(b45m.medianAssets, 250);
  assert.deepEqual(japanAverageIncomeCurve([23, 32, 52], "undisclosed"), [277, 449, 559]);
});

test("statsV2From preserves legacy saves and partitions AI scene cache", async () => {
  const p = simulationProfile({ age: 35, income: 650 });
  const fresh = createGame(p, "steady", 42);
  const saved = JSON.parse(encodeSave(advance(fresh, "rest")));
  delete saved.statsV2From;
  const old = decodeSave(JSON.stringify(saved));
  assert.equal(old.statsV2From, 1);
  const legacy = advance(
    createGame(p, "steady", 42, ...Array(22).fill(0), "standard", 0, 0, 0, 0, MAX_AGE),
    "rest",
  );
  assert.equal(old.cash, legacy.cash);

  let g = createGame(p, "steady", 42, ...Array(22).fill(0), "standard", 0, 0, 0, 0, 5);
  g = advance(advance(g, "rest"), "rest");
  assert.deepEqual(decodeSave(encodeSave(g)), g);
  assert.equal(rewindTo(g, 1).statsV2From, 5);
  for (const world of compareWorlds(g)) assert.equal(world.statsV2From, 5);
  const raw = JSON.parse(encodeSave(g));
  for (const invalid of [-1, MAX_AGE + 1, 1.5, null, "0"]) {
    assert.throws(() => createGame(p, "steady", 42, ...Array(22).fill(0), "standard", 0, 0, 0, 0, invalid));
    assert.throws(() => replay(p, "steady", 42, [], {}, false, ...Array(22).fill(0), undefined, "standard", 0, 0, 0, 0, invalid));
    assert.throws(() => encodeSave({ ...g, statsV2From: invalid }));
    assert.throws(() => decodeSave(JSON.stringify({ ...raw, statsV2From: invalid })));
  }

  let calls = 0;
  const ai = await readyAI(async (_url, options) => {
    calls++;
    return { status: 200, text: ollamaText(replyFor(options)) };
  });
  for (const statsV2From of [0, 1, MAX_AGE]) {
    const save = JSON.stringify({ ...raw, statsV2From });
    assert.equal((await ai.generate(save)).cached, false);
    assert.equal((await ai.generate(save)).cached, true);
  }
  assert.equal(calls, 3);
});
