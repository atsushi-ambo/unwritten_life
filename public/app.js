import { revealEnabled, revealCount } from "./text-reveal.js";
import { initProfileGuide } from "./profile-guide.js";
import { emptyBook, recordGame, validateBook, bookView, bookBaseline } from "./book.js";
import {
  SCENARIOS,
  JOBS,
  RANKS,
  inCompany,
  REGIONS,
  regionFromMunicipality,
  PRIORITIES,
  CHOICES,
  decisionId,
  choiceForecast,
  payTypeLabel,
  switchPayStatsForAge,
  careerSnapshotOdds,
  compareEmployerTraits,
  japanTakeHomeEstimate,
  japanPensionTakeHome,
  branchReview,
  rewindTo,
  displayIntention,
  displayEpisode,
  availableChoices,
  isRetiredAt,
  createGame,
  advanceDirection,
  previousDirectionStep,
  directionReview,
  optionalProfileInputs,
  PROFILE_DEFAULTS,
  profileInputForLevel,
  residenceName,
  replay,
  compareWorlds,
  simulateWhatIfRoutes,
  eventFor,
  encodeSave,
  decodeSave,
  applyScene,
  recordCareerReflection,
  recordCareerSeen,
  careerSeenUntil,
  directionSpan,
  pendingCareerOffer,
} from "./engine.js";
import {
  VENTURES,
  workContext,
  makeDirectorySearch,
  browserDirectoryText,
  OCCUPATIONS,
  PROFILE_INDUSTRIES,
  CAREER_STATES,
  careerMap,
  careerMilestones,
  careerRecord,
  careerRecordText,
  discoveredCompanies,
  COMPANY_DISCOVERY_NOTE,
  lifeStory,
  lifeChartSeries,
  activeCareerQuests,
  careerAchievements,
  careerReportCard,
  careerTitle,
  characterVoiceLine,
  japanIncomeBracket,
  japanAgeBenchmarks,
  japanAverageIncomeCurve,
  randomJapaneseProfile,
  shareCardContent,
  wrapCardText,
  peakRankLabel,
  yearSpan,
  deathHeadline,
} from "./careers.js";
import {
  ERAS,
  worldAt,
  worldEnabled,
  TONES,
  opportunityAt,
  KNOWLEDGE,
  KNOWLEDGE_REVISION,
  knowledgeFor,
  loadKnowledge,
} from "./world.js";
import { storyRequest } from "./story.js";
let knowledgeCatalog = KNOWLEDGE;
let lastJourney = null;
let timelineShown = 0, timelinePaused = false, timelineTimer;
let profileLevel = "quick";
const $ = (id) => document.getElementById(id),
  saveKey = "unwritten-life:v2",
  nf = new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 0 });
const money = (n) => {
  const v = Math.round(n / 10) * 10;
  return nf.format(v === 0 ? 0 : v);
};
const exactMoney = (n) => {
  const v = Math.round(n);
  return nf.format(v === 0 ? 0 : v);
};
const hosted = document.documentElement.dataset.edition === "mobile-cloud";
let game = null,
  remember = false,
  savedGame = null,
  corruptSave = null,
  pendingImportedGame = null,
  saveImportRevision = 0,
  noticeTimer,
  companySources = [],
  apiToken = "",
  aiState = null,
  serverStale = false,
  aiTesting = false,
  generating = false,
  revision = 0,
  customCost = false,
  regionRevealed = false,
  moneyBreakdownOpen = false,
  manualRegion = false,
  careerMode = "switch",
  careerSources = [],
  careerResearchRevision = 0,
  companyResearchRevision = 0,
  companyURLResearchRevision = 0,
  modelListRevision = 0;
let generationStarted = 0,
  generationTimer;
let careerDraft = null,
  careerGenerating = false,
  careerError = "",
  generationError = "",
  cloudConsented = false,
  pendingStart = null;
const bookKey = "unwritten-life:book:v1";
let book = emptyBook(), savedBook = emptyBook(), bookLoaded = false, bookSeen = new Set();
function loadBook() {
  if (bookLoaded) return;
  bookLoaded = true;
  try {
    const saved = validateBook(JSON.parse(localStorage.getItem(bookKey) || "null"));
    savedBook = saved;
    book = validateBook(Object.fromEntries(Object.keys(saved).map((key) => [key, [...saved[key], ...book[key]]])));
  } catch { /* Keep the in-memory discoveries. */ }
}
function updateBook() {
  if (remember) loadBook();
  const before = JSON.stringify(book);
  const options = { end: timelineShown, includeCurrent: !timelineRevealing() };
  const result = recordGame(book, game, bookSeen, options);
  if (remember) savedBook = recordGame(savedBook, game, bookSeen, options).book;
  book = result.book;
  bookSeen = result.baseline;
  if (before !== JSON.stringify(book)) {
    $("book-notice").textContent = "図鑑に追加";
    clearTimeout(window.bookNoticeTimer);
    window.bookNoticeTimer = setTimeout(() => { $("book-notice").textContent = ""; }, 3000);
  }
  if (remember) try { localStorage.setItem(bookKey, JSON.stringify(savedBook)); } catch { toast("図鑑を保存できませんでした。"); }
}
function renderBook() {
  const view = bookView(book), content = $("book-content");
  content.replaceChildren(node("p", view.note, "field-note"));
  for (const [key, title] of [["companies", "会社"], ["choices", "方法と道"], ["incidents", "できごと"]]) {
    const shelf = view[key], section = node("section"), list = node("ul");
    section.append(node("h3", `${title}（${key === "companies" ? shelf.total : book[key].length + " / " + shelf.total}）`));
    for (const item of shelf.items) list.append(node("li", item));
    if (!shelf.items.length) list.append(node("li", "？？？"));
    section.append(list); content.append(section);
  }
}
$("book-button").addEventListener("click", () => { renderBook(); $("book-dialog").showModal(); });
$("book-export").addEventListener("click", () => downloadSave(JSON.stringify(book, null, 2), "unwritten-life-book.json"));
$("book-delete").addEventListener("click", () => $("book-delete-dialog").showModal());
$("book-delete-confirm").addEventListener("click", () => {
  try {
    localStorage.removeItem(bookKey);
    localStorage.removeItem("unwritten-life:book-cleared:v1");
    book = emptyBook(); savedBook = emptyBook(); bookLoaded = true; renderBook(); $("book-delete-dialog").close(); toast("図鑑を削除しました。"); }
  catch { toast("図鑑を削除できませんでした。"); }
});
const aiSettingsKey = "unwritten-life:ai";
const generationTimes = new Map();
const connectionKey = (state) =>
  JSON.stringify([state?.provider, state?.baseURL, state?.model]);
