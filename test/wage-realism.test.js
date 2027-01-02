import test from "node:test";
import assert from "node:assert/strict";
import {
  createGame, advance, encodeSave, decodeSave, replay, rewindTo, compareWorlds, MAX_AGE,
} from "../public/engine.js";
import { simulationProfile } from "../scripts/simulate-life-realism.mjs";
import { readyAI, replyFor, ollamaText } from "./fixtures/ai-replies.js";

function profileFor({ age = 32, job = "tech", companyType = "large", income = 600, rank = "staff" } = {}) {
  return simulationProfile({ age, job, companyType, income, rank });
}

test("domestic switch pay-up and pay-down shares match realistic Japanese market stats", () => {
  const toLarge = { id: "switch", target: "custom", name: "国内合成大手", role: "tech", companyType: "large" };
  const toSmall = { id: "switch", target: "custom", name: "国内合成中小", role: "tech", companyType: "small" };
  const careerChange = { id: "switch", target: "custom", name: "国内合成別職種", role: "marketing", companyType: "large" };
  const seeds = 200;
  let latUp = 0, latDown = 0, s2lUp = 0, l2sUp = 0, diffDown = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    const baseLarge = { ...createGame(profileFor({ age: 32, companyType: "large", income: 550 }), "steady", seed * 17), skill: 50, incidentFrom: MAX_AGE };
    const latRatio = advance(baseLarge, toLarge).salary / baseLarge.salary - 1;
    if (latRatio > 0.01) latUp++;
    else if (latRatio < -0.01) latDown++;
    if (advance(baseLarge, toSmall).salary / baseLarge.salary - 1 > 0.01) l2sUp++;
    if (advance(baseLarge, careerChange).salary / baseLarge.salary - 1 < -0.01) diffDown++;

    const baseSmall = { ...createGame(profileFor({ age: 32, companyType: "small", income: 500 }), "steady", seed * 17), skill: 55, incidentFrom: MAX_AGE };
    if (advance(baseSmall, toLarge).salary / baseSmall.salary - 1 > 0.01) s2lUp++;
  }
  const upShare = latUp / seeds, downShare = latDown / seeds;
  assert.ok(upShare >= 0.4 && upShare <= 0.66, `domestic lateral upShare=${upShare}`);
  assert.ok(downShare >= 0.25 && downShare <= 0.45, `domestic lateral downShare=${downShare}`);
  assert.ok(l2sUp < s2lUp, `large->small up (${l2sUp}) should be below small->large up (${s2lUp})`);
  assert.ok(diffDown > latDown, `career-change down (${diffDown}) should exceed same-role down (${latDown})`);
});

test("foreign switch pay depends on skill and role match instead of unconditional jackpot", () => {
  const sameRoleForeign = { id: "switch", target: "custom", name: "外資合成社", role: "tech", companyType: "foreign" };
  const diffRoleForeign = { id: "switch", target: "custom", name: "外資合成社", role: "marketing", companyType: "foreign" };
  let highUp = 0, lowUp = 0, diffUp = 0;
  const seeds = 200;
  for (let seed = 1; seed <= seeds; seed++) {
    const base = { ...createGame(profileFor({ age: 32, companyType: "large", income: 600 }), "steady", seed * 23), incidentFrom: MAX_AGE };
    if (advance({ ...base, skill: 75 }, sameRoleForeign).salary > base.salary * 1.01) highUp++;
    if (advance({ ...base, skill: 35 }, sameRoleForeign).salary > base.salary * 1.01) lowUp++;
    if (advance({ ...base, skill: 75 }, diffRoleForeign).salary > base.salary * 1.01) diffUp++;
  }
  assert.ok(highUp / seeds >= 0.5 && highUp / seeds <= 0.85, `highUp=${highUp / seeds}`);
  assert.ok(highUp > lowUp, `highUp=${highUp} should exceed lowUp=${lowUp}`);
  assert.ok(highUp > diffUp, `highUp=${highUp} should exceed diffUp=${diffUp}`);
  // Average across high-skill and low-skill stays well below the old 90% jackpot.
  const combined = (highUp + lowUp) / (seeds * 2);
  assert.ok(combined < 0.78, `combined foreign up share=${combined}`);
});

test("55-59 switches produce more pay cuts than raises", () => {
  const move = { id: "switch", target: "custom", name: "国内合成社", role: "tech", companyType: "large" };
  let up = 0, down = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const g = { ...createGame(profileFor({ age: 56, companyType: "large", income: 700 }), "steady", seed * 31), skill: 55, incidentFrom: MAX_AGE };
    const ratio = advance(g, move).salary / g.salary - 1;
    if (ratio > 0.01) up++;
    else if (ratio < -0.01) down++;
  }
  assert.ok(down > up, `expected down (${down}) > up (${up}) for 55-59 switches`);
});

