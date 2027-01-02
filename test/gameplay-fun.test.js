import assert from "node:assert/strict";
import test from "node:test";
import {
  CAREER_ACHIEVEMENTS,
  activeCareerQuests,
  careerAchievements,
  careerReportCard,
  careerTitle,
  characterVoiceLine,
  japanIncomeBracket,
  randomJapaneseProfile,
} from "../public/careers.js";
import {
  PROFILE_DEFAULTS,
  advance,
  advanceDirection,
  createGame,
  encodeSave,
  simulateWhatIfRoutes,
} from "../public/engine.js";

function sampleProfile(overrides = {}) {
  return {
    ...PROFILE_DEFAULTS,
    age: 30,
    region: "metro",
    job: "tech",
    priority: "work",
    ai: "daily",
    gender: "undisclosed",
    household: "solo",
    companyType: "large",
    company: "国内テック社（架空）",
    workModel: "product",
    income: 650,
    savings: 400,
    careerGoal: "growth",
    ...overrides,
  };
}

test("japanIncomeBracket maps annual income to NTA 2023 (Reiwa 5) salaried distribution tiers", () => {
  assert.equal(japanIncomeBracket(280).band, "300万円以下");
  assert.equal(japanIncomeBracket(460).band, "400〜500万円帯");
  assert.match(japanIncomeBracket(460).topPercentLabel, /上位約50%/);
  assert.equal(japanIncomeBracket(750).band, "700〜800万円帯");
  assert.match(japanIncomeBracket(750).topPercentLabel, /上位約16%/);
  assert.equal(japanIncomeBracket(1050).band, "1,000万円超");
  assert.match(japanIncomeBracket(1050).topPercentLabel, /上位約5\.5%/);
  assert.equal(japanIncomeBracket(2100).band, "2,000万円超");
  assert.match(japanIncomeBracket(2100).topPercentLabel, /上位約0\.6%/);
  assert.equal(japanIncomeBracket(0).band, "収入なし・休養中");
});

test("careerTitle evolves with career stage, employer type, rank, and achievements without mutating game", () => {
  const rookie = createGame(sampleProfile({ age: 23, income: 380, rank: "staff" }), "steady", 101);
  const rookieBefore = encodeSave(rookie);
  const rookieTitle = careerTitle(rookie);
  assert.ok(rookieTitle.title.length >= 3);
  assert.ok(rookieTitle.badge.length >= 1);
  assert.equal(encodeSave(rookie), rookieBefore);

  const foreignLead = createGame(
    sampleProfile({ age: 34, companyType: "foreign", income: 1200, rank: "manager" }),
    "steady",
    202,
  );
  const foreignTitle = careerTitle(foreignLead);
  assert.match(foreignTitle.title, /外資|管理職|リーダー|実力/);

  const founder = advance(
    createGame(sampleProfile({ age: 33, savings: 1500, income: 800 }), "steady", 303),
    { id: "startup", venture: "ai", name: "テスト工房" },
  );
  assert.match(careerTitle(founder).title, /起業|代表|経営/);

  const retired = advance(
    createGame(sampleProfile({ age: 64, retirementAge: 65, savings: 6000 }), "steady", 404),
    "focus",
  );
  assert.match(careerTitle(retired).title, /完走|レジェンド|セカンド|自由/);
});

test("careerAchievements tracks unlockable milestones purely from game state and history", () => {
  assert.ok(CAREER_ACHIEVEMENTS.length >= 10);
  const base = createGame(sampleProfile({ income: 600, savings: 300 }), "steady", 505);
  const initial = careerAchievements(base);
  assert.equal(initial.total, CAREER_ACHIEVEMENTS.length);
  assert.equal(initial.unlocked.length, 0);

  const richForeign = {
    ...createGame(
      sampleProfile({ companyType: "foreign", income: 1100, savings: 5500, housing: "own", homeValue: 4000, mortgage: 1000 }),
      "steady",
      606,
    ),
    studyHours: 1200,
    health: 85,
  };
  const progressed = careerAchievements(richForeign);
  const ids = new Set(progressed.unlocked.map((a) => a.id));
  assert.ok(ids.has("income1000"), "1000万プレイヤー unlocked");
  assert.ok(ids.has("foreignChallenge"), "外資系チャレンジャー unlocked");
  assert.ok(ids.has("netWorth5000"), "資産5,000万円突破 unlocked");
  assert.ok(ids.has("homeOwner"), "マイホーム取得 unlocked");
  assert.ok(ids.has("study1000"), "学びの探究者 unlocked");
  assert.ok(ids.has("wellbeing80"), "心身ゆとりマスター unlocked");
});