function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (className) el.className = className;
  return el;
}
function toast(text) {
  $("notice").textContent = text;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    $("notice").textContent = "";
  }, 5500);
}
const staleNotice = "アプリが更新されています。ターミナルでサーバーを止めて start.command（npm run play）で起動し直してください。";
async function status() {
  const res = await fetch("/api/status");
  if (!res.ok)
    throw new Error(
      hosted
        ? "AIサーバーに接続できません。少し待って再読み込みしてください。"
        : "ローカルサーバーに接続できません。アプリを起動して再読み込みしてください。",
    );
  const data = await res.json();
  apiToken = data.token;
  aiState = data.ai;
  serverStale = !hosted && (data.stale === true || !data.serverRevision);
  $("server-update-notice").hidden = !serverStale;
  $("server-update-notice").textContent = serverStale ? staleNotice : "";
  renderAI();
  return data;
}
async function api(path, body, {signal} = {}) {
  if (!apiToken) await status();
  if (!hosted && serverStale) throw new Error(staleNotice);
  if (hosted && path !== "/api/scene")
    throw new Error("このスマホ版では接続設定と企業ページの取得は使えません。");
  const res = await fetch(path, {
    signal,
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Unwritten-Token": apiToken,
    },
    body: JSON.stringify(
      hosted ? { ...body, requestId: crypto.randomUUID() } : body,
    ),
  });
  let data;
  try {
    data = await res.json();
  } catch {
    throw new Error("アプリを再読み込みし、もう一度お試しください。");
  }
  if (!res.ok) throw new Error(data.error ?? "処理に失敗しました。");
  return data;
}
function readStoredGame() {
  let raw = null;
  corruptSave = null;
  $("corrupt-save-banner").hidden = true;
  try {
    raw = localStorage.getItem(saveKey);
    savedGame = raw ? decodeSave(raw) : null;
    $("resume-banner").hidden = !savedGame;
  } catch {
    savedGame = null;
    corruptSave = raw;
    $("resume-banner").hidden = true;
    $("corrupt-save-banner").hidden = !corruptSave;
    toast("保存データを読めませんでした。元データは保持しています。");
  }
  try {
    $("legacy-banner").hidden = !localStorage.getItem("unwritten-life:v1");
  } catch {
    $("legacy-banner").hidden = true;
  }
}
function removeSave() {
  try {
    localStorage.removeItem(saveKey);
    localStorage.removeItem("unwritten-life:v1");
    savedGame = null;
    corruptSave = null;
    remember = false;
    $("remember").checked = false;
    $("resume-banner").hidden = true;
    $("legacy-banner").hidden = true;
    $("corrupt-save-banner").hidden = true;
    if (game) persist();
    toast("この端末の保存を削除しました。");
  } catch {
    toast("削除できませんでした。ブラウザのサイトデータをご確認ください。");
  }
}
function persist() {
  $("game-delete-save").hidden = !remember;
  if (!remember) {
    $("save-status").textContent = "保存オフ · 閉じると消えます";
    return;
  }
  try {
    localStorage.setItem(saveKey, encodeSave(game));
    savedGame = game;
    $("save-status").textContent = "✓ この端末に保存しました";
  } catch {
    $("save-status").textContent = "保存できませんでした";
    toast("保存できません。空き容量やブラウザの設定をご確認ください。");
  }
}
function readProfile() {
  const raw = profileInputForLevel(
    Object.fromEntries(new FormData($("profile-form"))),
    profileLevel,
    { band: $("quick-age-band").value, region: $("quick-region").value },
  );
  const p = optionalProfileInputs(
    raw,
    profileLevel === "quick"
      ? PROFILE_DEFAULTS
      : { ...PROFILE_DEFAULTS, ...regionCosts(raw.region, raw.household) },
  );
  const summary = $("company-summary").value.trim();
  p.companyFacts =
    profileLevel !== "quick" && p.company && summary
      ? {
          summary,
          sector: $("company-sector").value,
          confirmed: $("company-confirmed").checked,
          sources: companySources,
        }
      : null;
  return p;
}
function showGame(focus = false, fresh = false) {
  if (serverStale) { toast(staleNotice); return; }
  if (!aiReady()) {
    if (hosted) {
      toast("OpenAIの接続準備ができていません。少し待って再読み込みしてください。");
      return;
    }
    const next = game;
    pendingStart = () => {
      game = next;
      showGame(focus, fresh);
    };
    void openAISettings(true);
    return;
  }
  generationError = "";
  bookSeen = fresh ? new Set() : bookBaseline(game);
  lastJourney = null;
  revision++;
  resetTimeline();
  $("setup").hidden = true;
  $("game").hidden = false;
  renderGame();
  if (focus) {
    if (game.history.length) ($("direction-review").hidden ? $("event-card") : $("direction-review")).scrollIntoView({ block: "start", behavior: "instant" });
    else window.scrollTo({ top: 0, behavior: "instant" });
    $("chapter-title").focus({ preventScroll: true });
  }
  void maybeGenerateScene();
}
function stat(label, value, unit, delta, metric) {
  const el = node("div", undefined, "stat"),
    line = node("div", undefined, "stat-line"),
    amount = node("span", value, "stat-value");
  amount.append(node("small", unit));
  line.append(node("span", label, "stat-name"), amount);
  el.append(line);
  if (metric !== undefined) {
    el.dataset.tier = metric >= 65 ? "high" : metric >= 30 ? "mid" : "low";
    const bar = node("progress");
    bar.max = 100;
    bar.value = metric;
    bar.setAttribute("aria-label", label);
    el.append(bar);
    if (metric < 30) {
      el.classList.add(metric < 10 ? "stat-critical" : "stat-warning");
      el.append(node("p", `⚠ ${label === "心と体のゆとり" ? "ゆとりが少ない。休養を選ぶと回復します" : `${label}が少なくなっています`}`, "stat-warning-note"));
    }
  }
  if (delta) el.append(node("div", delta, "stat-delta"));
  return el;
}
function renderCareerMap(container, state = game) {
  const tiles = careerMap(state);
  container.replaceChildren(
    node("h3", "キャリアマップ"),
    node("p", `過ごした${tiles.length}年 · 1マスが1年`, "field-note"),
  );
  if (!tiles.length) {
    container.append(node("p", "最初の一年から、道が続きます。", "field-note"));
    return;
  }
  const grid = node("ol", undefined, "career-map-grid");
  grid.setAttribute("aria-label", "一年ごとのキャリアの歩み");
  const detail = node("p", "マスをタップすると、その年のキャリアを読めます。", "career-map-detail field-note");
  detail.setAttribute("role", "status");
  for (const tile of tiles) {
    const cell = node("li", undefined, `career-tile state-${tile.state}`);
    const icon = node("span", tile.icon);
    icon.setAttribute("role", "img");
    icon.setAttribute("aria-label", `${tile.year}年・${tile.age}歳：${tile.label}。選択：${tile.choice}`);
    const button = node("button", undefined, "career-tile-button");
    button.type = "button";
    button.setAttribute("aria-label", icon.getAttribute("aria-label"));
    button.setAttribute("aria-pressed", "false");
    const select = () => {
      for (const sibling of grid.querySelectorAll("button")) sibling.setAttribute("aria-pressed", "false");
      button.setAttribute("aria-pressed", "true");
      detail.textContent = icon.getAttribute("aria-label");
    };
    button.addEventListener("click", select);
    button.addEventListener("focus", select);
    button.append(icon);
    cell.append(button);
    if (tile.age % 10 === 0) {
      const age = node("small", `${tile.age}歳`, "map-age");
      age.setAttribute("aria-hidden", "true");
      cell.append(age);
    }
    grid.append(cell);
  }
  const legend = node("ul", undefined, "career-map-legend");
  for (const [key, state] of Object.entries(CAREER_STATES)) {
    const item = node("li");
    const icon = node("span", state.icon, `state-${key}`);
    icon.setAttribute("aria-hidden", "true");
    item.append(icon, document.createTextNode(state.label));
    legend.append(item);
  }
  container.append(grid, detail, legend);
}
function renderLifeStory() {
  const story = lifeStory(game, RANKS);
  const section = node("section", undefined, "life-story");
  const title = node("h3", "わたしの履歴書");
  title.id = "life-story-title";
  section.setAttribute("aria-labelledby", title.id);
  section.append(title, node("p", story.headline, "life-story-headline"));
  const s = story.stats,
    tiles = node("dl", undefined, "life-story-stats");
  for (const [label, value, note] of [
    ["年収", `${money(s.startIncome)}→${money(s.peakIncome)}万円`, "はじめ → ピーク"],
    ["純資産", `${money(s.startNetWorth)}→${money(s.endNetWorth)}万円`, "はじめ → おわり"],
    ["いちばん上の役職", peakRankLabel(s.peakRank, RANKS), ""],
    ["転職", `${s.moves}回`, `勤めた会社 ${s.employers}社`],
    ["家族", s.partner ? "パートナーあり" : "パートナーなし", `子ども ${s.children}人`],
    ["住まい", s.housing === "own" ? "持ち家" : "賃貸", ""],
    ["学びの時間", `${nf.format(s.studyHours)}時間`, ""],
    ["思いがけない出来事", `つらい ${s.hardships} · うれしい ${s.luck}`, ""],
  ]) {
    const tile = node("div");
    tile.append(node("dt", label), node("dd", value));
    if (note) tile.append(node("small", note));
    tiles.append(tile);
  }
  section.append(tiles);
  const icons = { work: "■", rise: "▲", luck: "★", hardship: "●", family: "♡", life: "⌂", end: "○" };
  for (const chapter of story.chapters) {
    const box = node("section", undefined, "life-story-chapter");
    box.append(node("h4", chapter.label));
    const list = node("ul");
    for (const e of chapter.events) {
      const item = node("li", undefined, `event-${e.kind}`);
      const icon = node("span", icons[e.kind], "life-story-icon");
      icon.setAttribute("aria-hidden", "true");
      item.append(icon, node("small", `${e.year}年・${e.age}歳`), node("span", e.text));
      list.append(item);
    }
    box.append(list);
    section.append(box);
  }
  if (!story.chapters.length)
    section.append(node("p", "大きな転機のない、穏やかな歩みでした。", "field-note"));
  return section;
}
function renderShareCard() {
  const section = node("section");
  const save = node("button", "カードを画像で保存", "button");
  save.type = "button";
  save.id = "save-timeline-card";
  const share = node("button", "カードを共有", "button");
  share.type = "button";
  const status = node("p", "", "field-note");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const story = lifeStory(game, RANKS);
  // Career-end titles may contain an employer name; reconstruct those headlines.
  const end = game.history.at(-1)?.careerEnd;
  const titles = { leaveBusiness: "事業を離れ、仕事に区切りをつけた", stepDown: `${peakRankLabel(game.position?.rank, RANKS)}を退任し、仕事に区切りをつけた`, early: "早めに仕事から離れ、次の暮らしへ進んだ", retire: "定年を迎え、仕事から退いた" };
  const headline = end ? `${game.age}歳、${titles[end.reason] ?? "仕事に区切りをつけた"}。` : story.headline;
  const data = shareCardContent(story, peakRankLabel(story.stats.peakRank, RANKS), headline);
  const summary = node("p", `画像の説明：Unwritten Life。${data.headline} 年収 ${data.income}、純資産 ${data.netWorth}、いちばん上の役職 ${data.rank}、転職 ${data.moves}。${data.points.join("、")}。ゲーム内の架空の経歴です。`, "field-note");
  const filename = "unwritten-life-card.png";
  const makeBlob = () => new Promise((resolve, reject) => {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 1200; canvas.height = 630;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#243f35"; ctx.fillRect(0, 0, 1200, 630);
      ctx.fillStyle = "#e4d8ad"; ctx.font = "bold 25px system-ui, sans-serif"; ctx.fillText("UNWRITTEN LIFE", 60, 55);
      const draw = (text, x, y, width, size, lines = 1, color = "#fffef9") => {
        ctx.font = `bold ${size}px system-ui, sans-serif`; ctx.fillStyle = color;
        wrapCardText(text, width, lines, (s) => ctx.measureText(s).width).forEach((line, i) => { ctx.fillText(line, x, y + i * (size + 8)); });
      };
      draw(data.headline, 60, 110, 1080, 36, 2);
      draw("年収（はじめ → ピーク）", 60, 225, 500, 21, 1, "#e4d8ad");
      draw(data.income, 60, 270, 500, 30);
      draw("純資産（はじめ → おわり）", 620, 225, 520, 21, 1, "#e4d8ad");
      draw(data.netWorth, 620, 270, 520, 30);
      draw("いちばん上の役職", 60, 325, 500, 21, 1, "#e4d8ad");
      draw(data.rank, 60, 365, 500, 27, 2);
      draw(`転職 ${data.moves}`, 620, 345, 520, 27);
      draw("人生の転機", 60, 445, 1080, 21, 1, "#e4d8ad");
      data.points.forEach((point, i) => { draw(point, 60, 485 + i * 32, 1080, 21); });
      draw("ゲーム内の架空の経歴です。", 60, 600, 1080, 18, 1, "#dcded2");
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("PNG")), "image/png");
    } catch (error) { reject(error); }
  });
  const download = (blob) => {
    const url = URL.createObjectURL(blob), link = document.createElement("a");
    link.href = url; link.download = filename; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  save.addEventListener("click", async () => {
    status.textContent = "画像を作成しています。";
    try { download(await makeBlob()); status.textContent = "ダウンロードを開始しました。"; }
    catch { status.textContent = "画像を作成できませんでした。"; }
  });
  share.hidden = true;
  if (typeof navigator.share === "function" && typeof navigator.canShare === "function" && typeof File !== "undefined") {
    try { share.hidden = !navigator.canShare({ files: [new File([], filename, { type: "image/png" })] }); } catch { /* unsupported */ }
  }
  // Safari needs the click's user activation for navigator.share, so the PNG is
  // prepared ahead of time and the click only awaits an already settled promise.
  let ready = null;
  if (!share.hidden) { ready = makeBlob(); ready.catch(() => { ready = null; }); }
  share.addEventListener("click", async () => {
    status.textContent = "画像を作成しています。";
    try {
      const blob = await (ready ?? makeBlob());
      try { await navigator.share({ files: [new File([blob], filename, { type: "image/png" })] }); status.textContent = "共有画面を開きました。"; }
      catch { download(blob); status.textContent = "ダウンロードを開始しました。"; }
    } catch { status.textContent = "画像を作成できませんでした。"; }
  });
  section.append(save, share, status, summary, node("p", "会社名や名前、AIが生成した場面の文章は含まれません。画像は端末内で作成します。", "field-note"));
  return section;
}
function renderLifeChart(state) {
  const box = node("section", undefined, "life-chart");
  if (typeof document?.createElementNS !== "function" || typeof lifeChartSeries !== "function") return box;
  const s = lifeChartSeries(state);
  if (s.points.length < 2) return box;
  box.append(
    node("h4", "年収と純資産の推移"),
    node("p", `ピーク年収 約${nf.format(s.peakIncome)}万円（${s.peakIncomeAge}歳） · ${state.ended ? "最終純資産" : "現在純資産"} 約${nf.format(s.finalSavings)}万円`, "life-chart-summary"),
  );
  const w = 420, h = 148, padL = 14, padR = 14, padT = 16, padB = 24;
  const plotW = w - padL - padR, plotH = h - padT - padB;
  const svg = svgEl("svg", {
    class: "life-chart-svg",
    viewBox: `0 0 ${w} ${h}`,
    role: "img",
    "aria-label": `年齢${s.points[0].age}歳から${s.points.at(-1).age}歳までの年収と純資産の推移グラフ`,
  });
  // Background & horizontal pixel gridlines
  svg.append(svgEl("rect", { x: 0, y: 0, width: w, height: h, fill: "#fffbed" }));
  for (let k = 0; k <= 3; k++) {
    const gy = padT + (plotH * k) / 3;
    svg.append(svgEl("line", { x1: padL, y1: gy, x2: w - padR, y2: gy, stroke: "#dcded2", "stroke-dasharray": "3 3" }));
  }
  const benchmarkCurve = typeof japanAverageIncomeCurve === "function"
    ? japanAverageIncomeCurve(s.points.map((p) => p.age), state.profile?.gender)
    : [];
  const incomeCeiling = Math.max(100, s.maxIncome, ...benchmarkCurve);
  const xAt = (idx) => padL + (plotW * idx) / (s.points.length - 1);
  const yInc = (v) => padT + plotH - (Math.max(0, v) / incomeCeiling) * plotH;
  const savLo = Math.min(0, s.minSavings), savHi = Math.max(100, s.maxSavings, savLo + 100);
  const ySav = (v) => padT + plotH - ((v - savLo) / (savHi - savLo)) * plotH;
  // Net worth area + line (terracotta)
  const savPts = s.points.map((p, i) => `${xAt(i).toFixed(1)},${ySav(p.savings).toFixed(1)}`);
  const baseY = ySav(Math.max(0, savLo)).toFixed(1);
  svg.append(
    svgEl("polygon", {
      points: `${xAt(0).toFixed(1)},${baseY} ${savPts.join(" ")} ${xAt(s.points.length - 1).toFixed(1)},${baseY}`,
      fill: "#bd6f4b26",
    }),
    svgEl("polyline", { points: savPts.join(" "), fill: "none", stroke: "#bd6f4b", "stroke-width": 2.5 }),
  );
  // National average salary benchmark line (NTA Reiwa 6)
  if (benchmarkCurve.length === s.points.length) {
    const bmPts = benchmarkCurve.map((v, i) => `${xAt(i).toFixed(1)},${yInc(v).toFixed(1)}`);
    svg.append(svgEl("polyline", {
      points: bmPts.join(" "),
      fill: "none",
      stroke: "#7d8c82",
      "stroke-width": 1.5,
      "stroke-dasharray": "4 3",
    }));
  }
  // Income line (forest green)
  const incPts = s.points.map((p, i) => `${xAt(i).toFixed(1)},${yInc(p.income).toFixed(1)}`);
  svg.append(svgEl("polyline", { points: incPts.join(" "), fill: "none", stroke: "#2e6f4e", "stroke-width": 2.5 }));
  // Turning-point markers on the income line
  const eventColor = { promotion: "#2e6f4e", switch: "#3c6e8f", startup: "#c28b2c", hardship: "#b33c2a" };
  for (let i = 0; i < s.points.length; i++) {
    const p = s.points[i];
    if (!p.event) continue;
    svg.append(svgEl("rect", {
      x: (xAt(i) - 3).toFixed(1), y: (yInc(p.income) - 3).toFixed(1),
      width: 6, height: 6, fill: eventColor[p.event] ?? "#203b43", stroke: "#fffbed", "stroke-width": 1,
    }));
  }
  // Age axis labels (start, mid if distinct, end)
  const mid = Math.floor((s.points.length - 1) / 2);
  const ticks = [0];
  if (mid > 0 && mid < s.points.length - 1 && s.points[mid].age !== s.points[0].age && s.points[mid].age !== s.points.at(-1).age)
    ticks.push(mid);
  ticks.push(s.points.length - 1);
  for (const idx of new Set(ticks)) {
    const txt = svgEl("text", {
      x: xAt(idx).toFixed(1), y: h - 6,
      "text-anchor": idx === 0 ? "start" : idx === s.points.length - 1 ? "end" : "middle",
      fill: "#59665f", "font-size": 10, "font-family": "Menlo, Consolas, sans-serif",
    });
    txt.textContent = `${s.points[idx].age}歳`;
    svg.append(txt);
  }
  const legend = node("div", undefined, "life-chart-legend");
  legend.append(
    node("span", "━ 年収", "legend-income"),
    node("span", "━ 純資産", "legend-savings"),
    ...(benchmarkCurve.length ? [node("span", "┄ 同世代平均（国税庁R6）", "legend-benchmark")] : []),
    node("span", "■ 転機（昇進・転職・起業・休職等）", "legend-event"),
  );
  box.append(svg, legend);
  return box;
}
function renderCareerResume() {
  const record = careerRecord(game);
  const card = node("section", undefined, "career-resume");
  card.id = "ending-resume";
  card.setAttribute("aria-labelledby", "resume-title");
  const title = node("h3", "勤務先と役割");
  title.id = "resume-title";
  card.append(renderLifeStory(), ...(typeof renderCareerReportCard === "function" ? [renderCareerReportCard(game)] : []), ...(typeof renderAchievementsPanel === "function" ? [renderAchievementsPanel(game)] : []), renderLifeChart(game), renderShareCard(), title, node("p", `${game.profile.age}歳から${game.age}歳まで・${game.decisions.length}年間。ゲーム内の架空の経歴で、実際の職務経歴を証明するものではありません。`, "resume-period"));
  const timeline = node("ol", undefined, "resume-timeline");
  for (const t of record.tenures) {
    const row = node("li");
    row.append(node("small", `${yearSpan(t.from, t.to)} · ${t.years}年`), node("b", t.employer));
    if (t.role)
      row.append(
        node(
          "span",
          [JOBS[t.role]?.label ?? t.role, t.rank && t.rank !== "unspecified" ? RANKS[t.rank].label : "", t.unit ?? ""]
            .filter(Boolean)
            .join(" · "),
        ),
      );
    timeline.append(row);
  }
  const totals = node("dl", undefined, "resume-totals");
  for (const [key, years] of Object.entries(record.yearsByState)) {
    const row = node("div");
    row.append(node("dt", CAREER_STATES[key].label), node("dd", `${years}年`));
    totals.append(row);
  }
  const discoveries = node("section", undefined, "resume-discoveries");
  discoveries.append(node("h4", "この人生で出会った会社"), node("p", COMPANY_DISCOVERY_NOTE, "field-note"));
  const companies = discoveredCompanies(game);
  if (companies.length) {
    const list = node("ul", undefined, "resume-discovery-list");
    for (const company of companies) {
      const row = node("li");
      row.append(node("b", `${company.name}${company.fictional ? "（架空）" : ""}`));
      if (company.proposal) row.append(node("small", company.proposal));
      list.append(row);
    }
    discoveries.append(list);
  } else discoveries.append(node("p", "転職先の候補は挙がりませんでした。", "field-note"));
  card.append(timeline, discoveries, node("h4", "一年の主な活動"),
    node("p", "各年を主な活動で分類しています。学びや休養の年も、勤務先との在籍期間には含まれます。", "field-note"),
    totals);
  const map = node("section", undefined, "career-map ending-map");
  map.id = "ending-map";
  map.setAttribute("aria-label", "生涯のキャリアマップ");
  renderCareerMap(map);
  const reflections = node("section", undefined, "career-reflections");
  reflections.append(node("h4", "節目の一行"));
  for (const r of record.reflections) {
    const line = node("blockquote");
    line.append(node("p", r.text), node("small", `${r.year}年・${r.age}歳${r.id === "retirement" ? "・退職の節目" : ""}`));
    reflections.append(line);
  }
  if (!record.reflections.length) reflections.append(node("p", "一行の記録はありません。", "field-note"));
  const copy = node("button", "テキストをコピー", "button primary");
  copy.type = "button";
  copy.id = "copy-resume";
  const status = node("p", "", "field-note");
  status.id = "resume-copy-status";
  status.setAttribute("role", "status");
  const fallback = node("textarea");
  fallback.id = "resume-copy-fallback";
  fallback.readOnly = true;
  fallback.hidden = true;
  fallback.rows = 8;
  fallback.setAttribute("aria-label", "コピー用の職務経歴書テキスト");
  const text = careerRecordText(game, JOBS, RANKS);
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(text);
      fallback.hidden = true;
      status.textContent = "コピーしました。";
    } catch {
      fallback.hidden = false;
      fallback.value = text;
      fallback.focus();
      fallback.select();
      fallback.setSelectionRange(0, text.length);
      status.textContent = "コピーできませんでした。下のテキストを選択してコピーできます。";
    }
  });
  const branches = node("section");
  branches.id = "ending-branches";
  branches.append(node("h4", "人生の分岐点"));
  const points = branchReview(game);
  if (!points.length) branches.append(node("p", "振り返れる成功率の記録はありません。", "field-note"));
  for (const point of points) {
    const item = node("section");
    item.append(node("h5", `${point.age}歳・${point.label}`),
      node("p", `当時の成功率 ${(point.chance * 100).toFixed(1)}% · 結果 ${point.success ? "成功" : "不成立"}`));
    if (point.alternatives.length) {
      item.append(node("p", "その年に提示されていた選択肢の初年度の成功率"));
      if (point.selectedForecast) item.append(node("p", `選んだ行動：${point.selectedForecast.successText}`));
      for (const alt of point.alternatives) item.append(node("p", `${alt.label}：${alt.forecast?.successText ?? "条件が確定していないか、実行できないため計算できません"}`));
    }
    if (point.comparison) {
      const c = point.comparison;
      item.append(node("p", c.score < 50 ? `「${c.label}」との比較：大差なし（差はいずれも50万円未満）` : `比較する別の選択肢：${c.label}`),
        node("p", `実際に選んだ行動：5年後の純資産 ${money(c.actual.savings)}万円・年収 ${money(c.actual.income)}万円`),
        node("p", `別の選択肢：5年後の純資産 ${money(c.alternative.savings)}万円・年収 ${money(c.alternative.income)}万円`));
    } else item.append(node("p", "5年後の比較を計算できませんでした。"));
    const retry = node("button", "この年から別の選択で再挑戦");
    retry.type = "button";
    retry.addEventListener("click", () => confirmRewind(point.step));
    item.append(retry);
    branches.append(item);
  }
  branches.append(node("p", "推定。同じ運命で、その後5年を中立に過ごした場合の比較。実際の人生はこうならない。選択した年を含む5年間を計算し、以後は休む行動で継続します。", "field-note"));
  const years = node("section");
  years.append(node("h4", "年齢を選んでやり直す"));
  game.decisions.forEach((_, step) => {
    const button = node("button", `${game.history[step]?.age ?? game.profile.age + step}歳からやり直す`);
    button.type = "button";
    button.addEventListener("click", () => confirmRewind(step));
    years.append(button);
  });
  card.append(map, branches, years, reflections, copy, status, fallback);
  return card;
}
function confirmRewind(step) {
  const dialog = node("dialog");
  dialog.setAttribute("aria-label", "やり直しの確認");
  dialog.append(node("h3", "この年からやり直しますか？"),
    node("p", "この年以降の選択と場面は消えます。端末への保存を有効にしている場合、その保存もやり直し後の状態に置き換わります。いまの結末を残すには、先にセーブを書き出してください。"));
  const save = node("button", "いまの結末を保存"), cancel = node("button", "キャンセル"), retry = node("button", "やり直す");
  for (const button of [save, cancel, retry]) button.type = "button";
  save.addEventListener("click", () => exportSave(game));
  cancel.addEventListener("click", () => dialog.close());
  retry.addEventListener("click", () => {
    try {
      game = rewindTo(game, step);
      lastJourney = null;
      revision++;
      clearTimeout(timelineTimer);
      resetTimeline();
      dialog.close();
      renderGame();
      moveToStory();
    } catch (error) { toast(error.message); }
  });
  dialog.addEventListener("close", () => dialog.remove());
  dialog.append(save, cancel, retry);
  document.body.append(dialog);
  dialog.showModal();
}
function moveToStory() {
  if (window.matchMedia("(max-width: 640px)").matches)
    $("event-card").scrollIntoView({ block: "start", behavior: "instant" });
  $("chapter-title").focus({ preventScroll: true });
}
function commitChoice(decision) {
  if (generating || timelineRevealing()) return;
  try {
    const journey = advanceDirection(game, decision);
    game = journey.game;
    lastJourney = journey;
    revision++;
    timelinePaused = false;
    timelineFollowing = true;
    foldEarlierYears();
    renderGame();
    scrollTimelineTo($("timeline"), true);
    scheduleYear();
    void maybeGenerateScene();
  } catch (error) {
    toast(error.message);
  }
}
function selectCommand(event) {
  const button = event.target.closest(".choice");
  if (!button || button.disabled) return;
  for (const command of $("choices").querySelectorAll("button"))
    command.dataset.active = String(command === button);
}
function appendCareerOfferCommand(choices) {
  const offer = pendingCareerOffer(game);
  if (!offer) return;
  const currentRevision = revision,
    scout = offer.id === "scout",
    button = node("button", undefined, "choice choice-offer"),
    copy = node("span");
  button.type = "button";
  button.dataset.offer = offer.id;
  button.disabled = generating;
  copy.append(
    node("small", "届いた話", "choice-offer-label"),
    node("b", scout ? "スカウトの話を聞く" : "打診を受ける"),
    node("small", scout
      ? "企業と役割を比べる。閉じると、元の4択に戻れます。"
      : `${RANKS[offer.targetRank].label}への打診。この年に受けると昇格します。`),
  );
  const cursor = node("span", "▶", "command-cursor"),
    symbol = node("span", "✉", "choice-symbol");
  cursor.setAttribute("aria-hidden", "true");
  symbol.setAttribute("aria-hidden", "true");
  button.append(cursor, symbol, copy);
  button.addEventListener("click", () => {
    if (!button.isConnected || revision !== currentRevision || generating ||
      timelineRevealing() || pendingCareerOffer(game) !== offer) return;
    if (scout) openCareer("switch");
    else commitChoice({ id: "promote", track: RANKS[offer.targetRank].track, intent: "昇進の打診を受ける" });
  });
  choices.append(button);
}
// Safari does not always focus buttons after a tap. Track the pointer as well
// as keyboard focus so the cursor still marks the chosen command.
$("choices").addEventListener("pointerdown", selectCommand);
$("choices").addEventListener("focusin", selectCommand);
$("choices").addEventListener("keydown", (event) => {
  if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
  const buttons = [...$("choices").querySelectorAll("button:not(:disabled)")];
  const index = buttons.indexOf(document.activeElement);
  if (index < 0 || event.altKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  const next = event.key === "Home" ? 0
    : event.key === "End" ? buttons.length - 1
      : (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
  buttons[next].focus();
});
function appendBudget(parent, h, collapsed = false) {
  if (!h.budget) return;
  const box = node(collapsed ? "details" : "div", undefined, "budget-window"),
    signed = (value) => {
      const rounded = Math.round(value) || 0;
      return `${rounded === 0 ? "±" : rounded > 0 ? "+" : "−"}${nf.format(Math.abs(rounded))}`;
    };
  box.append(
    node(
      collapsed ? "summary" : "p",
      "家計の内訳（現金・万円）",
      "budget-title",
    ),
  );
  const list = node("dl", undefined, "budget-list");
  for (const [key, label] of [
    ["income", "労働収入（手取り）"],
    ["partnerIncome", "パートナー収入（手取り）"],
    ["pension", "年金等（手取り）"],
    ["sicknessAllowance", "傷病手当金（給与の約2/3、最長1年6か月）"],
    ["living", "生活費・子育て等"],
    ["lifestyle", "収入に合わせて増えた生活費"],
    ["housing", "住居費・購入費（ローン除く）"],
    ["loanInterest", "ローン利息"],
    ["loanPrincipal", "ローン元金（繰り上げ含む）"],
    ["investment", "株式等の購入・売却"],
    ["other", "行動・事業費等と臨時収入"],
    ["borrowing", "不足分の借入"],
    ["debtRepayment", "借入の返済"],
    ["net", "現金の増減"],
  ]) {
    if (!h.budget[key] && key !== "net") continue;
    const row = node("div", undefined, key === "net" ? "budget-net" : "");
    row.append(node("dt", label), node("dd", signed(h.budget[key])));
    list.append(row);
  }
  box.append(
    list,
    node(
      "p",
      "表示は四捨五入。評価損益と借入利息は現金の増減に含みません。",
      "field-note",
    ),
  );
  if (h.investmentGain || h.propertyGain)
    box.append(
      node(
        "p",
        `評価損益：株式等 ${signed(h.investmentGain)}万円 / 住宅 ${signed(h.propertyGain)}万円`,
        "field-note",
      ),
    );
  if (h.debtInterest)
    box.append(
      node("p", `借入利息（残高へ加算）：${signed(-h.debtInterest)}万円`, "field-note"),
    );
  if (h.prepayment !== undefined)
    box.append(
      node(
        "p",
        `元金返済のうち繰り上げ ${nf.format(Math.round(h.prepayment))}万円`,
        "field-note",
      ),
    );
  parent.append(box);
}
function incidentNote(h) {
  if (!h.incident) return null;
  const percent = (p) => `${(p * 100).toFixed(p < 0.01 ? 1 : 0)}%`;
  const box = node("div", undefined, `incident-note tone-${h.incident.tone}`);
  box.append(
    node("p", `思いがけない出来事：${h.incident.title}`, "incident-title"),
    node("p", h.incident.body),
    node(
      "small",
      `この年に何か思いがけない出来事が起きる確率は${percent(h.incident.yearChance)}、この出来事そのものは${percent(h.incident.chance)}でした（ゲームの仮定）。`,
    ),
  );
  return box;
}
function timelineRevealing() {
  return !!game && timelineShown < game.history.length;
}
// The engine has already finished the block. Only these status fields and map
// tiles follow the reveal cursor; saves and AI requests keep using game.
function revealedTimelineState(current, shown) {
  if (shown >= current.history.length) return current;
  const initial = createGame(current.profile, current.scenario, current.seed, ...Array(22).fill(0), current.era, 0);
  const entry = current.history[shown - 1];
  // Cards carry the age during their year. Before the block's first card is
  // out, show where the player stood when choosing: the year after the last
  // earlier card.
  const before = entry && shown <= (current.directionBlocks?.at(-1)?.[0] ?? -1)
    ? { year: entry.year + 1, age: entry.age + 1 } : {};
  return {
    ...initial,
    ...entry,
    ...before,
    history: current.history.slice(0, shown),
    decisions: current.decisions.slice(0, shown),
    retired: entry ? entry.choice === "retire" || entry.age >= current.profile.retirementAge : initial.retired,
    ended: false,
  };
}
function renderRevealedStatus() {
  const state = revealedTimelineState(game, timelineShown),
    initial = createGame(game.profile, game.scenario, game.seed, ...Array(22).fill(0), game.era, 0),
    previous = state.history.at(-2) ?? initial;
  renderCareerMap($("career-map"), state);
  const menuOpen = Boolean($("menu-dialog")?.open);
  if (!timelineRevealing() || menuOpen) {
    if ($("live-life-chart") && typeof renderLifeChart === "function")
      $("live-life-chart").replaceChildren(renderLifeChart(state));
    if ($("live-achievements") && typeof renderAchievementsPanel === "function") {
      const items = [];
      if (typeof renderCareerReportCard === "function") items.push(renderCareerReportCard(state));
      items.push(renderAchievementsPanel(state));
      $("live-achievements").replaceChildren(...items);
    }
  }
  if (typeof checkNewAchievements === "function") checkNewAchievements(state);
  $("chapter-label").textContent = state.ended
    ? "EPILOGUE · これまでの歩み"
    : `${state.decisions.length}年が経過 / ${state.retired ? "仕事を手放した先の暮らし" : "あなたのキャリアの物語"}`;
  $("chapter-title").textContent = state.ended
    ? `${state.age}歳。キャリアと暮らしの歩みを振り返る。`
    : `${state.year}年、${state.age}歳のキャリアと暮らし。`;
  $("progress").value = state.decisions.length;
  const careerSpan = Math.max(1, (game.profile.retirementAge ?? 65) - game.profile.age);
  $("progress").max = state.ended ? Math.max(1, state.decisions.length) : Math.max(careerSpan, state.decisions.length);
  $("hud-year").textContent = `${state.year}年`;
  $("hud-age").textContent = `${state.age}歳`;
  for (const [id, key, caption] of [["hud-income", "income", "年金等を含む"], ["hud-savings", "savings", "借入を差し引いた額"]]) {
    const rawDelta = Math.round((state[key] - previous[key]) / 10) * 10;
    const delta = rawDelta === 0 ? 0 : rawDelta;
    $(id).textContent = `約${money(state[key])}万円`;
    $(id).title = caption + (state.history.length
      ? `（${delta ? `${delta > 0 ? "+" : "−"}${nf.format(Math.abs(delta))}万円 / 前年比` : "前年とほぼ同じ"}）` : "");
  }
  if (typeof renderStatsPanel === "function") renderStatsPanel(state, previous);
  if (typeof renderRpgStage === "function") renderRpgStage(state);
}
function timelineSentences(text = "") {
  return (text.replace(/選んだ方針は「[^」]*」。?/gu, "").match(/[^。！？\n]+[。！？]?/gu) ?? [])
    .map((sentence) => sentence.trim()).filter(Boolean);
}
function timelineSummary(entry, previous) {
  const used = new Set([previous?.outcome?.body, previous?.episode?.body, previous?.note]
    .flatMap((text) => timelineSentences(text)).map((text) => text.replace(/\s/gu, "")));
  // Episode openings describe the year; its later detours and intentions are
  // invitations for another choice, so they belong in the full text only.
  const candidates = [...timelineSentences(entry.outcome?.body),
    ...timelineSentences(entry.episode?.body ?? entry.note).slice(0, 1)];
  const summary = [];
  for (const sentence of candidates) {
    const key = sentence.replace(/\s/gu, "");
    if (used.has(key)) continue;
    used.add(key);
    summary.push(sentence);
    if (summary.length === 2) break;
  }
  return summary.join("");
}
function foldEarlierYears() {
  const earlier = $("journey-earlier-years");
  earlier.prepend(...[...$("journey-years").children]);
  $("journey-years").replaceChildren();
  updateEarlierYears();
}
function updateEarlierYears() {
  const rows = [...$("journey-earlier-years").children];
  $("journey-earlier").hidden = !rows.length;
  $("journey-earlier-summary").textContent = rows.length
    ? `これまでの${rows.length}年を見る（${rows.at(-1).dataset.year}〜${rows[0].dataset.year}年）` : "";
}
const TIMELINE_HEADING_COPY = Object.freeze({
  "毎日の学びが、仕事に生きる場面へ。": "学んできたことに、出番が来た。",
  "学びを続けたが、今年の評価には届かず。": "学びを続けた一年。評価には届かなかった。",
  "学んだ力を、仕事に生かす手応えが生まれた。": "学んだことに、仕事での手応えが生まれた。",
  "学びは続けたが、実践にはまだ距離がある。": "学びは続けた。仕事で生かすには、まだ距離があった。",
  "積み重ねた仕事が評価された。": "続けてきた仕事が、評価された。",
  "仕事を続けたが、成果につながりにくい一年。": "仕事を続けた一年。成果には、つながりにくかった。",
  "新しい職場への適応に時間がかかった。": "新しい職場に慣れるまで、時間がかかった。",
  "新しい役割で、経験を生かせた。": "新しい職場で、さっそく手応えをつかんだ。",
  "試した仕組みが、仕事で役立った。": "試した工夫が、現場でしっかり活きた。",
  "実証は思い通りに進まなかった。": "試した企画は、うまく噛み合わなかった。",
  "成果が認められ、役割と収入が変化。": "成果が実り、役割も待遇もステップアップ。",
  "今回の待遇の相談は見送りに。": "条件交渉は、今回は見送られた。",
  "小さな挑戦から、新しい依頼が来た。": "小さな挑戦から、新しい仕事が舞い込んだ。",
  "試したことは、まだ仕事にはつながらず。": "種まきの一年。芽が出るのは、まだこれから。",
  "伝えた経験が、協働の機会を育てた。": "後輩を育てた経験が、自分の幅も広げた。",
  "教え方を探りながら、人と向き合った。": "人を教える難しさを知った一年。",
  "上の席が空かず、昇格は見送られた。": "上のポストが空かず、昇格はお預け。",
  "昇格は今回は見送られた。": "昇格はならず。次の一手を練り直す。",
  "希望した仕事へ社内で移った。": "希望していた部署へ異動できた。",
  "異動の希望は今回は通らなかった。": "社内異動は叶わず、いまの現場で続ける。",
  "社内の新しい事業に加わった。": "社内公募を突破し、新規事業チームへ。",
  "社内公募には選ばれなかった。": "社内公募は落選。ただ、提案の経験は残った。",
  "働き方と暮らしのペースを、整える一年に。": "少しペースを落とし、心と体を休めた一年。",
  "お金の置き場所を、見直した。": "家計と資産の配分を見直した一年。",
  "手元の備えを残し、ローンを見直した。": "手元資金を残しつつ、ローンを少し軽くした。",
  "住まいを買い、暮らしの土台を整えた。": "住まいを購入し、暮らしの拠点ができた。",
  "暮らす場所を、変える一年に。": "新しい街へ引っ越し、暮らしを変えた。",
  "これからの働き方と、人との時間を考えた一年。": "人とのつながりを大切にした一年。",
  "家族のために、働く時間を調整した。": "家族との時間を優先して、働き方を整えた。",
  "仕事に区切りをつけ、次の暮らしへ。": "仕事にひと区切りをつけ、次のステージへ。",
});
function timelineHeading(entry, index) {
  if ((entry.incident?.id === "layoff" && index >= game.lifeRealismFrom) ||
      (["scout", "promotionOffer", "burnout", "leaveContinues", "returnToWork"].includes(entry.incident?.id) && index >= game.offersFrom))
    return entry.incident.title;
  const title = entry.outcome?.title ?? entry.episode?.title ?? entry.title;
  // Presentation only. Keep the recorded result and full episode untouched;
  // serious events and unrecognized/legacy headings retain their exact titles.
  return Object.hasOwn(TIMELINE_HEADING_COPY, title) ? TIMELINE_HEADING_COPY[title] : title;
}
function appendTimelineYear(h, index, target = $("journey-years")) {
  const before = game.history[index - 1] ?? createGame(game.profile, game.scenario, game.seed, ...Array(22).fill(0), game.era, 0);
  const toneClass = h.incident?.tone === "hard" || h.outcome?.kind === "failure" || h.outcome?.kind === "closed"
    ? " is-tone-hard"
    : h.outcome?.promotion || h.incident?.tone === "good" || h.incident?.id === "scout" || h.incident?.id === "promotionOffer"
      ? " is-tone-good"
      : ["switch", "startup", "opportunity"].includes(h.choice)
        ? " is-tone-move"
        : "";
  const row = node("article", undefined, `journey-year${toneClass}`);
  row.dataset.year = h.year;
  row.tabIndex = -1;
  const eyebrow = node("p", `${h.year}年 / ${h.age}歳`, "eyebrow");
  const stamp = h.outcome?.promotion
    ? ["★ 昇格", "is-good"]
    : h.incident?.tone === "hard"
      ? ["⚡ 波乱", "is-hard"]
      : h.incident?.tone === "good" || ["scout", "promotionOffer"].includes(h.incident?.id)
        ? ["✨ 好機", "is-good"]
        : h.choice === "switch"
          ? ["⇄ 転職", "is-move"]
          : ["startup", "opportunity"].includes(h.choice)
            ? ["◆ 起業", "is-move"]
            : h.outcome?.kind === "success"
              ? ["◎ 手応え", "is-good"]
              : h.outcome?.kind === "setback" || h.outcome?.kind === "failure"
                ? ["▲ 苦戦", "is-hard"]
                : ["rest", "recover", "careLeave"].includes(h.choice)
                  ? ["☕ ひと休み", "is-calm"]
                  : null;
  if (stamp) eyebrow.append(node("span", stamp[0], `timeline-stamp ${stamp[1]}`));
  if (Number.isFinite(h.outcome?.chance)) {
    const pct = `${(h.outcome.chance * 100).toFixed(h.outcome.chance < 0.1 ? 1 : 0)}%`;
    const hit = h.outcome.kind === "success";
    eyebrow.append(node("span", hit ? `🎲 ${pct} 突破！` : `🎲 ${pct} 届かず`, `timeline-roll ${hit ? "is-hit" : "is-miss"}`));
  }
  if (Number.isFinite(h.incident?.chance) && h.incident.chance > 0) {
    const pct = `${(h.incident.chance * 100).toFixed(h.incident.chance < 0.05 ? 1 : 0)}%`;
    eyebrow.append(node("span", `⚡ 確率 ${pct}`, `timeline-roll ${h.incident.tone === "hard" ? "is-hard" : "is-good"}`));
  }
  row.append(
    eyebrow,
    node("h3", timelineHeading(h, index)),
  );
  if (index === 0 || game.directionBlocks?.some(([start]) => start === index))
    row.append(node("p", `選んだ方針は「${displayIntention(h)}」。`, "timeline-direction"));
  const summary = timelineSummary(h, game.history[index - 1]);
  if (summary) row.append(node("p", summary, "timeline-summary"));
  const incident = incidentNote(h);
  if (incident) row.append(incident);
  const signed = (n) => `${n >= 0 ? "+" : "−"}${nf.format(Math.abs(n))}`;
  row.append(node("small",
    `年収 ${nf.format(Math.round(h.income))}万円（${signed(Math.round(h.income) - Math.round(before.income))}） · 純資産 ${nf.format(Math.round(h.savings))}万円（${signed(Math.round(h.savings) - Math.round(before.savings))}）`,
  ));
  const details = node("details", undefined, "timeline-details"),
    original = displayEpisode(h);
  details.append(node("summary", "詳しく見る"), node("p", original, "timeline-original"));
  if (h.outcome?.body && !original.includes(h.outcome.body))
    details.append(node("p", h.outcome.body));
  if (h.employer.name !== before.employer.name)
    details.append(node("p", `勤務先：${before.employer.name} → ${h.employer.name}`));
  if (h.position && before.position && h.position.rank !== before.position.rank)
    details.append(node("p", `役割：${RANKS[before.position.rank].label} → ${RANKS[h.position.rank].label}`));
  if (h.choice === "move") {
    const decision = game.decisions[index];
    details.append(node("p", `住まいの移動：${typeof decision === "object" && decision.region ? REGIONS[decision.region].label : h.note}`));
  }
  if (h.familyOutcome && h.familyOutcome !== h.outcome)
    details.append(node("p", `${h.familyOutcome.title} ${h.familyOutcome.body}`));
  appendBudget(details, h);
  row.append(details);
  for (const milestone of careerMilestones(game).filter((m) => m.step === index + 1))
    appendReflection(row, milestone);
  target.prepend(row);
  return row;
}
function appendReflection(row, milestone) {
  const box = node("section", undefined, "timeline-reflection");
  box.dataset.milestone = milestone.id;
  box.append(node("h4", `${milestone.age}歳、ひと息の一行`), node("p", milestone.question));
  if (Object.hasOwn(game.reflections, milestone.id)) {
    box.append(node("p", game.reflections[milestone.id] || "この節目は、書かずに通り過ぎました。", "field-note"));
  } else {
    const form = node("form"), label = node("label", "いまの気持ち（任意・80文字まで）", "field-label"),
      input = node("input"), save = node("button", "一行を残す", "button secondary small"),
      skip = node("button", "今は書かない", "text-button"), error = node("p", "", "error");
    input.id = `reflection-${milestone.id}`;
    input.type = "text";
    input.maxLength = 80;
    input.autocomplete = "off";
    input.setAttribute("aria-describedby", "reflection-note");
    label.htmlFor = input.id;
    save.type = "submit";
    skip.type = "button";
    error.setAttribute("role", "alert");
    const finish = (text) => {
      if (!box.isConnected) return;
      try {
        game = recordCareerReflection(game, milestone.id, text);
        form.replaceChildren(node("p", text || "この節目は、書かずに通り過ぎました。", "field-note"));
        persist();
        $("ending-resume")?.replaceWith(renderCareerResume());
      } catch (e) { error.textContent = e.message; }
    };
    form.addEventListener("submit", (event) => { event.preventDefault(); finish(input.value); });
    skip.addEventListener("click", () => finish(""));
    form.append(label, input, save, skip, error);
    box.append(form);
  }
  row.append(box);
}
function resetTimeline() {
  clearTimeout(timelineTimer);
  timelinePaused = false;
  timelineFollowing = true;
  timelineShown = game?.history.length ?? 0;
  $("journey-years").replaceChildren();
  $("journey-earlier-years").replaceChildren();
  const history = game?.history ?? [],
    open = game?.directionBlocks?.at(-1)?.[0] ?? Math.max(0, history.length - 5);
  for (const [index, h] of history.entries())
    appendTimelineYear(h, index, index < open ? $("journey-earlier-years") : $("journey-years"));
  updateEarlierYears();
}
function renderTimelineControls() {
  const revealing = timelineRevealing();
  $("timeline").hidden = !game.history.length;
  $("timeline-controls").hidden = !revealing;
  $("timeline").dataset.revealing = String(revealing);
  $("timeline").dataset.reading = String(!timelineFollowing);
  $("timeline-follow").hidden = timelineFollowing;
  $("timeline-follow").textContent = revealing ? "最新の年へ戻る" : "次の選択へ戻る";
  $("timeline-pause").textContent = timelinePaused ? "再開" : "一時停止";
  $("timeline-pause").setAttribute("aria-pressed", String(timelinePaused));
  $("timeline-speed").value = String(timelineSpeed);
  if ($("timeline-step")) $("timeline-step").disabled = !revealing;
  if ($("timeline-progress") && lastJourney?.entries?.length) {
    $("timeline-progress").max = lastJourney.entries.length;
    $("timeline-progress").value = revealing
      ? Math.max(0, timelineShown - (game.history.length - lastJourney.entries.length))
      : lastJourney.entries.length;
  }
  const aiNote = revealing
    ? generating
      ? " · ⏳ 次の場面をAIが作成中…"
      : typeof eventFor === "function" && eventFor(game)?.generated
        ? " · ✓ 次の4択の準備OK"
        : ""
    : "";
  $("timeline-status").textContent = revealing
    ? `${timelineShown > game.history.length - lastJourney.entries.length ? `${game.history[timelineShown - 1].year}年まで表示 · ` : ""}${timelineShown - (game.history.length - lastJourney.entries.length)} / ${lastJourney.entries.length}年${timelinePaused ? " · 一時停止中" : " · 時間が進んでいます…"}${aiNote}`
    : lastJourney?.stopReason || `ここまでの歩みを踏まえて、${directionSpan(game)}の方針を選ぼう。`;
  if ($("timeline-live-strip")) {
    $("timeline-live-strip").hidden = !revealing;
    if (revealing) {
      const live = revealedTimelineState(game, timelineShown);
      const recent = live.history.at(-1);
      const big = recent?.outcome?.promotion
        ? `★ 昇格！`
        : recent?.incident?.title
          ? `⚡ ${recent.incident.title}`
          : recent?.choice === "switch"
            ? `⇄ 転職スタート！`
            : "";
      $("timeline-live-strip").textContent =
        `▶ ${live.year}年（${live.age}歳） · 年収 約${money(live.income)}万円 · 純資産 約${money(live.savings)}万円${big ? `  |  ${big}` : ""}`;
    }
  }
  const blockStart = game.directionBlocks?.at(-1)?.[0] ?? Math.max(0, game.history.length - 1);
  const direction = game.history[blockStart];
  $("journey-direction").textContent = direction ? `選んだ方針：${displayIntention(direction)}` : "";
  $("journey-direction").hidden = !revealing || !direction;
}
function renderDirectionReview() {
  const panel = $("direction-review");
  const review = !timelineRevealing() && directionReview(game);
  panel.hidden = !review;
  const signature = JSON.stringify(review);
  if (panel.dataset.review === signature && panel.childElementCount) return;
  panel.replaceChildren();
  panel.dataset.review = signature;
  if (!review) return;
  const heading = node("p", `${review.fromYear}〜${review.toYear}年・${review.years}年間の変化`, "eyebrow");
  const details = node("details");
  details.append(node("summary", "選んだ方針と、この間のできごと"), node("p", review.intention));
  const metrics = node("ul", undefined, "direction-changes");
  metrics.setAttribute("role", "list");
  for (const [key, label, unit] of [["income", "年収", "万円"], ["savings", "純資産", "万円"], ["health", "心と体のゆとり", "ポイント"]]) {
    const value = review.changes[key];
    if (value === null) continue;
    const amount = Math.round(value);
    metrics.append(node("li", `${label}：${amount === 0 ? "ほぼ変わらず" : `${amount > 0 ? "増加 +" : "減少 −"}${nf.format(Math.abs(amount))}${unit}`}`));
  }
  const headline = [];
  for (const [key, label, unit] of [["income", "年収", "万円"], ["health", "ゆとり", "ポイント"]]) {
    if (review.changes[key] === null) continue;
    const amount = Math.round(review.changes[key]);
    headline.push(`${label} ${amount === 0 ? "ほぼ変わらず" : `${amount > 0 ? "増加 +" : "減少 −"}${nf.format(Math.abs(amount))}${unit}`}`);
  }
  details.append(metrics);
  for (const moment of review.moments) details.append(node("p", `${moment.year}年：${moment.title}`, "field-note"));
  details.append(node("p", "方針を選ぶ直前からの変化です。景気や偶然のできごとも含み、この選択だけの効果を表すものではありません。", "field-note"));
  panel.append(heading, node("p", headline.length ? headline.join(" / ") : "この期間の指標の記録が不足しています。詳細に残っている記録を確認できます。", "direction-highlight"),
    node("p", "期間全体の変化です。景気や偶然のできごとも含みます。", "field-note"), details);
}
function revealNextYear() {
  if (!timelineRevealing()) return;
  clearTimeout(timelineTimer);
  const reading = timelineReadingAnchor();
  const row = appendTimelineYear(game.history[timelineShown], timelineShown);
  timelineShown++;
  updateBook();
  renderRevealedStatus();
  if (timelineRevealing()) {
    renderTimelineControls();
    scrollTimelineTo(row);
    scheduleYear();
  } else {
    renderGame();
    scrollTimelineTo($("direction-review").hidden ? $("event-card") : $("direction-review"));
  }
  restoreTimelineReading(reading);
}
const BASE_YEAR_MS = 1600, FIRST_YEAR_MS = 300;
function scheduleYear() {
  clearTimeout(timelineTimer);
  if (timelinePaused || !timelineRevealing()) return;
  const blockStart = game.directionBlocks?.at(-1)?.[0] ?? 0;
  const stepMs = BASE_YEAR_MS / timelineSpeed;
  const delay = timelineShown === blockStart ? Math.min(FIRST_YEAR_MS, stepMs) : stepMs;
  timelineTimer = setTimeout(revealNextYear, delay);
}
function toggleTimelinePause() {
  if (!timelineRevealing()) return;
  timelinePaused = !timelinePaused;
  renderTimelineControls();
  scheduleYear();
}
// Reading older records is an explicit mode. Never resume following on a timer.
let timelineFollowing = true, timelineTouchY = null,
  timelineScrollbarHeld = false, timelineLastScrollY = window.scrollY;
// Keep a visible record (including older directions) in place across both new
// years and AI/layout updates. One explicit anchor works in Safari as well.
function timelineReadingAnchor() {
  if (timelineFollowing || document.querySelector("dialog[open]")) return null;
  const focused = document.activeElement?.closest?.(".journey-year, #journey-earlier-summary, #undo-button");
  if (focused?.isConnected) {
    const rect = focused.getBoundingClientRect();
    if (rect.bottom > 0 && rect.top < window.innerHeight) return { element: focused, top: rect.top };
  }
  const entries = [...$("timeline").querySelectorAll(".journey-year, #journey-earlier-summary"), $("undo-button")];
  const element = entries.find((entry) => {
    const rect = entry.getBoundingClientRect();
    return rect.bottom > 0 && rect.top < window.innerHeight / 2;
  }) ?? entries.find((entry) => {
    const rect = entry.getBoundingClientRect();
    return rect.bottom > 0 && rect.top < window.innerHeight;
  });
  return element ? { element, top: element.getBoundingClientRect().top } : null;
}
function restoreTimelineReading(reading) {
  if (reading?.element.isConnected && !document.querySelector("dialog[open]"))
    window.scrollBy({ top: reading.element.getBoundingClientRect().top - reading.top, behavior: "instant" });
}
function stopTimelineFollowing() {
  if (!game?.history.length) return;
  timelineFollowing = false;
  const reading = timelineReadingAnchor();
  renderTimelineControls();
  restoreTimelineReading(reading);
}
function scrollTimelineTo(element, focus = false) {
  if (!timelineFollowing || document.querySelector("dialog[open]") ||
    document.activeElement?.closest("input, textarea, select, [contenteditable]")) return;
  element.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  if (focus) element.focus({ preventScroll: true });
}
// Layout changes alone do not switch modes; only actual user input does.
window.addEventListener("pointerdown", (event) => {
  timelineScrollbarHeld = event.clientX >= document.documentElement.clientWidth;
}, { passive: true });
window.addEventListener("pointerup", () => { timelineScrollbarHeld = false; }, { passive: true });
window.addEventListener("scroll", () => {
  const y = window.scrollY;
  if (timelineScrollbarHeld && y !== timelineLastScrollY) stopTimelineFollowing();
  timelineLastScrollY = y;
}, { passive: true });
window.addEventListener("wheel", (event) => {
  if (event.deltaY) stopTimelineFollowing();
}, { passive: true });
window.addEventListener("touchstart", (event) => { timelineTouchY = event.touches[0]?.clientY ?? null; }, { passive: true });
window.addEventListener("touchmove", (event) => {
  const y = event.touches[0]?.clientY;
  if (timelineTouchY !== null && y !== undefined && y !== timelineTouchY) stopTimelineFollowing();
  timelineTouchY = y ?? null;
}, { passive: true });
document.addEventListener("keydown", (event) => {
  if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(event.key) &&
    !event.target.closest("input, textarea, select, button, [contenteditable]"))
    stopTimelineFollowing();
});
$("timeline").addEventListener("focusin", (event) => {
  if (event.target.closest("input, textarea, [contenteditable]")) stopTimelineFollowing();
});
$("timeline").addEventListener("toggle", (event) => {
  if (event.target.open) stopTimelineFollowing();
}, true);
$("timeline-follow").addEventListener("click", () => {
  timelineFollowing = true;
  renderTimelineControls();
  scrollTimelineTo(timelineRevealing()
    ? $("journey-years").firstElementChild ?? $("timeline")
    : $("direction-review").hidden ? $("event-card") : $("direction-review"), true);
});
const TIMELINE_SPEEDS = new Set(["1", "2", "4", "8"]);
let timelineSpeed = 1;
try {
  const savedSpeed = localStorage.getItem("unwritten-life:timeline-speed");
  if (TIMELINE_SPEEDS.has(savedSpeed)) timelineSpeed = Number(savedSpeed);
} catch {}
$("timeline-pause").addEventListener("click", toggleTimelinePause);
$("timeline-step").addEventListener("click", () => {
  if (!timelineRevealing()) return;
  revealNextYear();
});
$("timeline-speed").addEventListener("change", () => {
  const v = $("timeline-speed").value;
  timelineSpeed = TIMELINE_SPEEDS.has(v) ? Number(v) : 1;
  try { localStorage.setItem("unwritten-life:timeline-speed", String(timelineSpeed)); } catch {}
  scheduleYear();
});
$("journey-next").addEventListener("click", () => {
  clearTimeout(timelineTimer);
  const reading = timelineReadingAnchor();
  while (timelineRevealing()) {
    appendTimelineYear(game.history[timelineShown], timelineShown);
    timelineShown++;
  }
  timelinePaused = false;
  renderGame();
  scrollTimelineTo($("direction-review").hidden ? $("event-card") : $("direction-review"), true);
  restoreTimelineReading(reading);
});
document.addEventListener("keydown", (event) => {
  if (event.repeat || event.altKey || event.ctrlKey || event.metaKey ||
    !timelineRevealing() || document.querySelector("dialog[open]") ||
    event.target.closest("input, textarea, select, button, [contenteditable]")) return;
  if (event.code === "Space") {
    event.preventDefault();
    toggleTimelinePause();
  } else if (event.code === "ArrowRight" || event.code === "KeyN") {
    event.preventDefault();
    revealNextYear();
  } else if (event.code === "KeyS") {
    event.preventDefault();
    $("journey-next").click?.();
  }
});
function appendChoiceForecast(container, decision) {
  // Legacy unconfigured career cards open a form; the destination is not yet known.
  if (["switch", "startup"].includes(decision) && typeof decision === "string") {
    container.append(node("small", "初年度の成功率・リスク：選ぶ企業・事業が決まった段階で確認できます（この画面では未表示）", "choice-odds"));
    return;
  }
  const forecast = choiceForecast(game, decision);
  const odds = node("small", forecast.successText, "choice-odds");
  if (forecast.chance !== null) odds.dataset.probability = String(forecast.chance);
  container.append(odds, node("small", forecast.riskText, "choice-risk"));
  if (forecast.chance !== null) {
    const meter = node("div", undefined, "choice-meter");
    meter.setAttribute?.("aria-hidden", "true");
    const fill = node("span", undefined, "choice-meter-fill");
    const pct = Math.max(0, Math.min(100, Math.round(forecast.chance * 100)));
    if (fill.style) fill.style.width = `${pct}%`;
    fill.dataset.tier = pct >= 60 ? "high" : pct >= 35 ? "mid" : "low";
    meter.append(fill);
    container.append(meter);
  }
  if (forecast.workRisks) {
    const pills = node("div", undefined, "choice-risk-pills");
    const r = forecast.workRisks;
    if (r.mentalLeave > 0) {
      const m = node("span", `メンタル休職 ${(r.mentalLeave * 100).toFixed(1)}%/年`,
        `risk-pill${r.mentalLeave >= 0.015 ? " is-high" : r.mentalLeave >= 0.01 ? " is-caution" : ""}`);
      pills.append(m);
    }
    if (r.layoff > 0) {
      pills.append(node("span", `人員整理 ${(r.layoff * 100).toFixed(1)}%/年`,
        `risk-pill${r.layoff >= 0.015 ? " is-caution" : ""}`));
    }
    if (r.scout >= 0.05) {
      pills.append(node("span", `スカウト ${(r.scout * 100).toFixed(1)}%/年`, "risk-pill is-good"));
    }
    if (r.switchAgeStats) {
      const s = r.switchAgeStats;
      pills.append(node("span",
        `転職統計(${s.label})：増${Math.round(s.up * 100)}% / 同${Math.round(s.flat * 100)}% / 減${Math.round(s.down * 100)}%`,
        "risk-pill is-stat"));
    }
    if (pills.childElementCount) container.append(pills);
  }
  container.append(node("small", forecast.note, "choice-odds-note"));
}
function renderCareActions() {
  const container = $("career-actions");
  if (game.ended) return;
  if (game.health < 30) {
    const warning = node("p", game.health < 10
      ? "心と体のゆとりがとても少なくなっています。休養や人との時間を選べます。"
      : "心と体のゆとりが少なくなっています。休養や働き方の見直しを考えられます。", "health-warning");
    warning.setAttribute("role", "status");
    container.append(warning);
  }
  const actions = node("div", undefined, "care-actions");
  for (const [id, label] of [["rest", "休養する"], ["connect", "つながりを育てる"], ["switch", "仕事を探す・転職先を選ぶ"]]) {
    const button = node("button", label, "button secondary small");
    button.type = "button";
    button.dataset.careAction = id;
    button.disabled = generating || timelineRevealing() || !availableChoices(game).includes(id);
    button.title = !availableChoices(game).includes(id) ? "今の状態では選べません" : CHOICES[id].hint;
    button.addEventListener("click", () => {
      if (button.disabled || !button.isConnected || game.ended) return;
      if (id === "switch") openCareer(id);
      else commitChoice(id);
    });
    actions.append(button);
  }
  container.append(actions);
}
function renderGame() {
  const reading = timelineReadingAnchor();
  updateBook();
  renderRevealedStatus();
  renderTimelineControls();
  renderDirectionReview();
  const revealing = timelineRevealing();
  $("event-card").hidden = revealing;
  $("choices").hidden = revealing;
  $("career-actions").hidden = revealing;
  const complete = game.ended;
  $("profile-caption").textContent = [
    residenceName(game),
    JOBS[game.employer.role].label,
    workContext(game).model !== "unknown" ? workContext(game).description : "",
    game.employer.name +
      (game.employer.kind === "fictional" || game.employer.kind === "venture"
        ? "（架空）"
        : game.employer.kind === "real"
          ? "（転職は仮想）"
          : ""),
    game.employer.unverifiedCandidate ? "企業・職務はAI未確認" : "",
    inCompany(game) && game.position.rank !== "unspecified"
      ? `${RANKS[game.position.rank].label}${game.position.unit ? `・${game.position.unit}` : ""}`
      : inCompany(game) && game.position.unit
        ? game.position.unit
        : "",
    game.housing === "own" ? "持ち家" : "賃貸等",
    game.retired
      ? "退職後"
      : game.employer.kind === "seeking"
        ? "仕事を探している"
        : "就業中",
  ]
    .filter(Boolean)
    .join(" / ");
  const treatment = game.decisions.length >= game.payTypeFrom ? payTypeLabel(game.employer) : "";
  if (treatment) {
    const note = node("small", ` / ${treatment}`);
    note.title = "ゲーム上の待遇タイプ。実在企業の評価ではありません";
    $("profile-caption").append(note);
  }
  $("world-badge").textContent = `AIの未来：${SCENARIOS[game.scenario].label} / 景気の背景：${ERAS[game.era ?? "standard"].label}`;
  const worldPanel = $("world-context");
  worldPanel.replaceChildren();
  worldPanel.hidden = !worldEnabled(game);
  if (worldEnabled(game)) {
    const w = worldAt(game),
      f = game.family;
    worldPanel.append(
      node(
        "p",
        `${TONES[game.profile.tone]} / ${w.since}〜${w.until}年の架空の局面`,
        "eyebrow",
      ),
      node("h2", w.shock.label),
    );
    const tags = node("div", undefined, "world-tags");
    tags.append(node("span", w.economy.label), node("span", w.company.label));
    worldPanel.append(tags, node("p", w.shock.body));
    if (w.frontier) worldPanel.append(node("p", w.frontier, "insight"));
    worldPanel.append(
      node(
        "p",
        `${f.partner ? "パートナーあり" : game.profile.partner === "unspecified" ? "パートナー未設定" : "パートナーなし"} / 子ども ${f.childAges.length}人${f.childAges.length ? `（${f.childAges.join("・")}歳）` : ""} / 希望 ${f.desired === null ? "まだ未定" : `合計${f.desired}人`} / 学習の累計 ${nf.format(game.studyHours)}時間`,
        "field-note",
      ),
    );
  }
  const card = $("event-card");
  finishReveal();
  card.replaceChildren();
  const choices = $("choices");
  choices.replaceChildren();
  $("career-actions").replaceChildren();
  renderCareActions();
  if (complete) {
    const end = game.history.at(-1)?.careerEnd;
    card.append(
      node("p", "EPILOGUE · あなたのキャリアの記録", "eyebrow"),
      node("h2", end ? `${game.age}歳、${end.title}。` : deathHeadline(game.age)),
    );
    const counts = Object.keys(CHOICES)
      .map((k) => [k, game.decisions.filter((x) => decisionId(x) === k).length])
      .sort((a, b) => b[1] - a[1]);
    card.append(
      node(
        "p",
        `${game.profile.age}歳から${game.age}歳までの${game.decisions.length}年間。いちばん多く選んだのは「${CHOICES[counts[0][0]].label}」だった。大切にしたかった「${PRIORITIES[game.profile.priority]}」と、積み重ねた経験やつながりは、どんな日々をつくっただろう。`,
      ),
      node(
        "p",
        end
          ? "キャリアの区切りまでを描くゲームです。この先の暮らしは、ここまでの歩みと手元の資産の上に続いていきます。結果はゲーム内の仮定から生まれた物語です。"
          : "この最期はゲーム内の仮定から生まれた物語です。実際の寿命や死因を予測するものではありません。",
        "insight",
      ),
    );
    card.append(renderCareerResume());
    const actions = node("div", undefined, "ending-actions"),
      again = node("button", "同じ条件で、選びなおす ↗", "button primary"),
      compare = node("button", "別のAIの未来と比べる", "button secondary");
    again.addEventListener("click", () => {
      game = createGame(
        game.profile,
        game.scenario,
        game.seed,
        game.dynamicFrom,
        game.worldFrom,
        game.retirementFrom,
        game.careLeaveSalaryFrom,
        game.prepayFrom,
        game.debtRepayFrom,
        game.salaryCapFrom,
        game.incidentFrom,
        game.careerPathFrom,
        game.careerEndFrom,
        game.payRealismFrom,
        game.lifeRealismFrom,
        game.offersFrom,
        game.paceFrom,
        game.reemploymentPayFrom,
        game.driftFrom,
        game.familyFrom,
        game.growthFrom,
        game.cycleFrom,
        game.spendFrom,
        game.oddsFrom,
        game.lifeEventsFrom,
        game.era,
        game.payTypeFrom,
        game.switchPayFrom,
        game.switchPayAgeFrom,
        game.wageRealismFrom,
        game.statsV2From,
      );
      showGame(true);
    });
    compare.addEventListener("click", openComparison);
    actions.append(again, compare);
    card.append(actions);
  } else if (!eventFor(game).generated) {
    card.append(node("p", `CHAPTER ${game.year} · ${game.age}歳`, "eyebrow"));
    if (generating) {
      const waitTimer = node("p", "", "field-note event-ai-timing");
      waitTimer.id = "event-ai-timing";
      card.append(
        node("h2", `${directionSpan(game)}を考えています…`),
        node(
          "p",
          "これまでの選択と結果、仕事・家計・家族の条件から、AIが場面と4つの選択肢をつくっています。",
        ),
        waitTimer,
      );
      if (aiState?.subscription || !aiState?.cloud)
        card.append(
          node(
            "p",
            "※ サブスクCLIやPC内AIは1回あたり10〜20秒ほどかかります（5年進行の裏で並列生成中）。より速く進めたい場合は「AIの接続」からAPI接続も選べます。",
            "field-note",
          ),
        );
    } else {
      const ready = aiReady();
      card.append(
        node(
          "h2",
          ready ? "場面を作れませんでした" : "AIの接続が必要です",
        ),
        node(
          "p",
          ready
            ? generationError ||
                "AIの返答を待っています。もう一度生成してください。"
            : "このゲームは5年ごとの場面と方針をAIで作ります。AIを接続すると、この年から続けられます。",
        ),
      );
      const actions = node("div", undefined, "scene-retry");
      const retry = node(
        "button",
        ready ? "もう一度生成する ✳" : "AIを接続する ↗",
        "button primary small",
      );
      retry.type = "button";
      retry.addEventListener("click", () =>
        ready ? generateScene() : openAISettings(),
      );
      actions.append(retry);
      if (ready) {
        const settings = node("button", "AIの接続を変える ↗", "text-button");
        settings.type = "button";
        settings.addEventListener("click", () => openAISettings());
        actions.append(settings);
      }
      card.append(actions);
    }
  } else {
    const event = eventFor(game);
    card.append(
      node("p", `CHAPTER ${game.year} · ${game.age}歳の転機`, "eyebrow"),
      node("h2", event.title),
      node("p", event.body),
      node("p", event.insight, "insight"),
    );
    if (revealSetting.checked) animateBody(card.children[2], event.body);
    if (event.profileBasis?.length) {
      const basis = node("details", undefined, "profile-basis");
      basis.append(node("summary", "この場面に反映したプロフィール"));
      const list = node("ul");
      for (const item of event.profileBasis)
        list.append(node("li", `${item.label}：${item.detail}`));
      basis.append(list);
      card.append(basis);
    }
    const options = [...event.options];
    const extra = node("details"),
      extraButtons = node("div", undefined, "career-actions");
    extra.append(
      node("summary", "ほかの働き方・お金・暮らしの選択"),
      extraButtons,
    );
    for (const id of availableChoices(game)) {
      if (!options.some((o) => o.id === id)) {
        const extraButton = node(
          "button",
          (id === "opportunity"
            ? (opportunityAt(game)?.label ?? CHOICES[id].label)
            : CHOICES[id].label) + " ↗",
          "text-button",
        );
        extraButton.disabled = generating;
        extraButton.title = CHOICES[id].hint;
        extraButton.addEventListener("click", () => {
          if (generating) return;
          if (["switch", "startup"].includes(id)) {
            openCareer(id);
            return;
          }
          commitChoice(id);
        });
        extraButtons.append(extraButton);
      }
    }
    if (extraButtons.children.length) $("career-actions").append(extra);
    for (const option of options) {
      const button = node("button", undefined, "choice");
      button.type = "button";
      button.disabled = generating;
      button.dataset.choice = option.id;
      const c = CHOICES[option.id],
        offer = option.id === "opportunity" ? opportunityAt(game) : null,
        copy = node("span");
      copy.append(
        node("b", option.label),
        node(
          "small",
          `${option.hint}${offer ? `（開業費${offer.setup}万円・運営費年${VENTURES[offer.venture].overhead}万円）` : ""} ［${c.label}］`,
        ),
      );
      appendChoiceForecast(copy, option.decision ?? option.id);
      if (option.reason)
        copy.append(node("small", `▶ ${option.reason}`, "choice-reason"));
      if (option.id === "retire")
        copy.append(node("small", "選ぶとキャリアの物語が終わります", "choice-ending-note"));
      // While job-seeking, these years pause the search (no re-employment).
      if (game.employer.kind === "seeking" && ["rest", "recover", "careLeave"].includes(option.id))
        copy.append(node("small", "この1年は仕事探しを休みます", "choice-pause-note"));
      if (option.decision?.id === "switch")
        copy.append(
          node(
            "small",
            `転職候補：${option.decision.name}（${JOBS[option.decision.role].label}・架空の想定）`,
          ),
        );
      if (option.decision?.id === "switch" && game.decisions.length >= game.payTypeFrom) {
        const label = payTypeLabel(option.decision);
        if (label) {
          const note = node("small", label);
          note.title = "ゲーム上の待遇タイプ。実在企業の評価ではありません";
          copy.append(note);
        }
      }
      button.append(
        node("span", "▶", "command-cursor"),
        node("span", c.icon, "choice-symbol"),
        copy,
        node("span", "↗", "choice-arrow"),
      );
      button.querySelector(".command-cursor").setAttribute("aria-hidden", "true");
      button.querySelector(".choice-symbol").setAttribute("aria-hidden", "true");
      button.addEventListener("click", () => {
        if (!button.isConnected || game.ended || generating) return;
        if (option.decision) {
          commitChoice(option.decision);
          return;
        }
        if (["switch", "startup"].includes(option.id)) {
          openCareer(option.id);
          return;
        }
        commitChoice(option.id);
      });
      choices.append(button);
    }
    appendCareerOfferCommand(choices);
  }
  $("choice-title").parentElement.hidden = revealing || complete || !eventFor(game).generated;
  $("choice-title").textContent = `コマンド / ${directionSpan(game)}の方針`;
  $("undo-button").disabled = game.decisions.length === 0 || generating;
  $("context-preview").textContent = JSON.stringify(
    storyRequest(game, { catalog: knowledgeCatalog }).context,
    null,
    2,
  );
  renderKnowledge();
  renderAI();
  for (const button of $("career-offers").querySelectorAll(".career-offer-button"))
    button.disabled = generating || revealing;
  persist();
  restoreTimelineReading(reading);
}
function renderStatsPanel(state, previous) {
  const change = (key, monetary = false) => {
    if (!state.history.length) return "";
    const d = state[key] - previous[key],
      raw = monetary ? Math.round(d / 10) * 10 : Math.round(d),
      n = raw === 0 ? 0 : raw;
    return n === 0
      ? "前年とほぼ同じ"
      : `${n > 0 ? "+" : "−"}${nf.format(Math.abs(n))}${monetary ? "万円" : ""} / 前年比`;
  };
  const breakdown = node("details", undefined, "money-breakdown");
  breakdown.open = moneyBreakdownOpen;
  breakdown.addEventListener("toggle", () => { moneyBreakdownOpen = breakdown.open; });
  const pensionNow = state.age >= 65 ? (state.profile?.pension ?? 0) : 0;
  const estSalary = typeof japanTakeHomeEstimate === "function" ? japanTakeHomeEstimate(state.salary ?? 0) : { net: 0, tax: 0, socialInsurance: 0 };
  const estPension = typeof japanPensionTakeHome === "function" ? japanPensionTakeHome(pensionNow) : { net: pensionNow * 0.85, tax: 0, socialInsurance: pensionNow * 0.15 };
  const totalNet = estSalary.net + estPension.net;
  const totalTaxSocial = estSalary.tax + estSalary.socialInsurance + estPension.tax + estPension.socialInsurance;
  breakdown.append(
    node("summary", "お金の内訳"),
    ...(totalNet > 0 || totalTaxSocial > 0 ? [
      stat("今年の手取り目安", exactMoney(totalNet), "万円"),
      stat("税・社会保険料", exactMoney(totalTaxSocial), "万円", "累進課税・社保・年金控除を反映"),
    ] : []),
    stat("手元の現金", exactMoney(state.cash), "万円"),
    stat("株式・投信", exactMoney(state.investments), "万円"),
    stat(
      "不動産 / 住宅ローン",
      `${exactMoney(state.homeValue)} / ${exactMoney(state.mortgage)}`,
      "万円",
    ),
    stat("その他の借入", exactMoney(state.debt), "万円"),
    stat("純資産（合計）", exactMoney(state.savings), "万円", "現金＋株式＋不動産−ローン−借入"),
  );
  const oddsPanel = renderCareerOddsPanel(state);
  const questPanel = typeof renderQuestPanel === "function" ? renderQuestPanel(state) : null;
  $("stats").replaceChildren(
    stat("仕事とAIのスキル", String(Math.round(state.skill)), "/100", change("skill"), state.skill),
    stat(
      "心と体のゆとり",
      String(Math.round(state.health)),
      "/100",
      change("health"),
      state.health,
    ),
    stat(
      "人とのつながり",
      String(Math.round(state.connection)),
      "/100",
      change("connection"),
      state.connection,
    ),
    stat(
      "暮らしの自由",
      String(Math.round(state.freedom)),
      "/100",
      change("freedom"),
      state.freedom,
    ),
    ...(questPanel ? [questPanel] : []),
    oddsPanel,
    breakdown,
  );
}
function svgEl(tag, attrs = {}) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}
function renderRpgStage(state) {
  const host = $("rpg-stage");
  if (!host || typeof document?.createElementNS !== "function") return;
  const last = state.history.at(-1);
  const onLeave = Boolean(last?.incident?.leave || last?.incident?.id === "leaveContinues");
  const w = worldEnabled(state) ? worldAt(state) : null;
  const mood = state.ended || state.retired ? "sunset"
    : w?.shock?.id === "conflict" || w?.shock?.id === "disaster" ? "dusk"
    : w?.economy?.id === "downturn" || w?.company?.id === "pressure" ? "cloudy"
    : w?.economy?.id === "expansion" ? "clear" : "mild";
  const sky = {
    clear: ["#6eaed1", "#98cde0", "#cce8ed"],
    mild: ["#7ea9c2", "#a8c7d6", "#d8e9e1"],
    cloudy: ["#6b7e8f", "#8a9ba8", "#b3c0c7"],
    dusk: ["#7c514a", "#b07458", "#dfa975"],
    sunset: ["#475a80", "#9e6f6b", "#ebb977"],
  }[mood];
  const sceneKind = state.ended || state.retired ? "retired"
    : onLeave ? "leave"
    : state.employer.kind === "seeking" ? "seeking"
    : state.employer.kind === "venture" ? "venture"
    : state.employer.companyType === "foreign" ? "foreign"
    : state.employer.companyType === "large" ? "large"
    : state.employer.companyType === "public" ? "public" : "office";
  const stageLabel = {
    retired: "キャリアの区切り",
    leave: "休養・回復のとき",
    seeking: "次の道を探す",
    venture: "自分の事業",
    foreign: "外資系で働く",
    large: "大きな職場で働く",
    public: "公共・地域の仕事",
    office: "いまの職場で働く",
  }[sceneKind];
  const header = node("div", undefined, "rpg-stage-head");
  const titleInfo = typeof careerTitle === "function" ? careerTitle(state) : null;
  const achInfo = typeof careerAchievements === "function" ? careerAchievements(state) : null;
  header.append(
    node("span", `YEAR ${state.year} · AGE ${state.age}`),
  );
  if (titleInfo && achInfo) {
    const badgeBtn = node("button", `[${titleInfo.badge}] ${titleInfo.title} · 🏆 ${achInfo.unlocked.length}/${achInfo.total}`, "rpg-title-pill");
    badgeBtn.type = "button";
    badgeBtn.title = "タップしてキャリア称号と実績一覧を開く";
    badgeBtn.addEventListener("click", () => {
      if ($("menu-dialog") && !$("menu-dialog").open) {
        $("menu-dialog").showModal();
        $("live-achievements")?.scrollIntoView?.({ block: "nearest" });
      }
    });
    header.append(badgeBtn);
  }
  header.append(
    node("span", `${stageLabel}${w ? ` / ${w.economy.label}` : ""}`),
  );
  const wide = typeof window !== "undefined" && window.innerWidth > 640;
  const svg = svgEl("svg", {
    class: "rpg-scene-svg",
    viewBox: wide ? "-240 0 760 88" : "0 0 280 88",
    preserveAspectRatio: wide ? "xMidYMid slice" : "xMidYMid meet",
    "aria-hidden": "true",
    "shape-rendering": "crispEdges",
  });
  svg.style.background = sky[1];
  // Stepped pixel sky (extended horizontally for panoramic desktop viewports)
  svg.append(
    svgEl("rect", { x: -320, y: 0, width: 920, height: 20, fill: sky[0] }),
    svgEl("rect", { x: -320, y: 20, width: 920, height: 20, fill: sky[1] }),
    svgEl("rect", { x: -320, y: 40, width: 920, height: 16, fill: sky[2] }),
  );
  // Sun / clouds
  if (mood === "clear" || mood === "sunset") {
    svg.append(
      svgEl("rect", { x: 236, y: 10, width: 12, height: 12, fill: mood === "sunset" ? "#f5b867" : "#fff1a8" }),
      svgEl("rect", { x: 234, y: 12, width: 16, height: 8, fill: mood === "sunset" ? "#f5b867" : "#fff1a8" }),
    );
  }
  const cloudColor = mood === "cloudy" ? "#cfd8dc" : mood === "dusk" ? "#e8c4a0" : "#fffbed";
  svg.append(
    svgEl("path", { d: "M-196 12h18v4h4v4h-26v-4h4zM-96 14h18v4h4v4h-26v-4h4zM24 12h16v4h4v4H20v-4h4zM148 16h20v4h4v4h-28v-4h4zM310 12h18v4h4v4h-26v-4h4zM420 16h18v4h4v4h-26v-4h4z", fill: cloudColor }),
  );
  // Ground & sandy path (panoramic)
  svg.append(
    svgEl("rect", { x: -320, y: 56, width: 920, height: 32, fill: "#7fae72" }),
    svgEl("rect", { x: -320, y: 66, width: 920, height: 14, fill: "#e5cc8b" }),
    svgEl("path", { d: "M-200 74h8v2h-8zM-120 72h8v2h-8zM-44 74h8v2h-8zM12 72h8v2h-8zM56 74h8v2h-8zM122 72h8v2h-8zM176 74h8v2h-8zM242 72h8v2h-8zM308 74h8v2h-8zM372 72h8v2h-8zM442 74h8v2h-8z", fill: "#c1a66e" }),
  );
  // Pixel trees in background
  const drawTree = (x, y) => {
    svg.append(
      svgEl("rect", { x: x + 6, y: y + 14, width: 4, height: 8, fill: "#725647" }),
      svgEl("path", { d: `M${x + 4} ${y}h8v4h4v10H${x}V${y + 4}h4z`, fill: "#285d48" }),
      svgEl("rect", { x: x + 4, y: y + 4, width: 8, height: 6, fill: "#43835a" }),
    );
  };
  drawTree(-186, 38);
  drawTree(-110, 40);
  drawTree(-46, 38);
  drawTree(8, 38);
  drawTree(96, 40);
  drawTree(256, 38);
  drawTree(314, 40);
  drawTree(372, 38);
  drawTree(442, 40);
  // Career location building on the left
  if (sceneKind === "foreign") {
    svg.append(
      svgEl("rect", { x: 32, y: 8, width: 48, height: 52, fill: "#1e3a52" }),
      svgEl("rect", { x: 36, y: 4, width: 40, height: 4, fill: "#2e5c78" }),
      svgEl("rect", { x: 54, y: 0, width: 4, height: 4, fill: "#f5d483" }),
      svgEl("path", { d: "M36 14h8v6h-8zM48 14h16v6H48zM68 14h8v6h-8zM36 24h8v6h-8zM48 24h16v6H48zM68 24h8v6h-8zM36 34h8v6h-8zM48 34h16v6H48zM68 34h8v6h-8zM36 44h8v6h-8zM68 44h8v6h-8z", fill: "#7ec8e3" }),
      svgEl("rect", { x: 48, y: 44, width: 16, height: 16, fill: "#f5d483" }),
      svgEl("rect", { x: 52, y: 48, width: 8, height: 12, fill: "#172f48" }),
    );
  } else if (sceneKind === "large") {
    svg.append(
      svgEl("rect", { x: 34, y: 12, width: 44, height: 48, fill: "#38566b" }),
      svgEl("rect", { x: 38, y: 8, width: 36, height: 4, fill: "#263d50" }),
      svgEl("rect", { x: 54, y: 2, width: 2, height: 6, fill: "#f5d483" }),
      svgEl("path", { d: "M40 18h6v6h-6zM52 18h6v6h-6zM64 18h6v6h-6zM40 28h6v6h-6zM52 28h6v6h-6zM64 28h6v6h-6zM40 38h6v6h-6zM52 38h6v6h-6zM64 38h6v6h-6z", fill: "#a3d4d1" }),
      svgEl("rect", { x: 50, y: 50, width: 12, height: 10, fill: "#172f48" }),
    );
  } else if (sceneKind === "venture") {
    svg.append(
      svgEl("rect", { x: 36, y: 28, width: 42, height: 32, fill: "#fff0c2" }),
      svgEl("path", { d: "M32 28h50v-6h-6v-4H38v4h-6z", fill: "#c86545" }),
      svgEl("rect", { x: 70, y: 10, width: 2, height: 12, fill: "#584b45" }),
      svgEl("rect", { x: 72, y: 10, width: 10, height: 6, fill: "#f5d483" }),
      svgEl("rect", { x: 42, y: 36, width: 12, height: 10, fill: "#568ea0" }),
      svgEl("rect", { x: 60, y: 42, width: 10, height: 18, fill: "#584b45" }),
    );
  } else if (sceneKind === "public") {
    svg.append(
      svgEl("rect", { x: 34, y: 28, width: 48, height: 32, fill: "#e6e2cf" }),
      svgEl("path", { d: "M30 28h56v-4H78v-4H66v-4H50v4H38v4h-8z", fill: "#4c7770" }),
      svgEl("rect", { x: 54, y: 20, width: 8, height: 8, fill: "#fffbed" }),
      svgEl("rect", { x: 57, y: 22, width: 2, height: 4, fill: "#203b43" }),
      svgEl("rect", { x: 42, y: 40, width: 8, height: 10, fill: "#568ea0" }),
      svgEl("rect", { x: 66, y: 40, width: 8, height: 10, fill: "#568ea0" }),
      svgEl("rect", { x: 53, y: 46, width: 10, height: 14, fill: "#35564b" }),
    );
  } else if (sceneKind === "seeking") {
    svg.append(
      svgEl("rect", { x: 56, y: 34, width: 4, height: 28, fill: "#735d46" }),
      svgEl("path", { d: "M42 36h28v6H42zM48 44h26v6H48z", fill: "#fff0c2" }),
      svgEl("rect", { x: 46, y: 38, width: 12, height: 2, fill: "#203b43" }),
      svgEl("rect", { x: 54, y: 46, width: 14, height: 2, fill: "#a04a32" }),
    );
  } else if (sceneKind === "leave") {
    drawTree(34, 34);
    drawTree(64, 36);
    svg.append(
      svgEl("rect", { x: 46, y: 52, width: 24, height: 4, fill: "#8c6548" }),
      svgEl("rect", { x: 48, y: 56, width: 4, height: 6, fill: "#584b45" }),
      svgEl("rect", { x: 64, y: 56, width: 4, height: 6, fill: "#584b45" }),
    );
  } else {
    svg.append(
      svgEl("rect", { x: 36, y: 24, width: 40, height: 36, fill: "#d8dec8" }),
      svgEl("rect", { x: 34, y: 20, width: 44, height: 6, fill: "#4c7770" }),
      svgEl("path", { d: "M42 30h8v8h-8zM62 30h8v8h-8zM42 42h8v8h-8z", fill: "#568ea0" }),
      svgEl("rect", { x: 60, y: 46, width: 10, height: 14, fill: "#35564b" }),
    );
  }
  // Home on the right (bigger if owned)
  const own = state.housing === "own";
  svg.append(
    svgEl("rect", { x: 196, y: own ? 28 : 34, width: own ? 44 : 34, height: own ? 32 : 26, fill: "#fff0c2" }),
    svgEl("path", { d: own ? "M192 28h52v-6h-6v-4h-6v-4h-28v4h-6v4h-6z" : "M192 34h42v-6h-6v-4h-30v4h-6z", fill: own ? "#b75b46" : "#6c877d" }),
    svgEl("rect", { x: 204, y: 40, width: 8, height: 8, fill: "#568ea0" }),
    svgEl("rect", { x: own ? 222 : 216, y: 46, width: 8, height: 14, fill: "#584b45" }),
  );
  // Family sprites beside home
  if (state.family?.partner) {
    svg.append(
      svgEl("rect", { x: 180, y: 50, width: 6, height: 6, fill: "#f4d4a0" }),
      svgEl("rect", { x: 180, y: 48, width: 6, height: 3, fill: "#4b3832" }),
      svgEl("rect", { x: 178, y: 56, width: 10, height: 8, fill: "#4c7770" }),
    );
  }
  const kids = Math.min(3, state.family?.childAges?.length ?? 0);
  for (let k = 0; k < kids; k++) {
    const kx = 242 + k * 9;
    svg.append(
      svgEl("rect", { x: kx, y: 54, width: 4, height: 4, fill: "#f4d4a0" }),
      svgEl("rect", { x: kx - 1, y: 58, width: 6, height: 6, fill: "#f5d483" }),
    );
  }
  // Player traveler sprite in center (hair and attire evolve with age & rank)
  const px = 132, py = 46;
  const hairColor = state.age >= 60 ? "#a8b5bd" : state.age >= 45 ? "#4a5c68" : "#263d50";
  const seniorRank = inCompany(state) && ["manager", "specialist", "director", "principal"].includes(state.position?.rank);
  const coatColor = onLeave ? "#6c877d" : seniorRank ? "#365670" : "#cb6849";
  svg.append(svgEl("rect", { x: px, y: py + 24, width: 16, height: 3, fill: "#658e61" }));
  const traveler = svgEl("g", { class: onLeave || state.ended ? "rpg-traveler-static" : "rpg-traveler-sprite" });
  traveler.append(
    svgEl("path", { d: `M${px + 4} ${py}h8v4h4v6H${px}v-6h4z`, fill: hairColor }),
    svgEl("rect", { x: px + 4, y: py + 6, width: 8, height: 8, fill: "#f4d4a0" }),
    svgEl("rect", { x: px, y: py + 14, width: 16, height: 8, fill: coatColor }),
    svgEl("rect", { x: px + 4, y: py + 22, width: 4, height: 4, fill: "#263d50" }),
    svgEl("rect", { x: px + 10, y: py + 22, width: 4, height: 4, fill: "#263d50" }),
    svgEl("rect", { x: px, y: py + 14, width: 4, height: 8, fill: "#f7bc65" }),
  );
  svg.append(traveler);
  // RPG event bubble above character for notable incidents / promotions
  const bubble = last?.incident?.id === "scout" || last?.incident?.id === "promotionOffer"
    ? { bg: "#f5d483", fg: "#172f48", mark: "!" }
    : last?.incident?.tone === "hard"
      ? { bg: "#d95b43", fg: "#fffbed", mark: "!" }
      : last?.outcome?.promotion || last?.incident?.tone === "good"
        ? { bg: "#4a8c63", fg: "#fffbed", mark: "★" }
        : null;
  if (bubble) {
    svg.append(
      svgEl("rect", { x: px + 2, y: py - 18, width: 12, height: 11, fill: bubble.bg }),
      svgEl("rect", { x: px + 6, y: py - 7, width: 4, height: 3, fill: bubble.bg }),
      svgEl("rect", { x: px + 7, y: py - 16, width: 2, height: 5, fill: bubble.fg }),
      svgEl("rect", { x: px + 7, y: py - 10, width: 2, height: 2, fill: bubble.fg }),
    );
  }
  // State badges on character (sparkle for high skill, sweat for low health, book for learning)
  if (state.skill >= 65 && !onLeave) {
    svg.append(svgEl("path", { d: `M${px + 20} ${py - 2}h2v2h2v2h-2v2h-2v-2h-2v-2h2z`, fill: "#f5d483" }));
  }
  if (state.health < 30 || onLeave) {
    svg.append(svgEl("path", { d: `M${px - 4} ${py + 4}h2v4h-2zM${px - 5} ${py + 6}h4v2h-4z`, fill: "#7ec8e3" }));
  }
  if (["learn", "studyDaily"].includes(last?.choice)) {
    svg.append(svgEl("rect", { x: px + 16, y: py + 14, width: 6, height: 6, fill: "#fffbed" }));
  }
  // Bottom RPG live strip with character voice line, year-delta ticker, and clickable mini career map
  const foot = node("div", undefined, "rpg-stage-foot");
  const voice = typeof characterVoiceLine === "function" ? characterVoiceLine(state) : "";
  const treatment = state.decisions.length >= (state.payTypeFrom ?? 0) ? payTypeLabel(state.employer) : "";
  const rank = inCompany(state) && state.position?.rank && state.position.rank !== "unspecified"
    ? ` · ${RANKS[state.position.rank].label}` : "";
  const caption = node("span",
    voice ? `💬 「${voice}」` : `${state.employer.name}${rank}${treatment ? ` · ${treatment}` : ""}`,
    "rpg-stage-caption");
  caption.title = `${state.employer.name}${rank}${treatment ? ` · ${treatment}` : ""}`;
  foot.append(caption);
  if (last) {
    const prev = state.history.at(-2) ?? { income: state.profile.income, health: 65 };
    const incDiff = Math.round(last.income - prev.income);
    const healthDiff = Math.round(last.health - prev.health);
    const ticker = node("div", undefined, "rpg-delta-tags");
    if (last.outcome?.promotion) ticker.append(node("span", "★昇進", "rpg-tag is-up"));
    else if (last.choice === "switch") ticker.append(node("span", "⇄転職", "rpg-tag is-info"));
    else if (last.incident?.id === "layoff") ticker.append(node("span", "⚠人員整理", "rpg-tag is-down"));
    else if (onLeave) ticker.append(node("span", "⚠休職中", "rpg-tag is-down"));
    if (last.postOff) ticker.append(node("span", "⚠役職定年", "rpg-tag is-down"));
    else if (last.bonusShift === "up") ticker.append(node("span", "★賞与増", "rpg-tag is-up"));
    else if (last.bonusShift === "down") ticker.append(node("span", "▼賞与減", "rpg-tag is-down"));
    if (Math.abs(incDiff) >= 10)
      ticker.append(node("span", `年収 ${incDiff > 0 ? "+" : "−"}${nf.format(Math.abs(incDiff))}万`, `rpg-tag ${incDiff > 0 ? "is-up" : "is-down"}`));
    if (Math.abs(healthDiff) >= 3)
      ticker.append(node("span", `ゆとり ${healthDiff > 0 ? "+" : "−"}${Math.abs(healthDiff)}`, `rpg-tag ${healthDiff > 0 ? "is-up" : "is-down"}`));
    if (ticker.childElementCount) foot.append(ticker);
  }
  const tiles = careerMap(state);
  if (tiles.length) {
    const mini = node("button", undefined, "rpg-mini-map");
    mini.type = "button";
    mini.title = "タップして推移グラフと全キャリアマップを開く";
    mini.setAttribute("aria-label", "直近のキャリアマップと推移グラフを開く");
    for (const tile of tiles.slice(-12)) {
      const dot = node("span", CAREER_STATES[tile.state].symbol, `rpg-mini-tile state-${tile.state}`);
      dot.title = `${tile.year}年(${tile.age}歳) ${CAREER_STATES[tile.state].label}`;
      mini.append(dot);
    }
    mini.addEventListener("click", () => {
      if ($("menu-dialog") && !$("menu-dialog").open) {
        $("menu-dialog").showModal();
        $("live-life-chart")?.scrollIntoView?.({ block: "nearest" });
      }
    });
    foot.append(mini);
  }
  host.replaceChildren(header, svg, foot);
}
let careerOddsOpen = false;
function renderCareerOddsPanel(state) {
  const details = node("details", undefined, "career-odds-panel");
  details.open = careerOddsOpen;
  details.addEventListener("toggle", () => { careerOddsOpen = details.open; });
  details.append(node("summary", "いまのキャリア確率・統計"));
  const snap = careerSnapshotOdds(state);
  const pct = (n) => `${(n * 100).toFixed(1)}%`;
  const list = node("dl", undefined, "odds-grid");
  const addRow = (k, v, cls = "") => {
    const row = node("div", undefined, cls);
    row.append(node("dt", k), node("dd", v));
    list.append(row);
  };
  if (snap.workSuccess !== null) addRow("仕事の成果率", pct(snap.workSuccess));
  if (snap.onLeave) {
    addRow("現在の状態", "休職中", "is-caution");
  } else {
    if (snap.mentalLeave > 0)
      addRow("メンタル休職", `${pct(snap.mentalLeave)}/年`,
        snap.mentalLeave >= 0.015 ? "is-high" : snap.mentalLeave >= 0.01 ? "is-caution" : "");
    if (snap.layoff > 0)
      addRow("人員整理", `${pct(snap.layoff)}/年`, snap.layoff >= 0.015 ? "is-caution" : "");
    if (snap.scout > 0)
      addRow("スカウト", `${pct(snap.scout)}/年`, "is-good");
    if (snap.promotionOffer > 0)
      addRow("昇進打診", `${pct(snap.promotionOffer)}/年`, "is-good");
    else if (snap.yearsToOfferEligible !== null && snap.yearsToOfferEligible > 0)
      addRow("昇進打診まで", `あと約${snap.yearsToOfferEligible}年`);
  }
  const s = snap.switchAgeStats;
  addRow(`転職(${s.label})`, `増${Math.round(s.up * 100)}% 減${Math.round(s.down * 100)}%`);
  if (state.income > 0) {
    const est = japanTakeHomeEstimate(state.income);
    const totalDeduction = Math.round(est.tax + est.socialInsurance);
    addRow("実効手取り", `約${nf.format(Math.round(est.net))}万 (${Math.round(est.effectiveRate * 100)}%)`);
    addRow("税・社保目安", `約${nf.format(totalDeduction)}万/年`);
    addRow("月額手取り目安", `約${est.monthlyNet.toFixed(1)}万円/月`);
    if (typeof japanIncomeBracket === "function") {
      const bracket = japanIncomeBracket(state.income);
      addRow("日本の給与帯", `${bracket.topPercentLabel}`, bracket.tier === "legend" || bracket.tier === "elite" || bracket.tier === "high" ? "is-good" : "");
    }
  }
  if (typeof japanAgeBenchmarks === "function") {
    const hasFamily = Boolean(state.family?.partner || (state.family?.childAges?.length ?? 0) > 0);
    const bm = japanAgeBenchmarks(state.age, state.profile?.gender, hasFamily);
    if (state.income > 0) {
      const diffInc = Math.round(state.income - bm.avgIncome);
      const sign = diffInc >= 0 ? "+" : "−";
      addRow(`同世代平均比(${bm.ageLabel})`, `${sign}${nf.format(Math.abs(diffInc))}万 (平均${nf.format(bm.avgIncome)}万)`, diffInc >= 0 ? "is-good" : "");
    }
    const finAssets = Math.round((state.cash ?? 0) + (state.investments ?? 0));
    const diffAst = finAssets - bm.medianAssets;
    const astSign = diffAst >= 0 ? "+" : "−";
    addRow(`金融資産比(${bm.assetDecadeLabel})`, `${astSign}${nf.format(Math.abs(diffAst))}万 (中央値${nf.format(bm.medianAssets)}万)`, diffAst >= 0 ? "is-good" : "");
  }
  details.append(list, node("p", "国税庁令和6年分・厚労省令和6年（賃金構造・雇用動向・労働安全衛生・簡易生命表）・J-FLEC2024年・日本の累進課税と社保を家計に反映しています。", "field-note"));
  return details;
}
let knownAchievementSeed = null;
let knownAchievementIds = new Set();
let knownClearedQuestIds = new Set();
function checkNewAchievements(state) {
  if (!state || typeof careerAchievements !== "function") return;
  const runKey = `${state.seed}:${state.profile?.age}:${state.profile?.company}`;
  const current = careerAchievements(state);
  const currentIds = new Set(current.unlocked.map((a) => a.id));
  const quests = typeof activeCareerQuests === "function" ? activeCareerQuests(state) : { clearedIds: [] };
  const currentQuests = new Set(quests.clearedIds);
  if (knownAchievementSeed !== runKey || state.decisions.length === 0) {
    knownAchievementSeed = runKey;
    knownAchievementIds = currentIds;
    knownClearedQuestIds = currentQuests;
    return;
  }
  const newly = current.unlocked.filter((a) => !knownAchievementIds.has(a.id));
  const newlyClearedQuest = quests.clearedIds.filter((id) => !knownClearedQuestIds.has(id));
  knownAchievementIds = currentIds;
  knownClearedQuestIds = currentQuests;
  if (newly.length) {
    toast(`🏆 実績解除：${newly[0].icon} ${newly[0].name}${newly.length > 1 ? ` ほか${newly.length - 1}件` : ""}`);
  } else if (newlyClearedQuest.length) {
    toast("🎯 目標クエスト達成！次のステージへ！");
  }
}
function renderQuestPanel(state) {
  if (!state || state.ended || typeof activeCareerQuests !== "function") return null;
  const { active } = activeCareerQuests(state);
  if (!active.length) return null;
  const box = node("section", undefined, "quest-panel");
  box.setAttribute("aria-label", "いまの目標クエスト");
  box.append(node("p", "🎯 いまの目標", "quest-title"));
  for (const q of active) {
    const item = node("div", undefined, "quest-item");
    const row = node("div", undefined, "quest-head");
    row.append(node("b", q.title), node("small", q.detail));
    const bar = node("div", undefined, "quest-bar");
    const fill = node("span", undefined, "quest-bar-fill");
    if (fill.style) fill.style.width = `${Math.max(4, q.progress)}%`;
    bar.append(fill);
    item.append(row, bar);
    box.append(item);
  }
  return box;
}
function renderCareerReportCard(state) {
  const card = node("section", undefined, "report-card");
  if (!state || typeof careerReportCard !== "function" || typeof document?.createElementNS !== "function") return card;
  const rep = careerReportCard(state);
  const cx = 104, cy = 96, r = 62;
  const angleFor = (idx) => -Math.PI / 2 + (idx * 2 * Math.PI) / 5;
  const pt = (idx, ratio) => {
    const a = angleFor(idx);
    return [cx + Math.cos(a) * r * ratio, cy + Math.sin(a) * r * ratio];
  };
  const svg = svgEl("svg", {
    class: "report-radar-svg",
    viewBox: "0 0 208 192",
    role: "img",
    "aria-label": `5大ステータス通信簿 総合ランク${rep.grade}（${rep.axes.map((a) => `${a.label}${a.score}`).join("・")}）`,
  });
  for (const ring of [1, 0.66, 0.33]) {
    const pts = rep.axes.map((_, i) => pt(i, ring).map((v) => v.toFixed(1)).join(",")).join(" ");
    svg.append(svgEl("polygon", { points: pts, fill: ring === 1 ? "#fffbed" : "none", stroke: "#c4cbb3", "stroke-width": ring === 1 ? 1.5 : 1 }));
  }
  for (let i = 0; i < 5; i++) {
    const [x2, y2] = pt(i, 1);
    svg.append(svgEl("line", { x1: cx, y1: cy, x2: x2.toFixed(1), y2: y2.toFixed(1), stroke: "#d4dac4", "stroke-width": 1 }));
    const [lx, ly] = pt(i, 1.24);
    const label = svgEl("text", {
      x: lx.toFixed(1),
      y: (ly + 3).toFixed(1),
      "text-anchor": "middle",
      fill: "#172f48",
      "font-size": 10.5,
      "font-weight": 700,
    });
    label.textContent = rep.axes[i].label;
    svg.append(label);
  }
  const polyPts = rep.axes.map((a, i) => pt(i, Math.max(0.12, a.score / 100)).map((v) => v.toFixed(1)).join(",")).join(" ");
  svg.append(svgEl("polygon", { points: polyPts, fill: "#386f5448", stroke: "#265c41", "stroke-width": 2.2 }));
  for (let i = 0; i < 5; i++) {
    const [px, py] = pt(i, Math.max(0.12, rep.axes[i].score / 100));
    svg.append(svgEl("rect", { x: (px - 2.5).toFixed(1), y: (py - 2.5).toFixed(1), width: 5, height: 5, fill: "#b85d3b", stroke: "#fffbed", "stroke-width": 1 }));
  }
  const body = node("div", undefined, "report-card-body");
  const head = node("div", undefined, "report-card-head");
  head.append(
    node("span", rep.grade, `career-rank-badge rank-${rep.grade.toLowerCase()}`),
    node("div", undefined, "report-card-title"),
  );
  head.lastChild.append(
    node("p", state.ended ? "FINAL REPORT · キャリア通信簿" : "LIVE REPORT · いまの通信簿", "eyebrow"),
    node("h4", `総合評価 ${rep.grade}ランク（平均 ${rep.average}点）`),
  );
  const scores = node("dl", undefined, "report-axes");
  for (const a of rep.axes) {
    const row = node("div");
    row.append(node("dt", a.label), node("dd", `${a.score}`), node("small", a.detail));
    scores.append(row);
  }
  body.append(head, node("p", rep.comment, "report-comment"), scores);
  card.append(svg, body);
  return card;
}
function renderAchievementsPanel(state) {
  const wrap = node("div", undefined, "achievements-card");
  if (!state || typeof careerTitle !== "function" || typeof careerAchievements !== "function") return wrap;
  const t = careerTitle(state);
  const ach = careerAchievements(state);
  const peakIncome = Math.max(state.income ?? 0, ...(state.history ?? []).map((h) => h.income ?? 0));
  const bracket = japanIncomeBracket(peakIncome);
  const head = node("div", undefined, "achievements-head");
  const rankBadge = node("span", t.badge, `career-rank-badge rank-${t.badge.toLowerCase()}`);
  const copy = node("div");
  copy.append(
    node("p", "現在のキャリア称号", "eyebrow"),
    node("h4", t.title),
    node("p", `${t.subtitle} / ピーク年収帯：${bracket.band}（${bracket.topPercentLabel}・${bracket.source}）`, "field-note"),
  );
  head.append(rankBadge, copy, node("span", `🏆 ${ach.unlocked.length} / ${ach.total}`, "achievements-count"));
  const grid = node("ul", undefined, "achievements-grid");
  grid.setAttribute("role", "list");
  for (const item of ach.unlocked) {
    const li = node("li", undefined, "achievement-tile is-unlocked");
    li.title = item.hint;
    li.append(node("span", item.icon, "achievement-icon"), node("b", item.name), node("small", item.hint));
    grid.append(li);
  }
  for (const item of ach.locked) {
    const li = node("li", undefined, "achievement-tile is-locked");
    li.title = item.hint;
    li.append(node("span", "?", "achievement-icon"), node("b", item.name), node("small", item.hint));
    grid.append(li);
  }
  wrap.append(head, grid);
  return wrap;
}
function aiReady() {
  return Boolean(!serverStale && !aiTesting && aiState?.ready && (!aiState.cloud || hosted || cloudConsented));
}
function renderAI() {
  if (!aiState) return;
  const local = !aiState.cloud;
  const ready = aiReady();
  const providerLabels = {
    ollama: "Ollama",
    lmstudio: "LM Studio",
    "codex-cli": "Codex CLI",
    "claude-cli": "Claude Code",
    "agy-cli": "Antigravity CLI",
    openai: "OpenAI API",
    gemini: "Gemini API",
    openrouter: "OpenRouter",
    custom: "OpenAI互換API",
  };
  const providerLabel = providerLabels[aiState.provider] ?? aiState.provider;
  for (const id of ["quick-start", "demo-button", "resume-button"]) $(id).disabled = serverStale;
  if (typeof document !== "undefined")
    for (const chip of document.querySelectorAll(".preset-chip")) chip.disabled = serverStale;
  if ($("random-start-button")) $("random-start-button").disabled = serverStale;
  if (serverStale) $("ai-submit").disabled = true;
  $("ai-status").classList.toggle("is-generating", generating);
  $("event-card").setAttribute("aria-busy", String(generating));
  $("ai-status").textContent = serverStale ? staleNotice : generating
    ? `${local ? "PC内のAI" : "接続したAI"}が、この結果から次の場面と選択肢を考えています…`
    : !ready
      ? "AIが未接続です。「AIの接続」から使うAIを選んでください。"
      : aiState.subscription
        ? `サブスク：${providerLabel} / ${aiState.model} · ${aiState.calls}回（暴走防止上限 ${aiState.requestCap}回）`
        : local ? `PC内：${aiState.provider} / ${aiState.model} · ${aiState.calls}/${aiState.requestCap}回（API課金なし）`
        : `${local ? "PC内" : "クラウド"}：${aiState.provider} / ${aiState.model} · ${aiState.calls}/${aiState.requestCap}回 · 見積り予約 $${aiState.reservedUSD.toFixed(4)} / $${aiState.usdCap}${hosted ? "（累計）" : ""}`;
  $("ai-setup-banner").classList.toggle("is-ready", ready);
  $("ai-setup-banner").classList.toggle("is-needed", !ready && !serverStale);
  $("ai-setup-banner").hidden = Boolean(hosted && ready && !serverStale);
  if ($("ai-setup-badge"))
    $("ai-setup-badge").textContent = serverStale ? "⚠ 再起動が必要" : ready ? "✓ AI接続済み" : "⚠ 先にAIを接続";
  $("ai-setup-status").textContent = serverStale ? staleNotice : ready
    ? `${providerLabel} / ${aiState.model}（すぐ遊べます）`
    : hosted
      ? "OpenAIの接続準備ができていません。少し待って再読み込みしてください。"
      : "はじめる前にAIを接続してください（サブスクCLI・PC内無料・API・約1分）";
  $("ai-setup-button").hidden = hosted || serverStale;
  $("ai-setup-button").textContent = ready ? "接続を変える ↗" : "AIを接続する →";
  if ($("ai-settings-button")?.classList) {
    $("ai-settings-button").classList.toggle("is-ready", ready);
    $("ai-settings-button").classList.toggle("is-needed", !ready && !hosted && !serverStale);
  }
  $("career-generate").disabled =
    generating || !ready || !game || game.ended || isRetiredAt(game);
  $("career-compare-button").disabled =
    generating || !game || game.ended || isRetiredAt(game);
  $("back-setup").disabled = generating;
  $("ai-accounting").textContent = aiState.subscription
    ? `普段のCLIと契約の利用枠を共有。この起動中 ${aiState.calls}回（失敗も含む）、暴走防止上限 ${aiState.requestCap}回。接続確認は回数に含みません。APIキーでの再試行やモデルの自動切り替えは行いません。`
    : local ? `この起動中：${aiState.calls}/${aiState.requestCap}回。API課金なし。接続確認は回数に含みません。`
    : `${hosted ? "このスマホ版の累計" : "この起動中"}：${aiState.calls}/${aiState.requestCap}回、見積り予約 $${aiState.reservedUSD.toFixed(4)} / $${aiState.usdCap}。失敗した呼び出しも数えます。${hosted ? "" : " 接続確認も見積り費用を予約します（回数には含みません）。"}${hosted ? " 再読み込みでも上限は戻りません。" : ""}`;
  renderAITiming();
}
function renderAITiming() {
  const el = $("ai-timing");
  const times = generationTimes.get(connectionKey(aiState)) ?? [];
  const label = generating
    ? `経過${Math.floor((performance.now() - generationStarted) / 1000)}秒${times.length ? `（前回は約${Math.ceil(times.at(-1) / 1000)}秒）` : ""}`
    : "";
  el.hidden = !generating;
  el.textContent = label;
  const cardTimer = $("event-ai-timing");
  if (cardTimer) {
    cardTimer.hidden = !generating;
    cardTimer.textContent = label;
  }
}
async function maybeGenerateScene() {
  const current = revision;
  if (!aiState) {
    try {
      await status();
    } catch {
      return;
    }
  }
  if (
    current !== revision ||
    $("game").hidden ||
    !game ||
    game.ended ||
    generating ||
    !aiReady() ||
    eventFor(game).generated
  )
    return;
  await generateScene();
}
async function generateScene() {
  if (!game || game.ended || generating) return;
  if (!aiReady()) {
    openAISettings();
    return;
  }
  const current = revision;
  const timingKey = connectionKey(aiState);
  let retry = false;
  generationStarted = performance.now();
  generating = true;
  generationError = "";
  generationTimer = setInterval(renderAITiming, 1000);
  renderGame();
  $("undo-button").disabled = true;
  try {
    const result = await api("/api/scene", {
      save: encodeSave({ ...game, reflections: {} }),
      cloudConsent: true,
      choiceVersion: 1,
      mode: "life",
    });
    aiState = result.accounting;
    if (current === revision) {
      game = applyScene(game, result.scene);
      if (!result.cached) {
        const times = generationTimes.get(timingKey) ?? [];
        times.push(performance.now() - generationStarted);
        generationTimes.set(timingKey, times.slice(-5));
        if (generationTimes.size > 20)
          generationTimes.delete(generationTimes.keys().next().value);
      }
    }
  } catch (error) {
    // A local model costs nothing to ask again, and small ones often miss the
    // reply format: retry once on a rejected reply. Paid connections, network
    // errors and timeouts still wait for the player.
    retry = current === revision && generateScene.retried !== revision &&
      aiState && !aiState.cloud && !aiState.subscription &&
      /採用しませんでした|有効な文章|JSON形式になりませんでした/.test(error.message);
    if (retry) generateScene.retried = revision;
    else if (current === revision)
      generationError = `AIで場面を作れませんでした。${error.message}`;
    try {
      await status();
    } catch {}
  } finally {
    clearInterval(generationTimer);
    generating = false;
    if (game) renderGame();
  }
  if (retry) await generateScene();
}
function openComparison() {
  $("compare-caption").textContent =
    `同じ初期条件・同じ選択・同じ偶然で、AIの普及速度を変えた比較です。別世界では終わりを迎えた年や選べる行動が異なるため、その時点までの結果を示します。`;
  const grid = node("div", undefined, "comparison-grid");
  for (const g of compareWorlds(game)) {
    const def = SCENARIOS[g.scenario],
      section = node(
        "section",
        undefined,
        `world-result${g.scenario === game.scenario ? " current" : ""}`,
      ),
      dl = node("dl");
    section.append(
      node("h3", def.label),
      node(
        "p",
        `${g.year}年 / ${g.age}歳 / ${g.ended ? "キャリアと人生の完結" : g.comparisonBlocked ? "実行条件の違いでここまで" : "この時点まで"}`,
        "world-desc",
      ),
    );
    for (const [name, value, unit] of [
      ["年収", money(g.income), "万円"],
      ["純資産", money(g.savings), "万円"],
      [
        "ゆとり / つながり / 自由",
        `${Math.round(g.health)} / ${Math.round(g.connection)} / ${Math.round(g.freedom)}`,
        "",
      ],
    ]) {
      const dd = node("dd", value, unit ? undefined : "metric-small");
      if (unit) dd.append(node("small", unit));
      dl.append(node("dt", name), dd);
    }
    section.append(dl);
    grid.append(section);
  }
  $("comparison").replaceChildren(grid);
  $("compare-dialog").showModal();
}
let whatIfSeedOffset = 0;
function renderWhatIfResults() {
  if (!game || !$("whatif-results")) return;
  const years = Number($("whatif-years")?.value || 10);
  const sim = simulateWhatIfRoutes(game, { runs: 20, years, seedOffset: whatIfSeedOffset });
  $("whatif-caption").textContent =
    `${sim.fromAge}歳（年収 ${nf.format(sim.baseIncome)}万円 / 純資産 ${nf.format(sim.baseNetWorth)}万円）から ${sim.toAge}歳まで、同じエンジンで20通りの未来を試算しました。`;
  const maxIncome = Math.max(100, ...sim.routes.map((r) => r.p75Income));
  const maxWorth = Math.max(100, ...sim.routes.map((r) => Math.abs(r.p75NetWorth)), ...sim.routes.map((r) => Math.abs(r.medianNetWorth)));
  const signed = (n) => `${n >= 0 ? "+" : "−"}${nf.format(Math.abs(n))}`;
  const cards = [];
  for (const r of sim.routes) {
    const card = node("article", undefined, `whatif-card route-${r.id}`);
    const head = node("div", undefined, "whatif-card-head");
    head.append(node("span", r.icon, "whatif-icon"), node("h3", r.label));
    const incDiff = r.medianIncome - sim.baseIncome;
    const nwDiff = r.medianNetWorth - sim.baseNetWorth;
    const metrics = node("dl", undefined, "whatif-metrics");
    const addM = (label, main, sub, barPct, tier) => {
      const box = node("div", undefined, "whatif-metric");
      box.append(node("dt", label), node("dd", main));
      box.append(node("small", sub, "whatif-range"));
      const bar = node("div", undefined, "whatif-bar");
      const fill = node("span", undefined, `whatif-bar-fill ${tier}`);
      fill.style.width = `${Math.max(4, Math.min(100, Math.round(barPct)))}%`;
      bar.append(fill);
      box.append(bar);
      metrics.append(box);
    };
    addM(
      "年収（中央値）",
      `${nf.format(r.medianIncome)}万円（${signed(incDiff)}）`,
      `下位25% ${nf.format(r.p25Income)}万 〜 上位25% ${nf.format(r.p75Income)}万`,
      (r.medianIncome / maxIncome) * 100,
      incDiff >= 100 ? "is-up" : incDiff < 0 ? "is-down" : "is-mid",
    );
    addM(
      "純資産（中央値）",
      `${nf.format(r.medianNetWorth)}万円（${signed(nwDiff)}）`,
      `下位25% ${nf.format(r.p25NetWorth)}万 〜 上位25% ${nf.format(r.p75NetWorth)}万`,
      (Math.max(0, r.medianNetWorth) / maxWorth) * 100,
      nwDiff >= 500 ? "is-up" : nwDiff < 0 ? "is-down" : "is-mid",
    );
    const pills = node("div", undefined, "choice-risk-pills");
    pills.append(
      node("span", `昇格 ${Math.round(r.promotionRate * 100)}%`, r.promotionRate >= 0.35 ? "risk-pill is-good" : "risk-pill"),
      node("span", `ゆとり中央値 ${r.medianHealth}`, r.medianHealth < 45 ? "risk-pill is-caution" : "risk-pill is-stat"),
      node("span", `休職 ${Math.round(r.mentalLeaveRate * 100)}%`, r.mentalLeaveRate >= 0.15 ? "risk-pill is-high" : r.mentalLeaveRate >= 0.08 ? "risk-pill is-caution" : "risk-pill"),
      node("span", `人員整理 ${Math.round(r.layoffRate * 100)}%`, r.layoffRate >= 0.15 ? "risk-pill is-caution" : "risk-pill"),
    );
    if (r.id === "startup" && r.closureRate > 0) {
      pills.append(node("span", `事業撤退 ${Math.round(r.closureRate * 100)}%`, "risk-pill is-high"));
    }
    const act = node("button", "この方向で動く ↗", "button secondary small whatif-go");
    act.type = "button";
    act.disabled = game.ended || generating || timelineRevealing();
    act.addEventListener("click", () => {
      $("whatif-dialog").close();
      if (r.id === "foreign" || r.id === "large") {
        openCareer("switch");
      } else if (r.id === "startup") {
        if (availableChoices(game).includes("startup")) openCareer("startup");
        else commitChoice("explore");
      } else {
        commitChoice(availableChoices(game).includes("promote") ? "promote" : "focus");
      }
    });
    card.append(head, node("p", r.note, "field-note"), metrics, pills, act);
    cards.push(card);
  }
  $("whatif-results").replaceChildren(...cards);
}
function openWhatIfDialog() {
  if (!game) return;
  renderWhatIfResults();
  $("whatif-dialog").showModal();
}
$("whatif-button")?.addEventListener("click", openWhatIfDialog);
$("whatif-years")?.addEventListener("change", renderWhatIfResults);
$("whatif-reroll")?.addEventListener("click", () => {
  whatIfSeedOffset++;
  renderWhatIfResults();
});
$("whatif-dialog")?.addEventListener("close", () => $("whatif-button")?.focus());
for (const [trigger, dialog] of [
  ["about-button", "about-dialog"],
  ["assumptions-button", "assumptions-dialog"],
])
  $(trigger).addEventListener("click", () => $(dialog).showModal());
