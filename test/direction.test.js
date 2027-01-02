import test from "node:test";
import assert from "node:assert/strict";
import {
  createGame as originalCreateGame, advance, advanceDirection, previousDirectionStep, decisionId,
  replay, encodeSave, decodeSave, availableChoices, compareWorlds, validateGeneratedScene, directionYears, directionSpan,
} from "../public/engine.js";

// Preserve the historical incident distribution in existing scenarios.
const createGame = (...args) => originalCreateGame(...[...args, ...Array(Math.max(0, 27 - args.length)).fill(undefined)].map((v, i) => (i === 24 || i === 26) && v === undefined ? 110 : v));
import { readyAI, replyFor, ollamaText, fourReply } from "./fixtures/ai-replies.js";
import { storyRequest } from "../public/story.js";

const profile = { age: 28, job: "tech", company: "合成SI社", income: 500,
  savings: 10000, monthlyCost: 12, region: "city", priority: "balance",
  ai: "daily", gender: "undisclosed", household: "solo", companyType: "small" };
const quiet = (p = profile, seed = 42) => createGame(p, "steady", seed, 0, 0, 0, 0, 0, 0, 0, 110);
const replayGame = (g) => replay(g.profile, g.scenario, g.seed, g.decisions, g.scenes, false,
  g.dynamicFrom, g.worldFrom, g.retirementFrom, g.careLeaveSalaryFrom, g.prepayFrom,
  g.debtRepayFrom, g.salaryCapFrom, g.incidentFrom, g.careerPathFrom, g.careerEndFrom,
  g.payRealismFrom, g.lifeRealismFrom, g.offersFrom, g.paceFrom, g.reemploymentPayFrom, g.driftFrom, g.familyFrom, g.growthFrom, g.cycleFrom, g.spendFrom, g.oddsFrom, g.lifeEventsFrom, g.directionBlocks, g.era, g.payTypeFrom, g.switchPayFrom, g.switchPayAgeFrom, g.wageRealismFrom, g.statsV2From);

test("a five-year direction preserves every decision, passes a reflection milestone and replays exactly", () => {
  const base = quiet(), snapshot = structuredClone(base);
  const run = advanceDirection(base, { id: "learn", intent: "顧客の設計を学ぶ" });
  assert.equal(run.entries.length, 5);
  assert.equal(run.game.decisions.length, 5);
  assert.equal(run.stopReason, "");
  assert.deepEqual(run.game.decisions.map(decisionId), ["learn", ...Array(4).fill("focus")]);
  assert.deepEqual(run.game.directionBlocks, [[0, 5]]);
  assert.deepEqual(base, snapshot);
  assert.deepEqual(replayGame(run.game), run.game);
  assert.deepEqual(decodeSave(encodeSave(run.game)), run.game);
  for (const compared of compareWorlds(run.game))
    assert.ok(compared.directionBlocks.every(([, end]) => end <= compared.decisions.length));
  assert.equal(previousDirectionStep(run.game), 0);
  assert.throws(() => advanceDirection(base, "focus", { years: 10 }));
  assert.throws(() => advanceDirection(base, "invented"));
});

test("a switch runs once then follows through with four focus years", () => {
  const run = advanceDirection(quiet(), { id: "switch", target: "toyota", role: "tech" });
  assert.deepEqual(run.game.decisions.map(decisionId), ["switch", "focus", "focus", "focus", "focus"]);
  assert.equal(run.game.careerMoves, 1);
  assert.equal(new Set(run.entries.map((h) => h.employer.name)).size, 1);
  assert.deepEqual(replayGame(run.game), run.game);
});

test("a hard incident stops the direction in the year it happened and records the shorter block", () => {
  let observed = false;
  for (let seed = 0; seed < 100; seed++) {
    const base = createGame(profile, "steady", seed);
    const first = advance(base, "focus");
    const incident = first.history[0].incident;
    if (incident?.tone !== "hard" || incident.id === "difficultBoss" || (incident.id === "harassment" && !incident.severe)) continue;
    const run = advanceDirection(base, "focus");
    assert.equal(run.entries.length, 1);
    assert.match(run.stopReason, /思いがけない出来事/);
    assert.deepEqual(run.game.directionBlocks, [[0, 1]]);
    assert.deepEqual(decodeSave(encodeSave(run.game)), run.game);
    observed = true;
    break;
  }
  assert.ok(observed);
});

test("a direction never repeats purchases, investments, prepayments or moves", () => {
  for (const decision of ["home", "invest", { id: "move", region: "metro", intent: "大都市で暮らす" }, "prepay"]) {
    const base = quiet(decision === "prepay"
      ? { ...profile, housing: "own", homeValue: 3000, mortgage: 1000, mortgageYears: 20 }
      : profile);
    assert.ok(availableChoices(base).includes(decisionId(decision)));
    const run = advanceDirection(base, decision);
    assert.equal(run.entries.length, 5);
    assert.deepEqual(run.game.decisions.map(decisionId), [decisionId(decision), "focus", "focus", "focus", "focus"]);
    assert.equal(run.entries.filter((h) => h.homeTransaction > 0).length, decision === "home" ? 1 : 0);
    assert.deepEqual(decodeSave(encodeSave(run.game)), run.game);
  }
});

