import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createContext, runInContext } from "node:vm";
import { validateExtractedProfile } from "../public/profile-extraction.js";
import { REGIONS, JOBS } from "../public/engine.js";

const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");

test("money and exactMoney never format negative zero", () => {
  const snippet = app.slice(app.indexOf("const money ="), app.indexOf("const hosted ="));
  const context = createContext({
    nf: new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 0 }),
  });
  runInContext(snippet, context);
  assert.equal(runInContext("money(-3)", context), "0");
  assert.equal(runInContext("money(-4)", context), "0");
  assert.equal(runInContext("money(-10)", context), "-10");
  assert.equal(runInContext("money(10000)", context), "10,000");
  assert.equal(runInContext("exactMoney(-0.4)", context), "0");
  assert.equal(runInContext("exactMoney(-12.6)", context), "-13");
  assert.equal(runInContext("exactMoney(1234.4)", context), "1,234");
});

test("renderStatsPanel uses revealed state (not future game) and prints exact net worth formula", () => {
  const elements = new Map();
  const node = (tag, text = "", className = "") => ({
    tag,
    text,
    className,
    children: [],
    open: false,
    append(...items) {
      this.children.push(...items);
    },
    replaceChildren(...items) {
      this.children = items;
    },
    addEventListener() {},
    all() {
      return this.children.flatMap((c) => (typeof c === "object" && c.all ? [c, ...c.all()] : [c]));
    },
    get textContent() {
      return this.text + this.children.map((c) => (typeof c === "object" ? c.textContent : String(c))).join("");
    },
  });
  const $ = (id) => {
    if (!elements.has(id)) elements.set(id, node("div"));
    return elements.get(id);
  };
  const state = {
    skill: 50, health: 60, connection: 55, freedom: 65,
    cash: 600, investments: 204, homeValue: 3200, mortgage: 2400, debt: 0,
    savings: 1604,
    history: [{ year: 2026 }],
  };
  const previous = {
    skill: 48, health: 60, connection: 55, freedom: 65,
    cash: 500, investments: 200, homeValue: 3200, mortgage: 2450, debt: 0,
    savings: 1450,
  };
  const context = createContext({
    $,
    node,
    nf: new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 0 }),
    exactMoney: (n) => new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 0 }).format(Math.round(n) === 0 ? 0 : Math.round(n)),
    moneyBreakdownOpen: false,
    stat: (label, value, unit = "", delta = "") => node("div", `${label}:${value}${unit}:${delta}`),
    renderCareerOddsPanel: () => node("div", "odds"),
    renderQuestPanel: () => node("div", "quests"),
    // Ensure a diverging future game cannot pollute the revealed breakdown.
    game: { cash: 9999, investments: 9999, homeValue: 9999, mortgage: 0, debt: 0, savings: 29997 },
    state,
    previous,
  });
  const snippet = app.slice(app.indexOf("function renderStatsPanel("), app.indexOf("function svgEl("));
  runInContext(snippet, context);
  runInContext("renderStatsPanel(state, previous)", context);
  const text = $("stats").textContent;
  assert.match(text, /手元の現金:600万円/);
  assert.match(text, /株式・投信:204万円/);
  assert.match(text, /不動産 \/ 住宅ローン:3,200 \/ 2,400万円/);
  assert.match(text, /純資産（合計）:1,604万円:現金＋株式＋不動産−ローン−借入/);
  assert.doesNotMatch(text, /9,999/);
});

test("updateBudget reports homeValue, mortgage, and netWorth for own housing", () => {
  const elements = new Map();
  const $ = (id) => {
    if (!elements.has(id)) elements.set(id, { textContent: "" });
    return elements.get(id);
  };
  const context = createContext({
    $,
    profileLevel: "advanced",
    REGIONS,
    JOBS,
    nf: new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 0 }),
    updateProfileVisibility() {},
    readProfile: () => ({
      age: 35,
      region: "city",
      job: "office",
      income: 520,
      savings: 800,
      stocks: 200,
      housing: "own",
      homeValue: 3200,
      mortgage: 2400,
      monthlyCost: 22,
      rent: 0,
    }),
  });
  runInContext(app.slice(app.indexOf("function updateBudget()"), app.indexOf("for (const [id, occupation]")), context);
  runInContext("updateBudget()", context);
  assert.match($("quick-summary").textContent, /純資産1,600万円/);
  assert.match($("quick-summary").textContent, /金融資産800万＋不動産3,200万−ローン2,400万/);
  assert.match($("budget-summary").textContent, /不動産 3200万円 − 住宅ローン 2400万円 ＝ 純資産 1600万円/);
});

test("validateExtractedProfile accepts 1億 and 1億5000万円 while rejecting unsupported numbers", () => {
  assert.equal(validateExtractedProfile({ fields: { savings: { value: 10000, evidence: "資産は1億です" } } }, "資産は1億です").fields.savings.value, 10000);
  assert.equal(validateExtractedProfile({ fields: { savings: { value: 15000, evidence: "貯金は1億5000万円" } } }, "貯金は1億5000万円").fields.savings.value, 15000);
  assert.equal(validateExtractedProfile({ fields: { savings: { value: 10500, evidence: "金融資産は1億500万くらい" } } }, "金融資産は1億500万くらい").fields.savings.value, 10500);
  assert.throws(() => validateExtractedProfile({ fields: { savings: { value: 10000, evidence: "資産は10000です" } } }, "資産は10000です"), /単位/);
  assert.throws(() => validateExtractedProfile({ fields: { savings: { value: 20000, evidence: "資産は1億です" } } }, "資産は1億です"), /金額と単位/);
});

test("profile form places savings before stocks in advanced section", () => {
  const savingsPos = html.indexOf('name="savings"');
  const stocksPos = html.indexOf('name="stocks"');
  assert.ok(savingsPos > 0 && stocksPos > 0);
  assert.ok(savingsPos < stocksPos, "savings input must appear before stocks input");
});