for (const id of ["compare-button", "career-compare-button", "game-import-save", "game-export-save", "game-delete-save"])
  $(id).addEventListener("click", () => $("menu-dialog").close(), { capture: true });
$("menu-button").addEventListener("click", () => {
  $("menu-dialog").showModal();
  if (game) renderRevealedStatus();
});
// Safari does not focus a clicked button, so return focus to it explicitly.
$("menu-dialog").addEventListener("close", () => $("menu-button").focus());
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || event.repeat || event.altKey || event.ctrlKey || event.metaKey ||
      $("game").hidden || document.querySelector("dialog[open]") ||
      event.target.closest("input, textarea, select, [contenteditable]")) return;
  event.preventDefault();
  $("menu-dialog").showModal();
  if (game) renderRevealedStatus();
});
for (const dialog of document.querySelectorAll("dialog")) {
  dialog
    .querySelector("[data-close]")
    .addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) {
      const r = dialog.getBoundingClientRect();
      if (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      )
        dialog.close();
    }
  });
}
$("profile-form").addEventListener("submit", (e) => {
  e.preventDefault();
  $("form-error").textContent = "";
  try {
    const p = readProfile();
    if (p.stocks > Math.max(0, p.savings))
      throw new Error("株式・投信は金融資産の合計以下にしてください。");
    game = createGame(
      p,
      p.scenario,
      crypto.getRandomValues(new Uint32Array(1))[0],
      ...Array(22).fill(0),
      new FormData(e.currentTarget).get("era"),
      0,
    );
    remember = $("remember").checked;
    showGame(true, true);
  } catch (error) {
    $("form-error").textContent = error.message;
  }
});
const CAREER_PRESETS = {
  newgrad: {
    label: "新卒ITエンジニア（22歳）",
    profile: { age: 22, region: "metro", job: "tech", income: 380, savings: 80, stocks: 20, monthlyCost: 12, housing: "rent", rent: 8, ai: "daily", priority: "work", gender: "undisclosed", household: "solo", companyType: "small", workModel: "services", rank: "staff", company: "合成テック社（架空）", retirementAge: 65, pension: 170, tone: "realistic", partner: "solo", children: 0, childrenWish: "undecided" },
  },
  domestic: {
    label: "国内大手・自社サービス（30歳）",
    profile: { age: 30, region: "metro", job: "tech", income: 620, savings: 700, stocks: 250, monthlyCost: 14, housing: "rent", rent: 10, ai: "daily", priority: "work", gender: "undisclosed", household: "solo", companyType: "large", workModel: "product", rank: "lead", company: "国内大手プラットフォーム社（架空）", retirementAge: 65, pension: 190, tone: "realistic", partner: "unspecified", children: 0, childrenWish: "undecided" },
  },
  foreign: {
    label: "外資系テック（32歳・ハイリスク高年収）",
    profile: { age: 32, region: "metro", job: "tech", income: 920, savings: 1200, stocks: 500, monthlyCost: 18, housing: "rent", rent: 14, ai: "daily", priority: "work", gender: "undisclosed", household: "solo", companyType: "foreign", workModel: "product", rank: "lead", company: "外資系クラウド社（架空）", retirementAge: 65, pension: 200, tone: "realistic", partner: "unspecified", children: 0, childrenWish: "undecided" },
  },
  family: {
    label: "家族と地方都市（35歳・持ち家）",
    profile: { age: 35, region: "city", job: "office", income: 520, partnerIncome: 220, savings: 800, stocks: 200, monthlyCost: 22, housing: "own", homeValue: 3200, mortgage: 2400, mortgageYears: 25, mortgageRate: 1.4, rent: 0, ai: "sometimes", priority: "people", gender: "undisclosed", household: "care", companyType: "large", workModel: "inhouse", rank: "lead", company: "地方メーカー本社（架空）", retirementAge: 65, pension: 220, tone: "realistic", partner: "partner", children: 1, childStage: "young", childrenWish: "two" },
  },
};
for (const button of document.querySelectorAll(".preset-chip")) {
  button.addEventListener("click", () => {
    const preset = CAREER_PRESETS[button.dataset.preset];
    if (!preset) return;
    game = createGame(preset.profile, "steady", crypto.getRandomValues(new Uint32Array(1))[0]);
    remember = false;
    showGame(true, true);
    toast(`${preset.label}で開始しました。保存はオフです。`);
  });
}
$("random-start-button")?.addEventListener("click", () => {
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  const rolled = randomJapaneseProfile(seed);
  game = createGame(rolled.profile, "steady", seed);
  remember = false;
  showGame(true, true);
  toast(`🎲 ランダム人生：${rolled.label}で開始しました！`);
});
$("demo-button").addEventListener("click", () => {
  game = createGame(
    {
      age: 30,
      region: "city",
      job: "people",
      income: 500,
      savings: 500,
      stocks: 150,
      monthlyCost: 12,
      housing: "rent",
      rent: 7,
      ai: "sometimes",
      priority: "balance",
      gender: "undisclosed",
      household: "solo",
      companyType: "small",
      company: "サンプル商店（架空）",
      pension: 180,
    },
    "steady",
    7612026,
  );
  remember = false;
  showGame(true, true);
  toast("架空の人物で体験中。保存はオフです。");
});
$("resume-button").addEventListener("click", () => {
  if (savedGame) {
    game = savedGame;
    remember = true;
    $("remember").checked = true;
    showGame(true);
  }
});
$("delete-save").addEventListener("click", removeSave);
$("game-delete-save").addEventListener("click", removeSave);
$("back-setup").addEventListener("click", () => {
  if (generating) return;
  revision++;
  clearTimeout(timelineTimer);
  $("game").hidden = true;
  $("setup").hidden = false;
  readStoredGame();
  $("profile-section").scrollIntoView({ behavior: "instant" });
});
$("undo-button").addEventListener("click", () => {
  if (!game.decisions.length || generating) return;
  lastJourney = null;
  const reflections = game.reflections,
    seen = game.careerSeen;
  const length = previousDirectionStep(game),
    blocks = game.directionBlocks?.filter(([, end]) => end <= length),
    scenes = Object.fromEntries(
      Object.entries(game.scenes).filter(([k]) => Number(k) <= length),
    );
  game = replay(
    game.profile,
    game.scenario,
    game.seed,
    game.decisions.slice(0, length),
    scenes,
    false,
    game.dynamicFrom,
    game.worldFrom,
    game.retirementFrom,
    game.careLeaveSalaryFrom,
    game.prepayFrom,
    game.debtRepayFrom,
    game.salaryCapFrom,
    game.incidentFrom,
    game.careerPathFrom,
    game.careerEndFrom,
    game.payRealismFrom,
    game.lifeRealismFrom,
    game.offersFrom,
    game.paceFrom,
    game.reemploymentPayFrom,
    game.driftFrom,
    game.familyFrom,
    game.growthFrom,
    game.cycleFrom,
    game.spendFrom,
    game.oddsFrom,
    game.lifeEventsFrom,
    blocks,
    game.era,
    game.payTypeFrom,
    game.switchPayFrom,
    game.switchPayAgeFrom,
    game.wageRealismFrom,
    game.statsV2From,
  );
  const reached = new Set(careerMilestones(game).map((m) => m.id));
  game.reflections = Object.fromEntries(Object.entries(reflections).filter(([id]) => reached.has(id)));
  game.careerSeen = careerSeenUntil({ careerSeen: seen }, game.decisions.length);
  bookSeen = bookBaseline(game);
  revision++;
  resetTimeline();
  renderGame();
  void maybeGenerateScene();
  moveToStory();
});
$("compare-button").addEventListener("click", openComparison);
function updateProfileVisibility() {
  const f = $("profile-form"),
    detailed = profileLevel !== "quick",
    advanced = profileLevel === "advanced";
  const occupation = f.elements.occupation.value;
  const working = !["student", "notWorking"].includes(occupation);
  const own = f.elements.housing.value === "own";
  $("quick-fields").hidden = detailed;
  $("quick-summary").hidden = detailed;
  $("profile-standard").hidden = !detailed;
  $("profile-advanced").hidden = !advanced;
  $("child-stage-field").hidden = Number(f.elements.children.value) === 0;
  $("home-fields").hidden = !own;
  $("rent-field").hidden = own;
  for (const el of f.querySelectorAll("[data-loan-field]"))
    el.hidden = !own || Number(f.elements.mortgage.value) <= 0;
  $("company-field").hidden = !working;
  $("industry-field").hidden = !working;
  for (const el of f.querySelectorAll("[data-company-config]"))
    el.hidden = !working || occupation === "independent";
  $("company-research-panel").hidden =
    !detailed || !working || !$("company-name").value.trim();
  $("company-search").disabled =
    !detailed ||
    !working ||
    !$("company-name").value.trim() ||
    $("company-search").textContent.includes("調べています");
  for (const el of f.querySelectorAll("input,select,textarea"))
    // The inferred region stays part of FormData while its control is hidden.
    el.disabled = el.id === "region" ? !detailed : !!el.closest("[hidden]");
  $("quick-start").textContent = detailed
    ? "この私で、はじめる ↗"
    : "この設定ですぐ始める ↗";
}
function updateBudget() {
  updateProfileVisibility();
  const values = readProfile();
  const fmt = (n) => Number(n).toLocaleString("ja-JP");
  const netWorth =
    values.savings + (values.housing === "own" ? values.homeValue - values.mortgage : 0);
  const startLabel = `${values.age}歳・${REGIONS[values.region].label}・${values.job === "other" ? "仕事は未指定（その他）" : JOBS[values.job].label}でスタート。`;
  $("quick-summary").textContent = profileLevel === "quick"
    ? `${startLabel}年収${values.income}万円・資産${values.savings}万円など、年代と地域から決めたゲーム用の目安を使います。`
    : values.housing === "own"
      ? `${startLabel}年収${fmt(values.income)}万円・純資産${fmt(netWorth)}万円（金融資産${fmt(values.savings)}万＋不動産${fmt(values.homeValue)}万−ローン${fmt(values.mortgage)}万）。`
      : `${startLabel}年収${fmt(values.income)}万円・金融資産${fmt(values.savings)}万円で開始します。`;
  $("budget-summary").textContent = values.housing === "own"
    ? `このゲームの初期設定：年収 ${values.income}万円、金融資産 ${values.savings}万円（うち株式 ${values.stocks}万円）＋ 不動産 ${values.homeValue}万円 − 住宅ローン ${values.mortgage}万円 ＝ 純資産 ${netWorth}万円、生活費 ${values.monthlyCost}万円/月 ＋ 持ち家の維持・返済費。未入力はゲーム用の仮値です。実際の資産を入力する必要はありません。`
    : `このゲームの初期設定：年収 ${values.income}万円、金融資産 ${values.savings}万円（うち株式 ${values.stocks}万円）、生活費 ${values.monthlyCost}万円/月 ＋ 家賃 ${values.rent}万円/月。未入力はゲーム用の仮値です。実際の資産を入力する必要はありません。`;
}
for (const [id, occupation] of Object.entries(OCCUPATIONS)) {
  const option = node("option", occupation.label);
  option.value = id;
  $("occupation").append(option);
}
for (const [id, label] of Object.entries(PROFILE_INDUSTRIES)) {
  const option = node("option", label);
  option.value = id;
  $("industry").append(option);
}
for (const button of document.querySelectorAll("[data-profile-level]")) {
  button.addEventListener("click", () => {
    profileLevel = button.dataset.profileLevel;
    for (const b of document.querySelectorAll("[data-profile-level]"))
      b.setAttribute("aria-pressed", String(b === button));
    $("form-error").textContent = "";
    updateBudget();
  });
}
for (const id of ["quick-age-band", "quick-region"])
  $(id).addEventListener("change", updateBudget);