test("a venture continues with focus and never closes or expands automatically", () => {
  const run = advanceDirection(quiet(), { id: "startup", venture: "ai", name: "合成事業" });
  assert.equal(run.entries.length, 5);
  assert.deepEqual(run.game.decisions.map(decisionId), ["startup", "focus", "focus", "focus", "focus"]);
  assert.equal(run.game.employer.kind, "venture");
});

test("family and retirement changes still end a direction early", () => {
  const retired = advanceDirection(quiet({ ...profile, age: 63, retirementAge: 65 }), "rest");
  assert.equal(retired.entries.length, 2);
  assert.ok(retired.game.ended);
  assert.match(retired.stopReason, /区切り/);
  let family = false;
  for (let seed = 0; seed < 20; seed++) {
    const run = advanceDirection(quiet({ ...profile, partner: "partner", childrenWish: "one" }, seed), "familyPlan");
    if (!run.game.family.childAges.length) continue;
    assert.equal(run.entries.length, 1);
    assert.match(run.stopReason, /家族/);
    family = true;
    break;
  }
  assert.ok(family);
});

test("block metadata accepts legacy gaps and rejects malformed, overlapping, future or oversized blocks", () => {
  const old = advance(quiet(), "rest");
  assert.equal(previousDirectionStep(decodeSave(encodeSave(old))), 0);
  const run = advanceDirection(old, "rest").game;
  assert.deepEqual(run.directionBlocks, [[1, 6]]);
  assert.equal(previousDirectionStep(decodeSave(encodeSave(run))), 1);
  assert.equal(previousDirectionStep(advance(run, "rest")), 6);
  const save = JSON.parse(encodeSave(run));
  for (const directionBlocks of [null, {}, [[-1, 4]], [[0, 6]], [[1, 7]], [[1, 3], [2, 6]], [[1, 1]], [[1.5, 6]], [[1, 6, 7]]]) {
    assert.throws(() => decodeSave(JSON.stringify({ ...save, directionBlocks })));
    assert.throws(() => encodeSave({ ...run, directionBlocks }));
  }
});

test("the next scene receives every year since the previous direction and keeps all narration safeguards", () => {
  const first = advanceDirection(quiet(), "rest").game;
  const next = advanceDirection(first, "focus").game;
  const request = storyRequest(next);
  assert.equal(request.context.directionYears, 5);
  assert.deepEqual(request.context.yearsSincePreviousDecision.map((h) => h.year), [2031, 2032, 2033, 2034, 2035]);
  assert.match(request.messages[0].content, /yearsSincePreviousDecision.*前回の決断以降/);
  assert.match(request.messages[0].content, /〜を軸にする.*〜を目指す/);
  assert.match(request.messages[0].content, /購入.*毎年繰り返す案にしない/);
});

test("scene caching distinguishes different direction boundaries with the same annual decisions", async () => {
  let calls = 0;
  const ai = await readyAI(async (_url, options) => {
    calls++;
    return { status: 200, text: ollamaText(replyFor(options)) };
  });
  const game = advanceDirection(quiet(), "rest").game;
  const first = encodeSave(game);
  const split = encodeSave({ ...game, directionBlocks: [[0, 1], [1, 5]] });
  assert.equal((await ai.generate(first)).cached, false);
  assert.equal((await ai.generate(first)).cached, true);
  assert.equal((await ai.generate(split)).cached, false);
  assert.equal(calls, 2);
  let legacy = quiet();
  for (let i = 0; i < 20; i++) legacy = advance(legacy, "rest");
  assert.equal(storyRequest(legacy).context.yearsSincePreviousDecision.length, 5);
});

test("while job-hunting a direction runs one year at a time; finding a job resumes the five-year run", () => {
  // Chance incidents on, so a layoff can happen; take the first seed that has one.
  let seeking;
  for (let seed = 1; seed < 400 && !seeking; seed++) {
    let g = createGame(profile, "steady", seed);
    for (let k = 0; k < 15 && !g.ended; k++) {
      g = advance(g, "focus");
      if (g.employer.kind === "seeking") { seeking = g; break; }
    }
  }
  assert.ok(seeking, "no seed reached a layoff");
  const study = advanceDirection(seeking, "studyDaily");
  assert.equal(study.entries.length, 1);
  assert.match(study.stopReason, /仕事を探している間は、1年ごと|次の仕事が決まり/);
  assert.match(study.entries[0].episode.title, /次の仕事/);
  assert.doesNotMatch(study.entries[0].episode.body, /取り組みが評価につながった|目に見える評価/);
  const move = { id: "switch", target: "custom", name: "合成クラウド社", role: "tech", companyType: "unknown", facts: null };
  const hired = advanceDirection({ ...seeking, offersFrom: 110, incidentFrom: 110 }, move);
  assert.notEqual(hired.game.employer.kind, "seeking");
  assert.ok(hired.entries.length > 1, "a new job continues the direction");
});