test("age-55 post-off applies only to domestic large/public managers and directors", () => {
  let triggered = 0, dropOk = true;
  const seeds = 200;
  for (let seed = 1; seed <= seeds; seed++) {
    const g = {
      ...createGame(profileFor({ age: 54, companyType: "large", income: 900, rank: "manager" }), "steady", seed * 41),
      position: { rank: "manager", unit: "", tenure: 10 },
      incidentFrom: MAX_AGE,
    };
    const next = advance(g, "rest");
    const rec = next.history.at(-1);
    if (rec.postOff) {
      triggered++;
      const legacy = advance({ ...g, wageRealismFrom: MAX_AGE }, "rest");
      const ratio = next.salary / legacy.salary;
      if (ratio > 0.86 || ratio < 0.82) dropOk = false;
    }
    // Exempt: specialist, foreign, self-employed.
    for (const exempt of [
      { ...g, position: { rank: "specialist", unit: "", tenure: 10 } },
      { ...g, employer: { ...g.employer, companyType: "foreign" } },
      { ...g, employer: { ...g.employer, companyType: "self", role: "independent" } },
    ]) {
      assert.equal(Boolean(advance(exempt, "rest").history.at(-1).postOff), false);
    }
  }
  assert.ok(triggered / seeds >= 0.32 && triggered / seeds <= 0.58, `postOff rate=${triggered / seeds}`);
  assert.ok(dropOk, "postOff salary drop must be around 16%");
});

test("setback focus years can reduce regular-employee pay via non-compounding bonus dip", () => {
  let dips = 0;
  for (let seed = 1; seed <= 120; seed++) {
    const g = {
      ...createGame(profileFor({ age: 47, companyType: "foreign", income: 900, rank: "manager" }), "steady", seed * 53),
      position: { rank: "manager", unit: "", tenure: 6 },
      incidentFrom: MAX_AGE,
    };
    const next = advance(g, "focus");
    const h = next.history.at(-1);
    if (h.outcome.kind === "setback" && next.salary < g.salary) {
      assert.equal(h.bonusCut, true);
      assert.ok(h.baseSalary > next.salary, "baseSalary must remain above cut take-home pay");
      dips++;
    }
  }
  assert.ok(dips > 0, "expected at least one setback focus year to dip below prior salary");
});

test("wageRealismFrom preserves legacy saves and partitions AI scene cache", async () => {
  const move = { id: "switch", target: "custom", name: "外資合成社", role: "tech", companyType: "foreign" };
  const fresh = createGame(profileFor({ age: 32, companyType: "large", income: 600 }), "steady", 7919);
  const saved = JSON.parse(encodeSave(advance(fresh, move)));
  delete saved.wageRealismFrom;
  const old = decodeSave(JSON.stringify(saved));
  assert.equal(old.wageRealismFrom, 1);
  const legacy = advance(
    createGame(profileFor({ age: 32, companyType: "large", income: 600 }), "steady", 7919, ...Array(22).fill(0), "standard", 0, 0, 0, MAX_AGE),
    move,
  );
  assert.equal(old.salary, legacy.salary);
  assert.notEqual(advance(fresh, move).salary, legacy.salary);

  let g = createGame(profileFor({ age: 32 }), "steady", 42, ...Array(22).fill(0), "standard", 0, 0, 0, 5);
  g = advance(advance(g, "rest"), "rest");
  assert.deepEqual(decodeSave(encodeSave(g)), g);
  assert.equal(rewindTo(g, 1).wageRealismFrom, 5);
  for (const world of compareWorlds(g)) assert.equal(world.wageRealismFrom, 5);
  const raw = JSON.parse(encodeSave(g));
  for (const invalid of [-1, MAX_AGE + 1, 1.5, null, "0"]) {
    assert.throws(() => createGame(g.profile, "steady", 42, ...Array(22).fill(0), "standard", 0, 0, 0, invalid));
    assert.throws(() => replay(g.profile, "steady", 42, [], {}, false, ...Array(22).fill(0), undefined, "standard", 0, 0, 0, invalid));
    assert.throws(() => encodeSave({ ...g, wageRealismFrom: invalid }));
    assert.throws(() => decodeSave(JSON.stringify({ ...raw, wageRealismFrom: invalid })));
  }

  let calls = 0;
  const ai = await readyAI(async (_url, options) => {
    calls++;
    return { status: 200, text: ollamaText(replyFor(options)) };
  });
  for (const wageRealismFrom of [0, 1, MAX_AGE]) {
    const save = JSON.stringify({ ...raw, wageRealismFrom });
    assert.equal((await ai.generate(save)).cached, false);
    assert.equal((await ai.generate(save)).cached, true);
  }
  assert.equal(calls, 3);
});