function knowledgeItem(fact) {
  const item = node("p"),
    link = node(
      fact.url ? "a" : "span",
      `${fact.source} / 確認 ${fact.checkedAt}`,
    );
  if (fact.url) {
    link.href = fact.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  }
  item.append(
    node(
      "b",
      `${fact.kind === "game-rule" ? "ゲームの仮定" : fact.year} / ${fact.title}`,
    ),
    node("br"),
    node("span", fact.detail + " "),
    link,
  );
  return item;
}
function renderKnowledge() {
  const catalog = $("knowledge-catalog");
  catalog.replaceChildren();
  for (const [kind, title] of [
    ["history", "過去の観測・出来事"],
    ["game-rule", "ゲーム独自の仮定"],
  ]) {
    catalog.append(node("h4", title));
    knowledgeCatalog
      .filter((r) => r.kind === kind)
      .forEach((r) => { catalog.append(knowledgeItem(r)); });
  }
  const selected = $("knowledge-selected");
  selected.replaceChildren();
  if (game) {
    const refs = knowledgeFor(game, { catalog: knowledgeCatalog });
    const entries = [...refs.historical, ...refs.rules];
    $("knowledge-selected-title").textContent =
      `${game.year}年のあなたに関連する資料 · ${entries.length}件`;
    entries.forEach((r) => { selected.append(knowledgeItem(r)); });
  }
}
renderKnowledge();
$("knowledge-status").textContent =
  `内蔵の知識 ${knowledgeCatalog.length}件を利用中。端末内のDBを準備しています。`;