test("between jobs an AI scene must offer looking for the next job", () => {
  let seeking;
  for (let seed = 1; seed < 400 && !seeking; seed++) {
    let g = createGame(profile, "steady", seed);
    for (let k = 0; k < 15 && !g.ended; k++) {
      g = advance(g, "focus");
      if (g.employer.kind === "seeking") { seeking = g; break; }
    }
  }
  const context = storyRequest(seeking, { mode: "life" }).context;
  const reply = fourReply(context);
  assert.ok(reply.options.some((o) => o.id === "switch"));
  validateGeneratedScene(reply, seeking, { mode: "life" });
  const without = { ...reply, options: reply.options.map((o) => o.id === "switch"
    ? { ...o, id: "rest", decision: { id: "rest", intent: "休む" } } : o) };
  assert.throws(() => validateGeneratedScene(without, seeking, { mode: "life" }));
  // A save from before the rule keeps its shown scene.
  validateGeneratedScene(without, { ...seeking, payRealismFrom: 110 }, { mode: "life" });
});

test("the last direction before retirement covers only the years left", () => {
  const g = quiet({ ...profile, age: 62, retirementAge: 65 });
  assert.equal(directionYears(g), 3);
  assert.equal(directionSpan(g), "定年までの3年");
  assert.equal(directionSpan(quiet()), "次の5年");
  assert.match(storyRequest(g, { mode: "life" }).messages[0].content, /今回は定年までの3年の方針を選ぶ場面/);
});

test("friction at work is told but does not stop a direction; serious events still do", () => {
  let mild = false;
  for (let seed = 0; seed < 400 && !mild; seed++) {
    const base = createGame(profile, "steady", seed);
    const first = advance(base, "focus");
    const incident = first.history[0].incident;
    if (incident?.id !== "difficultBoss") continue;
    const run = advanceDirection(base, "focus");
    assert.ok(run.entries.length > 1, "a falling-out alone continues the direction");
    assert.equal(run.entries[0].incident.id, "difficultBoss");
    mild = true;
  }
  assert.ok(mild, "no seed had a falling-out in the first year");
});

test("a year of leave does not stop a direction; returning to work does", () => {
  let found;
  for (let seed = 1; seed < 3000 && !found; seed++) {
    let g = createGame(profile, "steady", seed);
    for (let k = 0; k < 20 && !g.ended && !found; k++) {
      const before = g;
      g = advance(g, "focus");
      if (g.history.at(-1).incident?.id === "burnout" || g.history.at(-1).incident?.title?.includes("休職")) found = { before, g };
    }
  }
  assert.ok(found, "no seed went on leave");
  const run = advanceDirection(found.g, "rest");
  assert.ok(!run.entries.slice(0, -1).some((e) => e.incident?.id === "returnToWork"), "the run stops at the return");
  if (run.entries.at(-1).incident?.id === "returnToWork")
    assert.match(run.stopReason, /休職から仕事に戻りました/);
  assert.ok(!run.entries.slice(0, -1).some((e) => e.incident?.id === "leaveContinues" && run.entries.length === 1));
});

test("a fresh reply offers early retirement only when it is affordable", () => {
  const g = quiet({ ...profile, age: 46, savings: 2700 });
  const reply = (id) => ({
    title: "次の5年", body: "仕事と暮らしを考え、次の5年を選ぶ。直前の結果から考える。", insight: "架空の場面。",
    options: [...["focus", "learn", "connect"].map((x) => ({ id: x, label: `合成の${x}`, hint: "配分", reason: "条件", decision: { id: x, intent: `${x}を試す` } })),
      { id, label: "仕事を離れる", hint: "収入が止まる", reason: "暮らし", decision: { id, intent: "離れる" } }],
  });
  assert.ok(availableChoices(g).includes("retire"));
  assert.throws(() => validateGeneratedScene(reply("retire"), g, { mode: "life", fresh: true }));
  validateGeneratedScene(reply("retire"), g, { mode: "life" });
  validateGeneratedScene(reply("retire"), quiet({ ...profile, age: 46, savings: 90000 }), { mode: "life", fresh: true });
  validateGeneratedScene(reply("retire"), quiet({ ...profile, age: 56, savings: 2700 }), { mode: "life", fresh: true });
});

test("a worn-down player eases off in follow-through years and is asked when ゆとり runs low", () => {
  const tired = { ...quiet(), health: 30 };
  const run = advanceDirection(tired, "focus");
  assert.ok(run.entries.slice(1).some((e) => e.choice === "rest"), "a follow-through year rests");
  const dropping = { ...quiet(), health: 22 };
  const low = advanceDirection(dropping, "focus");
  const fell = low.entries.findIndex((e) => e.health < 20);
  if (fell >= 0) {
    assert.equal(low.entries.length, fell + 1);
    assert.match(low.stopReason, /ゆとりが少なく/);
  }
  // Over a long career of focus directions, ゆとり does not stay at the floor.
  let g = createGame(profile, "steady", 4150938329 % 1000);
  for (let k = 0; k < 9 && !g.ended; k++) g = advanceDirection(g, "focus").game;
  const zeros = g.history.filter((h) => h.health <= 1).length;
  assert.ok(zeros <= 3, `${zeros} years at ゆとり 0`);
});