test("simulateWhatIfRoutes runs deterministic 20-seed Monte Carlo comparison across 4 career routes without mutating game", () => {
  const game = advanceDirection(
    createGame(sampleProfile({ age: 30, income: 650, savings: 600 }), "steady", 707),
    "focus",
  ).game;
  const before = encodeSave(game);

  const result = simulateWhatIfRoutes(game, { runs: 20, years: 10, seedOffset: 0 });
  assert.equal(encodeSave(game), before, "never mutates input game");
  assert.equal(result.runs, 20);
  assert.equal(result.years, 10);
  assert.equal(result.routes.length, 4);

  const ids = result.routes.map((r) => r.id);
  assert.deepEqual(ids, ["stay", "foreign", "large", "startup"]);

  for (const route of result.routes) {
    assert.ok(route.label.length > 0);
    assert.ok(route.completedRuns > 0);
    assert.ok(Number.isFinite(route.medianIncome));
    assert.ok(Number.isFinite(route.medianNetWorth));
    assert.ok(route.p25Income <= route.medianIncome && route.medianIncome <= route.p75Income);
    assert.ok(route.p25NetWorth <= route.medianNetWorth && route.medianNetWorth <= route.p75NetWorth);
    assert.ok(route.mentalLeaveRate >= 0 && route.mentalLeaveRate <= 1);
    assert.ok(route.layoffRate >= 0 && route.layoffRate <= 1);
    assert.ok(route.promotionRate >= 0 && route.promotionRate <= 1);
  }

  // Deterministic for same seedOffset, distinct for different seedOffset
  const same = simulateWhatIfRoutes(game, { runs: 20, years: 10, seedOffset: 0 });
  assert.deepEqual(result, same);
  const shifted = simulateWhatIfRoutes(game, { runs: 20, years: 10, seedOffset: 1 });
  assert.notEqual(
    JSON.stringify(result.routes.map((r) => [r.medianIncome, r.medianNetWorth])),
    JSON.stringify(shifted.routes.map((r) => [r.medianIncome, r.medianNetWorth])),
  );
});

test("randomJapaneseProfile creates valid varied synthetic Japanese careers accepted by createGame", () => {
  const seen = new Set();
  for (let seed = 1; seed <= 25; seed++) {
    const generated = randomJapaneseProfile(seed);
    assert.ok(generated.label.length > 0);
    const game = createGame(generated.profile, "steady", seed);
    assert.ok(game.age >= 22 && game.age <= 48);
    assert.ok(game.income >= 240 && game.income <= 1500);
    seen.add(`${generated.profile.job}:${generated.profile.companyType}:${generated.profile.region}`);
  }
  assert.ok(seen.size >= 8, `expected diverse careers, got ${seen.size}`);
});

test("careerReportCard computes 5 RPG axes, grade, and grounded Japanese comment without mutating game", () => {
  const rich = {
    ...createGame(sampleProfile({ income: 1250, savings: 9500 }), "steady", 808),
    skill: 84,
    health: 76,
    connection: 72,
  };
  const before = encodeSave(rich);
  const report = careerReportCard(rich);
  assert.equal(encodeSave(rich), before);
  assert.equal(report.axes.length, 5);
  assert.deepEqual(report.axes.map((a) => a.key), ["income", "wealth", "skill", "health", "connection"]);
  for (const axis of report.axes) {
    assert.ok(axis.score >= 0 && axis.score <= 100);
    assert.ok(axis.label.length > 0);
  }
  assert.ok(["S", "A", "B", "C"].includes(report.grade));
  assert.equal(report.grade, "S");
  assert.ok(report.comment.length >= 10);

  const struggling = {
    ...createGame(sampleProfile({ income: 320, savings: 80 }), "steady", 909),
    skill: 30,
    health: 28,
    connection: 32,
  };
  const lowReport = careerReportCard(struggling);
  assert.ok(["B", "C"].includes(lowReport.grade));
  assert.ok(lowReport.average < report.average);
});

test("activeCareerQuests generates contextual short-term goals with progress and tracks cleared quests", () => {
  const start = createGame(sampleProfile({ age: 30, income: 650, savings: 400, rank: "staff" }), "steady", 111);
  const q1 = activeCareerQuests(start);
  assert.ok(q1.active.length >= 2 && q1.active.length <= 3);
  for (const quest of q1.active) {
    assert.ok(quest.id && quest.title && quest.detail);
    assert.ok(quest.progress >= 0 && quest.progress <= 100);
  }
  const rich = {
    ...createGame(sampleProfile({ age: 36, income: 1100, savings: 2500, rank: "manager" }), "steady", 222),
    health: 30,
  };
  const q2 = activeCareerQuests(rich);
  assert.ok(q2.active.some((q) => q.id === "recoverHealth"), "low health triggers recovery quest");
  assert.ok(q2.clearedIds.includes("income1000"), "1100万 clears income1000 quest");
  assert.ok(q2.clearedIds.includes("wealth2000"), "2500万 clears wealth2000 quest");
});

test("characterVoiceLine reacts naturally to recent promotions, scouts, layoffs, and health state", () => {
  const base = createGame(sampleProfile({ age: 32, income: 920 }), "steady", 333);
  assert.ok(characterVoiceLine(base).length >= 8);
  const promoted = {
    ...base,
    history: [{ year: 2026, age: 32, income: 1050, savings: 1400, health: 60, choice: "promote", outcome: { promotion: "manager", kind: "success" } }],
  };
  assert.match(characterVoiceLine(promoted), /昇格|責任|気合/);
  const scouted = {
    ...base,
    history: [{ year: 2026, age: 32, income: 920, savings: 1300, health: 60, choice: "focus", incident: { id: "scout", title: "スカウト" } }],
  };
  assert.match(characterVoiceLine(scouted), /スカウト/);
  const lowHealth = { ...base, health: 28 };
  assert.match(characterVoiceLine(lowHealth), /疲|休/);
});