loadKnowledge().then((loaded) => {
  knowledgeCatalog = loaded.catalog;
  const counts = (kind) =>
    knowledgeCatalog.filter((r) => r.kind === kind).length;
  $("knowledge-status").textContent =
    `${loaded.storage === "indexeddb" ? "端末内の知識DBに保存済み" : "端末でDB保存を利用できないため、内蔵資料を使用中"} · 歴史${counts("history")}件 / ゲームの仮定${counts("game-rule")}件 · ${KNOWLEDGE_REVISION}`;
  renderKnowledge();
});
$("monthly-cost").addEventListener("input", () => {
  customCost = true;
});
function regionCosts(region, household = "solo") {
  return {
    monthlyCost: Math.round(
      ((12 * REGIONS[region].cost) / 17) *
      { solo: 1, shared: 1.5, care: 1.8 }[household] * 10,
    ) / 10,
    rent: { metro: 9, city: 7, rural: 5 }[region],
  };
}
function suggestedCost() {
  const costs = regionCosts($("region").value, $("household").value);
  $("profile-form").elements.rent.placeholder = `未入力なら仮の${costs.rent}万円`;
  if (!customCost) $("monthly-cost").value = String(costs.monthlyCost);
  updateBudget();
}
function updateMunicipalityRegion() {
  const text = $("municipality").value.trim(),
    inferred = regionFromMunicipality(text);
  if (!manualRegion) $("region").value = inferred ?? "city";
  $("region-field").hidden = !regionRevealed;
  $("region-inference-text").textContent = `${
    manualRegion || inferred ? "" : text ? "市区町村から判定できないため、" : "市区町村が未入力のため、"
  }家賃・生活費は「${REGIONS[$("region").value].label}」の目安で計算します`;
  suggestedCost();
}
$("municipality").addEventListener("input", () => {
  manualRegion = false;
  updateMunicipalityRegion();
});
$("change-region").addEventListener("click", () => {
  regionRevealed = true;
  updateMunicipalityRegion();
  $("region").focus();
});
$("region").addEventListener("change", () => {
  manualRegion = true;
  updateMunicipalityRegion();
});
$("household").addEventListener("change", suggestedCost);
$("profile-form").addEventListener("input", updateBudget);
$("profile-form").addEventListener("change", updateBudget);
for (const id of [
  "company-summary",
  "company-name",
  "company-sector",
  "company-url",
])
  $(id).addEventListener("input", () => {
    companyURLResearchRevision++;
    $("company-confirmed").checked = false;
    $("research-status").textContent =
      "会社情報を変更しました。内容を確認し、「物語に反映する」をチェックしてください。";
  });
$("company-name").addEventListener("input", () => {
  companyResearchRevision++;
  $("company-candidates").replaceChildren();
  companySources = [];
  $("company-summary").value = "";
  $("company-sources").replaceChildren();
  $("company-confirmed").checked = false;
  $("research-status").textContent = "会社名から候補を検索してください。";
  $("company-research-panel").open = false;
  updateBudget();
});
$("company-confirmed").addEventListener("change", () => {
  if (
    $("company-confirmed").checked &&
    (!$("company-summary").value.trim() || !companySources.length)
  ) {
    $("company-confirmed").checked = false;
    $("research-status").textContent =
      "先に会社の候補を選び、出典のある会社情報を取得してください。";
    return;
  }
  $("research-status").textContent = $("company-confirmed").checked
    ? "✓ この会社情報を物語に反映します。"
    : "会社名のみで開始します。事業・特徴の情報は物語に反映しません。";
});
document.querySelector(".company-research").hidden = true;
$("company-name").addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    $("company-search").click();
  }
});
$("research-button").addEventListener("click", async () => {
  const button = $("research-button"),
    current = ++companyURLResearchRevision,
    requestedURL = $("company-url").value;
  button.disabled = true;
  $("research-status").textContent = "指定した公開ページを取得しています。";
  try {
    const { facts } = await api("/api/company", {
      url: requestedURL,
    });
    if (
      current !== companyURLResearchRevision ||
      requestedURL !== $("company-url").value
    )
      return;
    $("company-summary").value = facts.summary;
    companySources = facts.sources;
    $("company-sources").replaceChildren();
    for (const source of companySources) {
      const a = node(
        "a",
        `${source.title || source.url} / 取得日 ${source.checkedAt}`,
      );
      a.href = source.url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      $("company-sources").append(a);
    }
    $("company-confirmed").checked = false;
    $("research-status").textContent =
      "本文を取得しました。内容と会社の一致を確認し、必要に応じて編集してください。";
  } catch (error) {
    if (
      current === companyURLResearchRevision &&
      requestedURL === $("company-url").value
    )
      $("research-status").textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
function resetCareerResearch() {
  careerResearchRevision++;
  careerSources = [];
  $("career-candidates").replaceChildren();
  $("career-summary").value = "";
  $("career-confirmed").checked = false;
  $("career-research-status").textContent = "";
}
function openCareer(mode) {
  if (!game || game.ended || generating || isRetiredAt(game)) return;
  careerMode = mode;
  const scout = mode === "switch" && pendingCareerOffer(game)?.id === "scout";
  resetCareerResearch();
  $("career-title").textContent =
    mode === "startup"
      ? "まだない仕事を、自分でつくる。"
      : scout ? "届いたスカウトを、検討する。" : "次は、どこで働こう。";
  $("career-intro").textContent =
    mode === "startup"
      ? "事業を選ぶだけで始められます。名前をつけるのは任意です。"
      : scout
        ? `${game.year}年に応答できるスカウトです。AIが考える企業と役割を比べ、会社を選ぶと転職します。閉じて元の4択を選ぶこともできます。採用や好条件を保証する話ではありません。`
        : `${game.year}年の分岐。会社と役割の組み合わせが、その後の物語と収支を変えます。`;
  $("career-job-fields").hidden = mode !== "switch";
  $("career-venture-fields").hidden = mode !== "startup";
  $("career-error").textContent = "";
  $("career-name").value = "";
  $("career-url").value = "";
  $("career-type").value = "unknown";
  $("career-offer-section").hidden = mode !== "switch";
  $("career-form").hidden = mode === "switch";
  $("career-manual-toggle").setAttribute("aria-expanded", "false");
  if (careerDraft?.revision !== revision) careerError = "";
  renderCareerOffers();
  $("career-role").replaceChildren();
  $("career-sector").replaceChildren();
  const unknown = node("option", "わからない");
  unknown.value = "unknown";
  $("career-sector").append(unknown);
  for (const [id, job] of Object.entries(JOBS)) {
    const o = node("option", job.label);
    o.value = id;
    $("career-sector").append(o);
    if (!["other", "independent"].includes(id))
      $("career-role").append(o.cloneNode(true));
  }
  $("career-role").value = ["other", "independent"].includes(game.employer.role)
    ? "people"
    : game.employer.role;
  $("career-venture").replaceChildren();
  for (const [id, v] of Object.entries(VENTURES)) {
    const o = node(
      "option",
      `${v.label}${game.cash < v.setup ? "（資金不足）" : ""}`,
    );
    o.value = id;
    o.disabled = game.cash < v.setup;
    $("career-venture").append(o);
  }
  $("career-venture").value = Object.keys(VENTURES).find(
    (id) => game.cash >= VENTURES[id].setup,
  );
  $("venture-name").value = "";
  renderCareer();
  $("career-dialog").showModal();
  if (mode === "switch" && aiReady() && careerDraft?.revision !== revision)
    void generateCareerChoices();
}
async function generateCareerChoices() {
  if (!game || game.ended || isRetiredAt(game) || generating) return;
  if (!aiReady()) {
    $("career-dialog").close();
    openAISettings();
    return;
  }
  const current = revision;
  careerGenerating = true;
  careerError = "";
  generating = true;
  generationStarted = performance.now();
  generationTimer = setInterval(renderAITiming, 1000);
  renderGame();
  renderCareerOffers();
  try {
    const result = await api("/api/scene", {
      save: encodeSave({ ...game, reflections: {} }),
      cloudConsent: true,
      choiceVersion: 1,
      mode: "career",
    });
    aiState = result.accounting;
    if (current === revision) {
      careerDraft = { revision: current, scene: result.scene };
      game = recordCareerSeen(
        game,
        result.scene.options
          .filter((o) => o.decision?.id === "switch")
          .map((o) => o.decision.name),
      );
      persist();
    }
  } catch (error) {
    if (current === revision)
      careerError = `転職の4択を作れませんでした。${error.message}`;
    try {
      await status();
    } catch {}
  } finally {
    clearInterval(generationTimer);
    careerGenerating = false;
    generating = false;
    renderGame();
    renderCareerOffers();
  }
}
$("career-generate").addEventListener("click", generateCareerChoices);
$("career-dialog").addEventListener("close", () => {
  if (game && pendingCareerOffer(game)?.id === "scout" && !timelineRevealing())
    $("choices").querySelector('[data-offer="scout"]')?.focus();
});
function takeCareerDecision(decision) {
  if (generating || timelineRevealing() || !availableChoices(game).includes(decisionId(decision)))
    throw new Error("今の状態では選べません。");
  $("career-dialog").close();
  commitChoice(decision);
}
function renderCareerOffers() {
  const container = $("career-offers");
  container.replaceChildren();
  const currentRevision = revision;
  if (careerMode !== "switch") return;
  const generated =
    careerDraft?.revision === revision ? careerDraft.scene : null;
  $("career-generation-status").textContent = careerGenerating
    ? "AIがプロフィール・仕事の形・直前の結果から、企業と役割を考えています…"
    : generated
      ? "AIが作った4択です。企業名・職務の提案は未確認のゲーム内設定で、実際の求人ではありません。" +
        (game.decisions.length >= (game.switchPayFrom ?? 0) ? "実際の転職では、年収が1割以上増えた人が29%、1割以上減った人が22%です（厚生労働省 令和6年雇用動向調査）。" : "")
      : careerError || "AIが、あなたの経験・関心・暮らしから4つの道を考えます。";
  if (careerGenerating || !generated) return;
  if (typeof switchPayStatsForAge === "function" && game.decisions.length >= (game.switchPayFrom ?? 0)) {
    const s = switchPayStatsForAge(game.age);
    const statBox = node("div", undefined, "switch-age-stats");
    const upPct = Math.round(s.up * 100), flatPct = Math.round(s.flat * 100), downPct = Math.round(s.down * 100);
    statBox.append(node("p", `【公的統計の目安】${s.label}の転職後賃金変動（令和6年雇用動向調査）`, "switch-age-title"));
    const bar = node("div", undefined, "switch-age-bar");
    bar.setAttribute?.("aria-hidden", "true");
    for (const [cls, pct] of [["up", upPct], ["flat", flatPct], ["down", downPct]]) {
      const seg = node("span", undefined, `switch-age-seg is-${cls}`);
      if (seg.style) seg.style.width = `${pct}%`;
      bar.append(seg);
    }
    statBox.append(bar, node("p", `増加 ${upPct}% · 変わらない ${flatPct}% · 減少 ${downPct}%（個人の結果を予測するものではありません）`, "field-note"));
    if (game.decisions.length >= (game.wageRealismFrom ?? 0))
      statBox.append(node("p", "未経験職種への転身や外資系・成果連動の企業では、スキルや適性次第で減収になることもあります（厚生労働省 令和6年雇用動向調査・国内転職市場傾向を参考）。", "field-note"));
    container.append(statBox);
  }
  const offers = generated.options.map((o) => ({
        label: o.label,
        company: o.id === "switch" ? o.decision.name : game.employer.name,
        kind: o.decision.candidateKind,
        work: o.decision.proposal ?? o.decision.intent ?? o.label,
        reason: o.reason,
        tradeoff: o.hint,
        decision: o.decision,
      }));
  for (const offer of offers) {
    const card = node("article", undefined, "career-offer");
    const button = node("button", undefined, "career-offer-button");
    button.type = "button";
    button.disabled = generating || timelineRevealing();
    button.append(
      node("small", offer.label, "career-offer-label"),
      node("strong", offer.company),
      node("span", offer.work),
    );
    const treatment = game.decisions.length >= game.payTypeFrom && offer.decision.id === "switch" ? payTypeLabel(offer.decision) : "";
    if (treatment) {
      const note = node("small", treatment);
      note.title = "ゲーム上の待遇タイプ。実在企業の評価ではありません";
      button.append(note);
    }
    if (typeof compareEmployerTraits === "function" && game.decisions.length >= game.payTypeFrom && offer.decision.id === "switch") {
      const diff = compareEmployerTraits(game.employer, offer.decision);
      const chips = node("div", undefined, "choice-risk-pills");
      if (diff.pay === "up") chips.append(node("span", "給与上限 ↑現職より高め", "risk-pill is-good"));
      else if (diff.pay === "down") chips.append(node("span", "給与上限 ↓やや低め", "risk-pill is-caution"));
      if (diff.stability === "up") chips.append(node("span", "雇用安定 ↑高め", "risk-pill is-good"));
      else if (diff.stability === "down") chips.append(node("span", "雇用安定 ↓変動あり", "risk-pill is-caution"));
      if (diff.load === "lighter") chips.append(node("span", "メンタル負担 ↓軽め", "risk-pill is-good"));
      else if (diff.load === "heavier") chips.append(node("span", "メンタル負担 ↑重め", "risk-pill is-high"));
      if (chips.childElementCount) button.append(chips);
    }
    button.addEventListener("click", () => {
      if (revision !== currentRevision || generating) return;
      try {
        takeCareerDecision(offer.decision);
      } catch (error) {
        toast(error.message);
      }
    });
    appendChoiceForecast(button, offer.decision);
    card.append(button);
    const details = node("details", undefined, "career-offer-details");
    details.append(
      node("summary", "経験との接点・気になる点"),
      node("p", offer.reason),
      node("p", offer.tradeoff),
    );
    if (offer.kind === "fictional")
      card.append(node("small", "この世界で生まれた架空の企業"));
    else if (offer.kind === "real")
      card.append(node("small", "AIが挙げた候補。実在・事業・職務は未確認"));
    card.append(details);
    container.append(card);
  }
}
$("career-manual-toggle").addEventListener("click", () => {
  $("career-form").hidden = !$("career-form").hidden;
  $("career-manual-toggle").setAttribute(
    "aria-expanded",
    String(!$("career-form").hidden),
  );
});
$("career-compare-button").addEventListener("click", () => {
  if (!game || game.ended || isRetiredAt(game) || generating) return;
  openCareer("switch");
});
function renderCareer() {
  const preview = $("career-preview");
  preview.replaceChildren();
  $("career-future").textContent =
    careerMode === "switch"
      ? game.year < 2036
        ? "2036年以降は、この世界で生まれた架空の企業もAIの候補に加わります。"
        : "AIの候補には、この世界で生まれた架空の企業も含まれます。"
      : "転職すると自分の事業から離れます。退職すると運営と事業収入を止めます。事業売却益は仮定しません。";
  if (careerMode === "startup") {
    const v = VENTURES[$("career-venture").value];
    preview.append(node("b", "自分が起こす架空の事業"), node("p", v.detail));
    $("career-cost").textContent =
      `手元現金 ${money(game.cash)}万円 / 初期費用 ${v.setup}万円 ＋ 年間運営費 ${v.overhead}万円。初年の事業収入は今の労働収入の30〜85%を基準に変動（収入ゼロなら年120万円を基準）。以後もAIの需要・競争と経験で上下します。すべてゲームの仮定です。`;
  } else {
    preview.append(
      node("b", "入力した企業への、架空の転職"),
      node(
        "p",
        "会社名だけでは事業内容を判断しません。公開情報を加えると、確認した事業分野もその後に反映します。",
      ),
    );
    for (const s of careerSources) {
      const a = node("a", `${s.title || s.url} / 取得 ${s.checkedAt}`);
      a.href = s.url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      preview.append(a);
    }
    $("career-cost").textContent =
      "移行費用30万円。収入は現在の労働収入・経験・職種変更・年ごとの偶然から上下します。会社のタイプと事業分野が、以後のAIの影響を変えます。職種変更時は移行の負担があり、収入ゼロなら仮の年180万円を基準にします。実際の募集や年収データは使っていません。";
  }
}
$("career-venture").addEventListener("change", () => {
  resetCareerResearch();
  renderCareer();
});
for (const id of ["career-name", "career-url"])
  $(id).addEventListener("input", () => {
    resetCareerResearch();
    renderCareer();
  });
for (const id of ["career-summary", "career-sector"])
  $(id).addEventListener("input", () => {
    $("career-confirmed").checked = false;
  });
$("career-research").addEventListener("click", async () => {
  const button = $("career-research"),
    rev = ++careerResearchRevision;
  button.disabled = true;
  $("career-research-status").textContent =
    "指定した公開ページを取得しています。";
  try {
    const { facts } = await api("/api/company", { url: $("career-url").value });
    if (rev !== careerResearchRevision) return;
    careerSources = facts.sources;
    $("career-summary").value = facts.summary;
    $("career-confirmed").checked = false;
    $("career-research-status").textContent =
      "取得元と企業の一致・内容を確認してからチェックしてください。";
    renderCareer();
  } catch (e) {
    if (rev === careerResearchRevision)
      $("career-research-status").textContent = e.message;
  } finally {
    button.disabled = false;
  }
});
$("career-form").addEventListener("submit", (e) => {
  e.preventDefault();
  try {
    if (generating || !availableChoices(game).includes(careerMode))
      throw new Error("今の状態では選べません。");
    let decision;
    if (careerMode === "startup") {
      decision = {
        id: "startup",
        venture: $("career-venture").value,
        name:
          $("venture-name").value.trim() ||
          {
            ai: "つなぐAI相談室",
            studio: "灯りゲーム工房",
            community: "まちの手サポート",
            agriculture: "みのり循環農園",
          }[$("career-venture").value],
      };
    } else {
      decision = {
        id: "switch",
        target: "custom",
        role: $("career-role").value,
      };
      if (!$("career-name").value.trim())
        throw new Error("転職先の企業名を入力してください。");
      const summary = $("career-summary").value.trim();
      if (
        summary &&
        (!$("career-confirmed").checked || !careerSources.length)
      )
        throw new Error(
          "公開ページを取得し、企業と内容の一致を確認してください。資料なしでも企業名だけで進められます。",
        );
      Object.assign(decision, {
        name: $("career-name").value,
        companyType: $("career-type").value,
        facts: summary
          ? {
              summary,
              sector: $("career-sector").value,
              confirmed: true,
              sources: careerSources,
            }
          : null,
      });
    }
    takeCareerDecision(decision);
  } catch (error) {
    $("career-error").textContent = error.message;
  }
});
function sourceLinks(container, sources) {
  container.replaceChildren();
  for (const source of sources) {
    const a = node(
      "a",
      `${source.title || source.url} / 取得 ${source.checkedAt}`,
    );
    a.href = source.url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    container.append(a);
  }
}
function setupNameSearch(career = false) {
  let autoIndustry = "";
  if (!career) $("industry").addEventListener("change", () => { autoIndustry = ""; });
  const button = $(career ? "career-search" : "company-search"),
    name = $(career ? "career-name" : "company-name"),
    list = $(career ? "career-candidates" : "company-candidates"),
    message = $(career ? "career-research-status" : "research-status");
  button.addEventListener("click", async () => {
    const prefix = career ? "career" : "company";
    const originalLabel = button.textContent;
    const rev = career ? ++careerResearchRevision : ++companyResearchRevision;
    let requestedName = name.value,
      loading = false;
    const current = () =>
      rev === (career ? careerResearchRevision : companyResearchRevision) &&
      name.value === requestedName &&
      (career || (profileLevel !== "quick" && !$("company-field").hidden));
    button.disabled = true;
    button.textContent = "調べています…";
    if (!career) {
      companyURLResearchRevision++;
      $("company-research-panel").hidden = false;
      $("company-research-panel").open = true;
    }
    list.replaceChildren();
    $(prefix + "-confirmed").checked = false;
    $(prefix + "-summary").value = "";
    if (career) careerSources = [];
    else {
      companySources = [];
      $("company-sources").replaceChildren();
    }
    message.textContent = "企業名から会社情報と公式サイトを探しています…";
    async function load(candidate) {
      if (!current() || loading) return;
      loading = true;
      const candidateButtons = [...list.querySelectorAll("button")],
        researchRevision = career ? 0 : ++companyURLResearchRevision,
        requestedURL = $(prefix + "-url").value;
      const canApply = () => current() && (career || (
        researchRevision === companyURLResearchRevision &&
        requestedURL === $(prefix + "-url").value
      ));
      for (const el of candidateButtons) el.disabled = true;
      message.textContent = `${candidate.name}の公開ページを取得しています…`;
      try {
        let facts;
        let directoryOnly = hosted || !candidate.url;
        const publicFacts = () => ({
          summary: candidate.overview || candidate.description,
          sector: candidate.sector ?? "unknown", industry: candidate.industry ?? "",
          sources: [candidate.overviewSource ?? { url: candidate.directoryURL, title: `${candidate.name} / Wikidataの会社概要（公式本文は未取得）`, checkedAt: new Date().toISOString().slice(0, 10) }],
        });
        if (directoryOnly) {
          facts = {
            ...publicFacts(),
            summary: candidate.overview || candidate.description,
            sector: candidate.sector ?? "unknown",
            sources: candidate.overviewSource ? [candidate.overviewSource] : [
              {
                url: candidate.directoryURL,
                title: `${candidate.name} / Wikidataの会社概要（公式本文は未取得）`,
                checkedAt: new Date().toISOString().slice(0, 10),
              },
            ],
          };
        } else {
          try { ({ facts } = await api("/api/company", { url: candidate.url, name: candidate.name })); }
          catch (error) { if (!candidate.overview) throw error; facts = publicFacts(); directoryOnly = true; }
        }
        if (!canApply()) return;
        // Identity was explicitly accepted by the player.
        name.value = requestedName = candidate.name;
        const selectedURL = !directoryOnly ? facts.sources?.[0]?.url ?? candidate.url : candidate.url;
        $(prefix + "-url").value = selectedURL ?? "";
        $(prefix + "-summary").value = facts.summary;
        $(prefix + "-sector").value = facts.sector && facts.sector !== "unknown" ? facts.sector : candidate.sector ?? "unknown";
        if (!career && (!$("industry").value || $("industry").value === autoIndustry)) {
          $("industry").value = autoIndustry = Object.hasOwn(PROFILE_INDUSTRIES, facts.industry) ? facts.industry : "";
        }
        $(prefix + "-confirmed").checked = false;
        if (career) {
          careerSources = facts.sources;
          $("career-research-details").open = true;
          renderCareer();
        } else {
          companySources = facts.sources;
          sourceLinks($("company-sources"), facts.sources);
        }
        list.replaceChildren(
          node(
            "p",
            `${candidate.name} / ${candidate.description}`,
            "field-note",
          ),
        );
        const officialLink = node("a", candidate.url ? "選んだ会社の公式サイトを開く ↗" : "会社の公開情報を開く ↗");
        officialLink.href = selectedURL ?? candidate.overviewSource?.url ?? candidate.directoryURL;
        officialLink.target = "_blank";
        officialLink.rel = "noopener noreferrer";
        list.append(officialLink);
        message.textContent = directoryOnly
          ? `会社の公開概要を自動入力しました（${candidate.overviewSource ? "Wikipedia" : "Wikidata"}、公式本文は未取得）。内容を確認し、下の「物語に反映する」をチェックしてください。`
          : "公式サイトの本文を取得しました。取得元と内容を確認し、下の「物語に反映する」をチェックしてください。";
        if (!career) updateBudget();
        document.dispatchEvent?.(new Event("company-lookup-complete"));
      } catch (error) {
        if (canApply())
          message.textContent = `${error.message} URLを指定する方法も使えます。`;
      } finally {
        loading = false;
        for (const el of candidateButtons) el.disabled = false;
      }
    }
    try {
      const candidates = hosted
        ? await makeDirectorySearch({ transport: browserDirectoryText })(
            requestedName,
          )
        : (await api("/api/company/search", { name: requestedName }))
            .candidates;
      if (!current()) return;
      if (!candidates.length) {
        message.textContent =
          "候補が見つかりませんでした。略称・英語名、または「株式会社」を除いた名前でも試せます。見つからない場合は会社名だけで始められます。";
        return;
      }
      message.textContent =
        "この会社で合っていますか？ 事業と公式サイトを確認して選んでください。違う場合は会社名を直して再検索できます。";
      for (const c of candidates) {
        const card = node("article", "", "company-candidate");
        card.append(
          node("strong", c.name),
          node("p", c.match ?? "会社名の候補", "field-note"),
          node("p", c.description),
        );
        const link = node("a", c.url ? `公式サイト候補：${new URL(c.url).hostname} ↗` : "公式サイトは未登録・会社の公開情報を確認 ↗");
        link.href = c.url ?? c.overviewSource?.url ?? c.directoryURL;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        card.append(link);
        const b = node(
          "button",
          "この会社で合っています。情報を取得",
          "button secondary small",
        );
        b.type = "button";
        b.addEventListener("click", () => load(c));
        card.append(b);
        list.append(card);
      }
    } catch (error) {
      if (current()) message.textContent = error.message;
    } finally {
      button.disabled = false;
      button.textContent = originalLabel;
    }
  });
}
setupNameSearch();
setupNameSearch(true);
function renderLocalGuide() {
  const computer = $("guide-computer").value;
  const memory = Number($("guide-memory").value);
  let advice;
  if (computer === "other")
    advice =
      "このPCでは未検証です。搭載メモリに加えて、GPUの種類・VRAM・CPUで速度が大きく変わるため、Macの実測からは推奨を決められません。ダウンロード前にモデルの要件を確認してください。";
  else if (computer !== "apple" || !Number.isFinite(memory))
    advice =
      "PCの種類とメモリを選ぶと、候補を絞る目安を表示します。確認できている実測はApple M5・32GBです。";
  else if (memory <= 8)
    advice =
      "このメモリ容量での動作は未検証です。OSや他のアプリの余裕が少なくなり、小型モデルでも日本語や4択の質は別に確認が必要です。APIや手動交換も選べます。";
  else if (memory < 32)
    advice =
      "この容量での最低要件は未検証です。8B級はファイルが小さくても、日本語や最新4択の安定性を別に確認する必要があります。Gemma 4 12BはM5・32GBで確認していますが、16・24GBでの動作は確認できていません。";
  else
    advice =
      "M5・32GBではGemma 4 12B Q4_K_Mを候補にしています。最新の個人向け4択で5場面を生成できましたが、内容には誤りも残ります。Muse Glimmer 30B（約18GB）とGLM-4.7-Flash（約19GB）はローカル配布がありますが、このゲームでは未実測です。他のチップ・容量での動作は未検証です。";
  $("guide-recommendation").textContent = advice;
  const id = $("ai-local-model").value;
  let selected = "";
  if (/^qwen3\.8:27b(?:-mtp)?-q4_K_M$/.test(id))
    selected =
      "選択中の27BモデルはM5・32GBでswapが約2〜3GiB増えたため、普段のゲーム用にはおすすめしていません。モデルは自動で変更しません。";
  else if (id === "gemma4:12b-it-q4_K_M")
    selected =
      "選択中：今回比較した中でおすすめのGemma 4 12Bです。M5・32GBの最新4択で中央値41秒（37〜65秒）。OS・GPUなどもメモリを使うため、約8GBのファイルが収まるだけでは動作判断できません。";
  else if (id === "qwen3:8b")
    selected =
      "選択中：Qwen3 8Bです。最新4択では3回中2回を受け入れ、3回目は不正な返答で停止しました。旧形式の中央値19秒とは指示が違い、場面の具体性や条件の反映にも弱点があります。";
  else if (id)
    selected =
      "選択中のモデルは今回のゲーム用比較の対象外です。モデル名やファイル容量だけでは、日本語の質・速さ・必要メモリは判断できません。";
  $("guide-selected-model").textContent = selected;
}
for (const id of ["guide-computer", "guide-memory", "ai-local-model"])
  $(id).addEventListener("change", renderLocalGuide);
renderLocalGuide();
async function refreshModels() {
  const rev = ++modelListRevision,
    provider = $("ai-provider").value;
  const type = selectedConnectionType();
  const local = ["ollama", "lmstudio"].includes(provider);
  const subscription = ["codex-cli", "claude-cli", "agy-cli"].includes(provider);
  $("ai-advanced-options").open = provider === "custom";
  $("ai-setup-guide").textContent = !type
    ? "まずは上の3つからつなぎ方を選んでください。Antigravity・ChatGPT・Claudeを契約中なら「サブスク（CLI）」、無料で試すなら「PC内（ローカル）」が手軽です。"
    : type === "subscription" && !provider
      ? "使うCLIを選んでください。普段ログイン済みの公式CLIならAPIキー不要ですぐ使えます。"
      : provider === "agy-cli"
        ? "手順：① Antigravity（agy）にログイン済みならOK → ② モデルを選んで下の「接続を確認して使う」を押すだけ。"
        : provider === "codex-cli"
          ? "手順：① ターミナルで codex にログイン済みならOK → ② モデルを選んで下の「接続を確認して使う」を押すだけ。"
          : provider === "claude-cli"
            ? "手順：① ターミナルで claude にログイン済みならOK → ② モデルを選んで下の「接続を確認して使う」を押すだけ。"
            : type === "local" && !provider
              ? "PCで起動しているローカルAI（Ollama / LM Studio）を選んでください。完全無料・外部送信なしです。"
              : local
                ? `手順：① PCで${provider === "ollama" ? "Ollama" : "LM Studio"}を起動 → ② 下のモデルを選んで「接続を確認して使う」を押すだけ（完全無料）。`
                : type === "api" && !provider
                  ? "使うAPIサービスを選んでください。APIキーはこの起動中のみメモリに保持し、保存しません。"
                  : "手順：① APIキーを入力（保存しません） → ② 同意にチェックして「接続を確認して使う」を押します。上限や単価は下の詳細設定で変更できます。";
  $("subscription-note").hidden = !subscription;
  $("api-cost-note").hidden = local || subscription || !provider;
  for (const id of ["ai-base-url", "ai-key", "ai-input-rate", "ai-output-rate", "ai-usd-cap"]) {
    $(id).closest("label").hidden = local || subscription || !provider;
    $(id).disabled = local || subscription || !provider;
  }
  $("ai-request-cap").max = local || subscription ? "5000" : "300";
  $("local-model-field").hidden = !local;
  $("manual-model-field").hidden = local || subscription || !provider;
  $("subscription-model-field").hidden = !subscription;
  $("model-list-controls").hidden = !local;
  $("ai-model").disabled = local || subscription || !provider;
  $("ai-local-model").disabled = !local;
  $("ai-subscription-model").disabled = !subscription;
  $("ai-submit").disabled = aiTesting || !provider || !selectedConnectionType();
  if (subscription) {
    const selected = $("ai-model").value;
    $("ai-subscription-model").replaceChildren();
    for (const id of aiState?.subscriptionModels?.[provider] ?? []) {
      const option = node("option", id);
      option.value = id;
      $("ai-subscription-model").append(option);
    }
    if ((aiState?.subscriptionModels?.[provider] ?? []).includes(selected)) $("ai-subscription-model").value = selected;
  }
  if (!local) return;
  // The server's unverified default (qwen3:8b) is not a choice the player
  // made, so it must not hide the recommended model when that is installed.
  // A model saved in this browser for this provider still wins.
  const saved = readAISettings();
  const previous = $("ai-local-model").value || (aiState?.ready ? aiState.model : "") ||
    (saved?.provider === provider && typeof saved.model === "string" ? saved.model : "");
  $("ai-local-model").replaceChildren();
  renderLocalGuide();
  $("model-list-status").textContent =
    "ダウンロード済みモデルを読み込んでいます…";
  $("refresh-models").disabled = true;
  try {
    const { models } = await api("/api/ai/models", { provider });
    if (rev !== modelListRevision) return;
    for (const m of models) {
      const o = node(
        "option",
        `${m.id}${m.size ? `（${(m.size / 1e9).toFixed(1)} GB）` : ""}`,
      );
      o.value = m.id;
      $("ai-local-model").append(o);
    }
    if (models.some((m) => m.id === previous))
      $("ai-local-model").value = previous;
    else if (models.some((m) => m.id === "gemma4:12b-it-q4_K_M"))
      $("ai-local-model").value = "gemma4:12b-it-q4_K_M";
    renderLocalGuide();
    $("model-list-status").textContent = models.length
      ? `${models.length}個のモデルから選べます。ダウンロードや課金は行いません。`
      : "ダウンロード済みモデルがありません。Ollama等でモデルを取得した後、この一覧を更新してください。";
  } catch (error) {
    if (rev === modelListRevision)
      $("model-list-status").textContent = error.message;
  } finally {
    if (rev === modelListRevision) $("refresh-models").disabled = false;
  }
}
$("refresh-models").addEventListener("click", refreshModels);
const presets = {
  ollama: ["http://127.0.0.1:11434", "qwen3:8b", 0, 0],
  lmstudio: ["http://127.0.0.1:1234/v1", "local-model", 0, 0],
  "codex-cli": ["https://chatgpt.com", "gpt-6.1-sol", 0, 0],
  "claude-cli": ["https://claude.ai", "sonnet", 0, 0],
  "agy-cli": ["https://antigravity.google", "gemini-4-hydrogen-low", 0, 0],
  openai: ["https://api.openai.com/v1", "gpt-6-luna", 0.1, 0.5],
  gemini: ["https://generativelanguage.googleapis.com/v1beta/openai", "gemini-2.5-flash", 0.15, 0.6],
  openrouter: ["https://openrouter.ai/api/v1", "openrouter/free", 0, 0],
};
const providerChoices = {
  local: [["ollama", "Ollama"], ["lmstudio", "LM Studio"]],
  subscription: [
    ["agy-cli", "Antigravity CLI（Gemini / Claude）"],
    ["codex-cli", "Codex CLI（ChatGPT）"],
    ["claude-cli", "Claude Code"],
  ],
  api: [["openai", "OpenAI API"], ["gemini", "Gemini API"], ["openrouter", "OpenRouter"], ["custom", "OpenAI互換API"]],
};
function connectionType(provider) {
  return Object.keys(providerChoices).find((type) => providerChoices[type].some(([id]) => id === provider)) ?? "";
}
function selectedConnectionType() {
  return ["local", "subscription", "api"].find((type) => $("ai-type-" + type).checked) ?? "";
}
function selectConnectionType(type, provider = "") {
  for (const id of ["local", "subscription", "api"]) $("ai-type-" + id).checked = id === type;
  $("ai-provider").replaceChildren();
  const empty = node("option", type ? "接続先を選んでください" : "接続方式を先に選んでください");
  empty.value = "";
  $("ai-provider").append(empty);
  for (const [id, label] of providerChoices[type] ?? []) {
    const option = node("option", label);
    option.value = id;
    $("ai-provider").append(option);
  }
  $("ai-provider").disabled = !type;
  $("ai-provider").value = provider;
}
for (const type of ["local", "subscription", "api"]) $("ai-type-" + type).addEventListener("change", () => {
  selectConnectionType(type);
  $("ai-key").value = "";
  $("ai-consent").checked = false;
  $("ai-request-cap").value = type === "api" ? 100 : 1000;
  renderConsent();
  void refreshModels();
});
function readAISettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(aiSettingsKey) ?? "null");
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return null;
    // Older settings forced every subscription to at most 20 calls.
    if (!saved.type && ["codex-cli", "claude-cli", "agy-cli"].includes(saved.provider) && saved.requestCap <= 20)
      saved.requestCap = 1000;
    return saved;
  } catch {
    return null;
  }
}
function cloudChoice() {
  const provider = $("ai-provider").value;
  if (!provider || ["ollama", "lmstudio"].includes(provider)) return false;
  if (provider !== "custom") return true;
  try {
    return !["127.0.0.1", "localhost"].includes(
      new URL($("ai-base-url").value).hostname,
    );
  } catch {
    return true;
  }
}
function renderConsent() {
  $("ai-consent-label").hidden = !cloudChoice();
  $("ai-consent").disabled = !cloudChoice();
}
async function openAISettings(required = false) {
  try {
    await status();
    if (serverStale) throw new Error(staleNotice);
    $("ai-required-note").hidden = !required;
    if (!hosted) {
      const saved = aiState.ready ? null : readAISettings();
      const source = saved && (Object.hasOwn(presets, saved.provider) || saved.provider === "custom") ? saved : aiState.ready ? aiState : {};
      selectConnectionType(connectionType(source.provider), source.provider ?? "");
      for (const [field, key] of [
        ["ai-model", "model"],
        ["ai-base-url", "baseURL"],
        ["ai-input-rate", "inputRate"],
        ["ai-output-rate", "outputRate"],
        ["ai-usd-cap", "usdCap"],
        ["ai-request-cap", "requestCap"],
      ])
        $(field).value = source[key] ?? aiState[key] ?? "";
      $("ai-request-cap").value = source.requestCap ?? (connectionType(source.provider) === "api" ? 100 : 1000);
      $("ai-local-model").value = source.model ?? "";
      $("ai-base-url").readOnly = $("ai-provider").value !== "custom";
      $("ai-consent").checked = cloudConsented;
      renderConsent();
    }
    $("ai-error").textContent = "";
    $("ai-key").value = "";
    if (!$("ai-dialog").open) $("ai-dialog").showModal();
    if (!hosted) void refreshModels();
  } catch (error) {
    pendingStart = null;
    toast(error.message);
  }
}
$("ai-settings-button").addEventListener("click", () => openAISettings());
$("ai-setup-button").addEventListener("click", () => openAISettings());
$("ai-dialog").addEventListener("close", () => {
  pendingStart = null;
});
$("ai-base-url").addEventListener("input", renderConsent);
$("ai-provider").addEventListener("change", () => {
  const preset = presets[$("ai-provider").value];
  $("ai-request-cap").value = selectedConnectionType() === "api" ? 100 : 1000;
  $("ai-test-status").textContent = "";
  if (preset) {
    $("ai-base-url").value = preset[0];
    $("ai-model").value = preset[1];
    $("ai-input-rate").value = preset[2];
    $("ai-output-rate").value = preset[3];
  }
  $("ai-base-url").readOnly = $("ai-provider").value !== "custom";
  $("ai-key").value = "";
  $("ai-consent").checked = false;
  renderConsent();
  void refreshModels();
});
async function configureAI(settings) {
  if (aiTesting) throw new Error("接続を確認しています。完了までお待ちください。");
  aiTesting = true;
  $("ai-submit").disabled = true;
  $("ai-type-choice").disabled = true;
  $("ai-test-status").textContent = "接続を確認しています…AIに短い文章を作ってもらっています";
  try {
    await status();
    if (serverStale) throw new Error(staleNotice);
    const data = await api("/api/ai/config", settings);
    aiState = data.ai;
    if (!aiState.ready || !aiState.verifiedAt) throw new Error("AIの生成を確認できませんでした。");
    cloudConsented = Boolean(aiState.cloud && settings.consent);
    const { apiKey, ...remembered } = settings;
    try { localStorage.setItem(aiSettingsKey, JSON.stringify(remembered)); } catch {}
    $("ai-test-status").textContent = `✓ ${aiState.model} の生成を確認しました（${Number(aiState.verificationSeconds ?? 0).toFixed(1)}秒）`;
    return aiState;
  } catch (error) {
    if (aiState) aiState.ready = false;
    $("ai-test-status").textContent = "";
    throw error;
  } finally {
    aiTesting = false;
    $("ai-submit").disabled = serverStale || !selectedConnectionType() || !$("ai-provider").value;
    $("ai-type-choice").disabled = false;
    renderAI();
  }
}
$("ai-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (aiTesting) return;
  $("ai-error").textContent = "";
  try {
    const type = selectedConnectionType(), provider = $("ai-provider").value;
    if (!type || connectionType(provider) !== type) throw new Error("接続方式と接続先を選んでください。");
    if (cloudChoice() && !$("ai-consent").checked)
      throw new Error("クラウドのAIへ送る内容への同意を入れてください。PC内のAI（Ollama・LM Studio）なら外部へ送りません。");
    await configureAI({
      type, provider,
      model: type === "local" ? $("ai-local-model").value : type === "subscription" ? $("ai-subscription-model").value : $("ai-model").value,
      baseURL: $("ai-base-url").value,
      apiKey: type === "api" ? $("ai-key").value : "",
      inputRate: type === "api" ? Number($("ai-input-rate").value) : 0,
      outputRate: type === "api" ? Number($("ai-output-rate").value) : 0,
      usdCap: Number($("ai-usd-cap").value) || 1,
      requestCap: Number($("ai-request-cap").value),
      consent: cloudChoice() && $("ai-consent").checked,
    });
    const start = pendingStart;
    $("ai-dialog").close();
    toast($("ai-test-status").textContent);
    if (start) start();
    else if (game && !$("game").hidden) {
      generationError = "";
      renderGame();
      void maybeGenerateScene();
    }
  } catch (error) {
    $("ai-error").textContent = error.message;
  } finally {
    $("ai-key").value = "";
  }
});
// Local AI and subscription CLIs need no secret, so the last working choice
// is reconnected on load. API keys are never stored and must be re-entered.
async function restoreAI() {
  if (hosted) return;
  const saved = readAISettings();
  if (serverStale) return;
  if (aiState?.ready && !["ollama", "lmstudio", "codex-cli", "claude-cli", "agy-cli"].includes(aiState.provider)) {
    // An API key can stay in the running server, but is never persisted in the browser.
    if (!saved || saved.provider !== aiState.provider || saved.model !== aiState.model || aiState.cloud && !saved.consent) return;
    try { await configureAI({ ...saved, apiKey: "" }); }
    catch (error) { $("ai-setup-status").textContent = error.message; }
    return;
  }
  if (
    !saved ||
    !["ollama", "lmstudio", "codex-cli", "claude-cli", "agy-cli"].includes(saved.provider)
  )
    return;
  try {
    const { consent, ...settings } = saved;
    if (["codex-cli", "claude-cli", "agy-cli"].includes(saved.provider) && !consent) return;
    await configureAI({ ...settings, consent });
  } catch (error) {
    renderAI();
    $("ai-setup-status").textContent = error.message;
    $("ai-error").textContent = error.message;
  }
}
function downloadSave(raw, filename) {
  const url = URL.createObjectURL(
      new Blob([raw], { type: "application/json" }),
    ),
    a = node("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function exportSave(currentGame) {
  if (!currentGame) return;
  try {
    downloadSave(
      encodeSave(currentGame),
      `unwritten-life-save-${new Date().toISOString().slice(0, 10)}.json`,
    );
  } catch {
    toast("セーブを書き出せませんでした。");
  }
}
function finishSaveImport() {
  if (!pendingImportedGame) return;
  if (generating) {
    toast("AIの生成が終わってからセーブを読み込んでください。");
    return;
  }
  if ($("game").hidden) remember = $("remember").checked;
  game = pendingImportedGame;
  pendingImportedGame = null;
  $("save-import-dialog").close();
  showGame(true);
  toast("セーブを読み込みました。");
}
async function importSaveFile(file) {
  const current = ++saveImportRevision;
  pendingImportedGame = null;
  if (!file) return;
  try {
    if (generating)
      throw new Error("AIの生成が終わってからセーブを読み込んでください。");
    if (file.size > 1024 * 1024)
      throw new Error("ファイルが大きすぎます。1 MB以下のセーブを選んでください。");
    let imported;
    try {
      imported = decodeSave(await file.text());
    } catch {
      throw new Error(
        "セーブを読み込めませんでした。書き出したJSONファイルか、データが壊れていないか確認してください。",
      );
    }
    if (current !== saveImportRevision) return;
    pendingImportedGame = imported;
    if (game || savedGame) {
      $("save-import-description").textContent =
        `${imported.year}年・${imported.age}歳のセーブに置き換えます。現在の物語を残す場合は、先にセーブを書き出してください。`;
      $("save-import-dialog").showModal();
    } else finishSaveImport();
  } catch (error) {
    if (current === saveImportRevision) toast(error.message);
  }
}
$("export-save").addEventListener("click", () => exportSave(savedGame));
$("game-export-save").addEventListener("click", () => exportSave(game));
for (const id of ["import-save", "game-import-save"])
  $(id).addEventListener("click", () => {
    if (generating) {
      toast("AIの生成が終わってからセーブを読み込んでください。");
      return;
    }
    $("import-save-file").click();
  });
$("import-save-file").addEventListener("change", async () => {
  const file = $("import-save-file").files[0];
  $("import-save-file").value = "";
  await importSaveFile(file);
});
$("save-import-confirm").addEventListener("click", finishSaveImport);
$("save-import-dialog").addEventListener("close", () => {
  pendingImportedGame = null;
});
$("export-corrupt-save").addEventListener("click", () => {
  if (!corruptSave) return;
  try {
    downloadSave(corruptSave, "unwritten-life-save-recovery.json");
  } catch {
    toast("元データを書き出せませんでした。");
  }
});
$("export-legacy").addEventListener("click", () => {
  try {
    const raw = localStorage.getItem("unwritten-life:v1");
    if (!raw) return;
    downloadSave(raw, "unwritten-life-v1-backup.json");
  } catch {
    toast("書き出せませんでした。");
  }
});
if (hosted) {
  $("ai-form").hidden = true;
  $("ai-description").textContent =
    "このスマホ版は、あなた専用のOpenAI接続で毎年の場面と選択肢を自動で作ります。プロフィールと選択履歴をOpenAIへ送ります。累計の見積り上限$5まで。自動再試行はしません。セーブはこの端末内です。";
  for (const id of ["research-button", "career-research"])
    if ($(id)) $(id).hidden = true;
  for (const el of document.querySelectorAll("[data-pc-only]"))
    el.hidden = true;
}
const revealSetting = $("text-reveal-setting");
let savedReveal = null;
try { savedReveal = localStorage.getItem("unwritten-life:text-reveal"); } catch {}
revealSetting.checked = revealEnabled(savedReveal, matchMedia("(prefers-reduced-motion: reduce)").matches);
let finishReveal = () => {};
revealSetting.addEventListener("change", () => {
  try { localStorage.setItem("unwritten-life:text-reveal", revealSetting.checked ? "on" : "off"); } catch {}
  if (!revealSetting.checked) finishReveal();
});
function animateBody(element, value) {
  const chars = Array.from(value);
  element.setAttribute("aria-label", value);
  const visual = document.createElement("span");
  visual.setAttribute("aria-hidden", "true");
  element.replaceChildren(visual);
  let stopped = false;
  const start = performance.now();
  finishReveal = () => { stopped = true; visual.textContent = value; };
  function tick(now) {
    if (stopped || !element.isConnected) return;
    const count = revealCount(chars.length, now - start);
    visual.textContent = chars.slice(0, count).join("");
    if (count < chars.length) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}
$("event-card").addEventListener("click", () => finishReveal());
document.addEventListener("keydown", (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.repeat || document.querySelector("dialog[open]") ||
      event.target.closest("input, textarea, select, [contenteditable]")) return;
  const choices = $("choices");
  if (choices.hidden || !choices.getClientRects().length) return;
  if (["Enter", " "].includes(event.key)) finishReveal();
  const buttons = [...choices.querySelectorAll("button[data-choice]:not(:disabled)")];
  // Shortcuts apply only when nothing else has focus or focus is on the choices,
  // so links, summaries and page scrolling keep their normal behaviour.
  const idle = event.target === document.body || event.target === document.documentElement ||
    [$("event-card"), $("direction-review"), $("timeline")].includes(event.target);
  if (/^[1-4]$/.test(event.key) && (idle || choices.contains(event.target))) {
    const button = buttons[Number(event.key) - 1];
    if (button) { event.preventDefault(); button.click(); }
  } else if (["ArrowUp", "ArrowDown"].includes(event.key) && choices.contains(event.target) && buttons.length) {
    const at = buttons.indexOf(event.target.closest("button")), step = event.key === "ArrowDown" ? 1 : -1;
    event.preventDefault();
    buttons[(at + step + buttons.length) % buttons.length].focus();
  }
});
readStoredGame();
initProfileGuide({getAIInfo:()=>({provider:aiState?.provider,model:aiState?.model,baseURL:aiState?.baseURL}),extractProfile:async(text,cloudConsent,signal)=>{const result=await api(hosted?"/api/scene":"/api/profile",hosted?{mode:"profile",text,cloudConsent,choiceVersion:1}:{text,cloudConsent},{signal});if(result.accounting){aiState=result.accounting;renderAI();}return result;}});
loadBook();
updateMunicipalityRegion();
status()
  .then(restoreAI)
  .catch((error) => {
    $("ai-status").textContent = error.message;
    $("ai-setup-status").textContent = error.message;
  });

if (!hosted) setInterval(() => { if (!aiTesting) void status().catch(() => {}); }, 5000);
