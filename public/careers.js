// Public business descriptions are dated evidence. Simulation coefficients live
// in engine.js and are game assumptions, never company pay or hiring estimates.

// Presentation only: one tile for each completed annual record. A tile describes
// the year's main activity, not an inferred employment contract or achievement.
export const CAREER_STATES = Object.freeze({
  employed: { label: "仕事", icon: "■" },
  change: { label: "転職", icon: "↗" },
  promoted: { label: "昇格・社内異動", icon: "▲" },
  learning: { label: "学び", icon: "+" },
  venture: { label: "事業", icon: "◆" },
  rest: { label: "休養・ケア・求職", icon: "~" },
  retired: { label: "退職後", icon: "○" },
});
export function careerMap(game) {
  let retired = game.profile.age >= game.profile.retirementAge;
  let working = !["student", "notWorking"].includes(game.profile.occupation);
  return game.history.map((record) => {
    retired ||= record.choice === "retire" || record.age >= game.profile.retirementAge;
    if (["switch", "startup", "opportunity"].includes(record.choice)) working = true;
    const state = retired ? "retired"
      : record.choice === "switch" ? "change"
        : ["promote", "transfer", "internalVenture"].includes(record.choice) && record.outcome?.kind === "success" ? "promoted"
        : ["learn", "studyDaily", "demonstrate"].includes(record.choice) ? "learning"
          // Easing off while still paid is a working year (2026-10-22: a
          // résumé showed 15 rest years, most of them at work or the business).
          : ["rest", "recover"].includes(record.choice) && record.salary > 0 && record.employer?.kind !== "seeking"
            ? record.employer?.kind === "venture" ? "venture" : "employed"
          : ["rest", "careLeave", "recover"].includes(record.choice) || record.employer?.kind === "seeking" ? "rest"
            : record.employer?.kind === "venture" ? "venture"
              : !working ? (game.profile.occupation === "student" ? "learning" : "rest")
                : "employed";
    return {
      year: record.year, age: record.age, choice: record.choiceLabel, state,
      ...CAREER_STATES[state],
    };
  });
}

export const CAREER_QUESTIONS = Object.freeze({
  "age-30": "これからの仕事で、大切にしたいことは？",
  "age-40": "積み重ねた経験を、次は何に使いたい？",
  "age-50": "この先も続けたい仕事や、人とのつながりは？",
  "age-60": "働く時間と、自分の時間。これからどう過ごしたい？",
  retirement: "仕事に一区切り。これからの暮らしに持っていきたいものは？",
});
// Milestones refer to arrival at a year, unlike map tiles (completed years).
// Starting at a milestone does not interrupt setup. Legacy saves have no backlog
// of questions: the UI only asks for the milestone at the current step.
export function careerMilestones(game) {
  const start = game.profile.age, length = game.decisions.length;
  const milestones = [30, 40, 50, 60]
    .filter((age) => age > start && age <= start + length)
    .map((age) => ({ id: `age-${age}`, age, step: age - start }));
  if (start < game.profile.retirementAge) {
    const explicit = game.history.findIndex((h) => h.choice === "retire" || h.age >= game.profile.retirementAge);
    const automatic = Math.max(game.profile.retirementAge - start, game.retirementFrom ?? 0);
    const step = Math.min(explicit < 0 ? Infinity : explicit + 1, automatic);
    if (step > 0 && step <= length) {
      const sameYear = milestones.findIndex((m) => m.step === step);
      if (sameYear >= 0) milestones.splice(sameYear, 1);
      milestones.push({ id: "retirement", age: start + step, step });
    }
  }
  return milestones.sort((a, b) => a.step - b.step)
    .map((m) => ({ ...m, year: game.year - length + m.step, question: CAREER_QUESTIONS[m.id] }));
}
export function pendingCareerReflection(game) {
  return careerMilestones(game).find((m) => m.step === game.decisions.length &&
    !Object.hasOwn(game.reflections ?? {}, m.id)) ?? null;
}

export function careerRecord(game) {
  const map = careerMap(game), tenures = [];
  const yearsByState = Object.fromEntries(Object.keys(CAREER_STATES).map((key) => [key, 0]));
  for (const [i, h] of game.history.entries()) {
    const state = map[i].state;
    yearsByState[state]++;
    const nonworking = h.employer?.kind === "initial" && ["student", "notWorking"].includes(game.profile.occupation);
    const employer = state === "retired" ? "退職後の暮らし"
      : nonworking ? (game.profile.occupation === "student" ? "学びを中心に過ごす" : "仕事を離れて過ごす")
        : h.employer?.kind === "initial" && h.employer.name === "いまの職場" ? "最初の勤務先"
        : h.employer?.name ?? "勤務先の記録なし";
    const role = state === "retired" || nonworking || h.employer?.kind === "seeking" ? null : h.employer?.role ?? null;
    const kind = state === "retired" ? "retired" : nonworking ? "nonworking" : h.employer?.kind ?? "unknown";
    const inside = role && h.position && ["initial", "real", "fictional", "legacy"].includes(kind);
    const rank = inside && h.position.rank !== "unspecified" ? h.position.rank : null;
    const unit = inside ? h.position.unit || null : null;
    const last = tenures.at(-1);
    if (last && last.employer === employer && last.role === role && last.kind === kind &&
      last.rank === rank && last.unit === unit) {
      last.to = h.year;
      last.years++;
    } else tenures.push({ from: h.year, to: h.year, years: 1, employer, role, kind, rank, unit });
  }
  const turningPoints = new Set(["switch", "startup", "opportunity", "retire", "closeBusiness", "pivot", "expand", "demonstrate", "negotiate", "careLeave", "promote", "transfer", "internalVenture"]);
  const decisions = game.history.filter((h, i) => i === 0 || turningPoints.has(h.choice))
    .map((h) => ({ year: h.year, age: h.age, label: h.choiceLabel }));
  const reflections = careerMilestones(game).filter((m) => game.reflections?.[m.id])
    .map((m) => ({ ...m, text: game.reflections[m.id] }));
  return { map, tenures, yearsByState, decisions, reflections };
}
// An unknown starting stage with no promotion reads as a career fact, not as
// a missing form field (2026-10-22: the résumé showed 役職は未入力).
export const peakRankLabel = (rank, ranks) =>
  rank === "unspecified" ? "昇格の記録なし" : ranks[rank]?.label ?? "記録なし";
// A story that ends without a career end is a death; before 70 it is sudden
// (2026-10-22: 「44歳、物語が完結した」 did not say what had happened).
export const deathHeadline = (age) =>
  age < 70 ? `${age}歳で、思いがけず人生の幕が下りた。` : `${age}歳で、人生の幕を閉じた。`;
export const yearSpan = (from, to) => from === to ? `${from}年` : `${from}〜${to}年`;
export const COMPANY_DISCOVERY_NOTE = "AIが挙げた候補です。実在・事業・募集・給与は確認していません。気になった会社は公式サイトなどで確かめてください。";

// Read-only projection of saved suggestions. Unknown metadata is not evidence
// that a company exists; a fictional label always wins when records disagree.
export function discoveredCompanies(game) {
  const object = (value) => value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const clean = (value, max) => {
    if (typeof value !== "string") return null;
    const text = value.trim();
    return text && text.length <= max && !/[\u0000-\u001f\u007f\u2028\u2029]/u.test(text) ? text : null;
  };
  const g = object(game), profile = object(g.profile);
  const excluded = new Set();
  const exclude = (raw) => { const name = clean(raw, 60); if (name) excluded.add(employerKey(name)); };
  exclude(profile.company);
  exclude(object(g.employer).name);
  for (const h of Array.isArray(g.history) ? g.history : []) {
    const e = object(object(h).employer);
    if (!["seeking", "venture", "legacy"].includes(e.kind)) exclude(e.name);
  }
  const seen = object(g.careerSeen), scenes = object(g.scenes);
  const turns = [...new Set([...Object.keys(seen), ...Object.keys(scenes)])]
    .filter((key) => /^(?:0|[1-9]\d{0,2})$/.test(key) && Number(key) <= 110 &&
      (!Array.isArray(g.decisions) || Number(key) <= g.decisions.length))
    .sort((a, b) => Number(a) - Number(b));
  const companies = new Map();
  const add = (raw, turn, decision = {}) => {
    const name = clean(raw, 60);
    if (!name) return;
    const key = employerKey(name);
    if (!key || excluded.has(key)) return;
    const proposal = clean(decision.proposal, 300);
    const fictional = decision.candidateKind === "fictional";
    if (companies.has(key)) {
      const entry = companies.get(key);
      entry.proposal ??= proposal;
      entry.fictional ||= fictional;
      return;
    }
    if (companies.size >= 12) return;
    const entry = { name, proposal, fictional };
    if (Array.isArray(g.decisions) && Number.isInteger(g.year) &&
      g.year - g.decisions.length === 2026) entry.year = 2026 + turn;
    if (Number.isInteger(profile.age) && profile.age >= 0 && profile.age + turn <= 110)
      entry.age = profile.age + turn;
    companies.set(key, entry);
  };
  for (const key of turns) {
    const turn = Number(key);
    for (const name of Array.isArray(seen[key]) ? seen[key] : []) add(name, turn);
    const options = object(scenes[key]).options;
    for (const option of Array.isArray(options) ? options : []) {
      const d = object(object(option).decision);
      if (d.id === "switch") add(d.name, turn, d);
    }
  }
  return [...companies.values()];
}

export function careerRecordText(game, roles = {}, ranks = {}) {
  const record = careerRecord(game);
  const story = lifeStory(game, ranks);
  const discoveries = discoveredCompanies(game);
  const man = (n) => `${Math.round(n).toLocaleString("ja-JP")}万円`;
  const lines = [
    "Unwritten Life / わたしの履歴書", story.headline,
    `年収 ${man(story.stats.startIncome)} → ピーク ${man(story.stats.peakIncome)} / 純資産 ${man(story.stats.startNetWorth)} → ${man(story.stats.endNetWorth)}`,
    `いちばん上の役職 ${peakRankLabel(story.stats.peakRank, ranks)} / 転職 ${story.stats.moves}回・勤めた会社 ${story.stats.employers}社 / 家族 ${story.stats.partner ? "パートナーあり" : "パートナーなし"}・子ども${story.stats.children}人 / ${story.stats.housing === "own" ? "持ち家" : "賃貸"} / 学びの時間 ${story.stats.studyHours.toLocaleString("ja-JP")}時間`,
    ...story.chapters.flatMap((c) => ["", `【${c.label}】`, ...c.events.map((e) => `${e.year}年・${e.age}歳 ${e.text}`)]),
    "", "勤務先と役割",
    `${game.profile.age}歳から${game.age}歳まで・${game.decisions.length}年間。ゲーム内の架空の経歴で、実際の職務経歴を証明するものではありません。`,
    ...record.tenures.map((t) => `${yearSpan(t.from, t.to)}（${t.years}年） ${t.employer}${t.role ? " / " + (roles[t.role]?.label ?? t.role) : ""}${t.rank && t.rank !== "unspecified" ? " / " + (ranks[t.rank]?.label ?? t.rank) : ""}${t.unit ? "（" + t.unit + "）" : ""}`),
    "", "この人生で出会った会社", COMPANY_DISCOVERY_NOTE,
    ...(discoveries.length ? discoveries.flatMap((company) => [
      `${company.name}${company.fictional ? "（架空）" : ""}`,
      ...(company.proposal ? [`  ${company.proposal}`] : []),
    ]) : ["転職先の候補は挙がりませんでした。"]),
    "", "一年の主な活動（重複なし）",
    ...Object.entries(record.yearsByState).map(([key, years]) => `${CAREER_STATES[key].label}：${years}年`),
    "", "節目の一行",
    ...(record.reflections.length ? record.reflections.map((r) => `${r.year}年・${r.age}歳${r.id === "retirement" ? "（退職）" : ""} ${r.text}`) : ["記録なし"]),
    "", "キャリアマップ（1マスが1年）",
  ];
  for (let i = 0; i < record.map.length; i += 10) {
    const row = record.map.slice(i, i + 10);
    lines.push(`${row[0].year}〜${row.at(-1).year}年（${row[0].age}〜${row.at(-1).age}歳） ${row.map((t) => t.icon).join(" ")}`);
  }
  lines.push(Object.values(CAREER_STATES).map((s) => `${s.icon} ${s.label}`).join(" / "));
  return lines.join("\n");
}

// Employers offered by earlier versions. New candidates are always generated by
// AI from the player's inputs; these entries only let older saves replay.
export const LEGACY_EMPLOYERS = Object.freeze({
  microsoft: {
    name: "Microsoft",
    kind: "real",
    sector: "tech",
    companyType: "large",
    summary:
      "クラウド、開発者向けの製品やサービス、AIアシスタントCopilotを提供。",
    url: "https://www.microsoft.com/en-us/about",
    checkedAt: "2026-10-17",
  },
  toyota: {
    name: "トヨタ自動車",
    kind: "real",
    sector: "physical",
    companyType: "large",
    summary: "自動車の生産・販売を主な事業とする。",
    url: "https://global.toyota/en/company/profile/overview/",
    checkedAt: "2026-10-17",
  },
  nintendo: {
    name: "任天堂",
    kind: "real",
    sector: "creative",
    companyType: "large",
    summary: "家庭用レジャー機器の製造・販売を事業とする。",
    url: "https://www.nintendo.co.jp/corporate/outline/index.html",
    checkedAt: "2026-10-17",
  },
  layerx: {
    name: "LayerX",
    kind: "real",
    sector: "tech",
    companyType: "small",
    summary:
      "バクラク事業で、経費精算・請求書受取などバックオフィス業務を支援するAIエージェントを提供。",
    url: "https://jobs.layerx.co.jp/business/bakuraku/",
    checkedAt: "2026-10-17",
  },
  nttdata: {
    name: "NTTデータ",
    aliases: ["株式会社NTTデータ", "NTT DATA"],
    kind: "real",
    sector: "tech",
    companyType: "large",
    summary: "国内で公共・社会基盤、金融、法人向けなどのITサービスを展開する。",
    url: "https://www.nttdata.com/jp/ja/about-us/profile/",
    checkedAt: "2026-10-17",
  },
  mizuho: {
    name: "みずほ銀行",
    aliases: ["株式会社みずほ銀行", "Mizuho Bank"],
    kind: "real",
    sector: "office",
    companyType: "large",
    summary: "預金、貸出、為替などの銀行業務を提供する。",
    url: "https://www.mizuhobank.co.jp/company/info/profile/index.html",
    checkedAt: "2026-10-17",
  },
  chugai: {
    name: "中外製薬",
    aliases: ["中外製薬株式会社", "Chugai", "Chugai Pharmaceutical"],
    kind: "real",
    sector: "care",
    companyType: "large",
    summary: "医療用医薬品の研究・開発などを行う製薬企業。",
    url: "https://www.chugai-pharm.co.jp/profile/index.html",
    checkedAt: "2026-10-17",
  },
  machi: {
    name: "まちケア・ロボティクス",
    kind: "fictional",
    sector: "care",
    companyType: "small",
    availableFrom: 2036,
    summary:
      "架空の2036年設立企業。地域のケアと生活支援ロボットを組み合わせる。",
  },
  orbit: {
    name: "オービット循環工房",
    kind: "fictional",
    sector: "physical",
    companyType: "small",
    availableFrom: 2036,
    summary:
      "架空の2036年設立企業。AIと小型工場で、地域の修理・資源循環を支える。",
  },
  memory: {
    name: "灯りメモリー・スタジオ",
    kind: "fictional",
    sector: "creative",
    companyType: "small",
    availableFrom: 2041,
    summary:
      "架空の2041年設立企業。人の体験をもとに、AIと共に新しい物語や遊びをつくる。",
  },
});
export const VENTURES = Object.freeze({
  ai: {
    label: "AIで地域や企業の困りごとを解く",
    sector: "tech",
    setup: 60,
    overhead: 24,
    detail: "小さく受託から始める。AIの普及で需要も競争も変わる。",
  },
  studio: {
    label: "創作・ゲームのスタジオをつくる",
    sector: "creative",
    setup: 100,
    overhead: 36,
    detail: "作品と顧客を育てる。制作道具の進歩と価格競争に向き合う。",
  },
  agriculture: {
    label: "小さな農園・地域の食の事業を始める",
    sector: "physical",
    setup: 140,
    overhead: 48,
    detail:
      "架空の小規模農園。顧客づくりに加え、気候や物流の影響も受ける。設備・規模・費用はゲーム用の仮定。",
  },
  community: {
    label: "地域の暮らしを支える事業をつくる",
    sector: "care",
    setup: 180,
    overhead: 60,
    detail: "人との信頼を軸に、小さな生活支援サービスを始める。",
  },
});
export const WORK_MODELS = Object.freeze({
  unknown: "まだ指定しない",
  product: "自社サービス・自社製品を育てる",
  services: "受託開発・SI・顧客の案件を支える",
  inhouse: "事業会社の社内IT・業務部門",
  public: "公共・非営利の仕事",
  self: "自営・フリーランス",
});
// Detailed labels map to the existing broad game roles; they add narrative
// context, not new or evidence-based pay/AI coefficients.
export const OCCUPATIONS = Object.freeze(
  Object.fromEntries(
    [
      ["software", "ソフトウェア・アプリ開発", "tech"],
      ["infrastructure", "インフラ・クラウド・SRE", "tech"],
      ["security", "セキュリティ", "tech"],
      ["data", "データ分析・AI・機械学習", "tech"],
      ["hardware", "機械・電気・ハードウェア設計", "tech"],
      ["research", "研究・開発", "tech"],
      ["product", "商品企画・プロダクト管理", "creative"],
      ["design", "デザイン・UX・映像制作", "creative"],
      ["writing", "編集・執筆・翻訳", "creative"],
      ["marketing", "マーケティング・広告", "marketing"],
      ["pr", "広報・PR", "marketing"],
      ["sales", "営業・事業開発", "people"],
      ["support", "顧客支援・カスタマーサクセス", "people"],
      ["teaching", "教育・研修・講師", "people"],
      ["service", "接客・販売・飲食", "people"],
      ["hr", "人事・採用・組織開発", "office"],
      ["accounting", "経理・財務・金融専門職", "office"],
      ["legal", "法務・総務・行政事務", "office"],
      ["office", "一般事務・業務支援", "office"],
      ["medical", "医療・保健", "care"],
      ["care", "介護・福祉", "care"],
      ["manufacturing", "製造・生産・品質管理", "physical"],
      ["logistics", "物流・運輸・配送", "physical"],
      ["construction", "建設・設備・保守", "physical"],
      ["agriculture", "農業・林業・漁業", "physical"],
      ["management", "経営・事業運営", "independent"],
      ["independent", "自営・フリーランス", "independent"],
      ["student", "学生・学習が中心", "other"],
      ["notWorking", "求職中・休職中・仕事以外が中心", "other"],
      ["other", "その他（下に自由に書けます）", "other"],
    ].map(([id, label, job]) => [id, { label, job }]),
  ),
);
export const PROFILE_INDUSTRIES = Object.freeze({
  software: "IT・ソフトウェア・インターネット",
  services: "SI・ITサービス・コンサルティング",
  finance: "銀行・証券・保険・金融",
  manufacturing: "製造・自動車・電機",
  health: "医薬品・医療機器・バイオ",
  medical: "医療・介護・福祉サービス",
  retail: "小売・卸売・EC",
  media: "広告・メディア・エンタメ",
  education: "教育・研究機関",
  logistics: "運輸・物流・倉庫",
  property: "建設・不動産・住宅",
  energy: "エネルギー・インフラ・通信",
  hospitality: "旅行・宿泊・飲食",
  agriculture: "農林水産・食品",
  public: "官公庁・自治体・非営利",
  professional: "専門サービス・士業・人材",
  other: "その他",
});
export function workContext(game) {
  const explicit =
    game.employer.workModel ??
    (game.employer.kind === "initial" ? game.profile.workModel : "unknown");
  const model = Object.hasOwn(WORK_MODELS, explicit) ? explicit : "unknown";
  return {
    model,
    description: WORK_MODELS[model],
    basis:
      model === "unknown"
        ? "不明。職種や会社名だけで断定しない"
        : game.employer.proposal
          ? "ゲーム内の仮定"
          : "本人の入力",
    proposal: game.employer.proposal ?? null,
    startingWork: {
      occupation: OCCUPATIONS[game.profile.occupation]?.label ?? null,
      jobDetail: game.profile.jobDetail || null,
      industry: PROFILE_INDUSTRIES[game.profile.industry] ?? null,
      note: "開始時点の本人入力。転職・開業後の現職の詳細ではなく、能力の証拠でもない。",
    },
    ...(game.employer.kind === "initial"
      ? {
          occupation: OCCUPATIONS[game.profile.occupation]?.label ?? null,
          jobDetail: game.profile.jobDetail || null,
          industry: PROFILE_INDUSTRIES[game.profile.industry] ?? null,
          profileBasis:
            "本人が入力した開始時の仕事。企業の確認済み資料や能力の証拠ではない。",
        }
      : {}),
    note: "会社の規模、業界、仕事の形、職種・専門は別の軸。同じエンジニアでも一律の候補にしない。",
  };
}
function companyName(name) {
  return name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/株式会社|[\s・.,（）()]/g, "");
}
function careerIdentity(name) {
  return Object.values(LEGACY_EMPLOYERS).find((c) =>
    [c.name, ...(c.aliases ?? [])].some(
      (n) => companyName(n) === companyName(name),
    ),
  );
}
export function employerKey(name) {
  return companyName(careerIdentity(name)?.name ?? name);
}

// Browser company search never fetches a URL supplied by a user or directory.
export async function browserDirectoryText(
  input,
  { maxBytes = 512000, timeout = 10000 } = {},
) {
  const url = new URL(input);
  if (
    !["https://www.wikidata.org", "https://ja.wikipedia.org"].includes(url.origin) ||
    url.pathname !== "/w/api.php" ||
    url.href.length > 4096 ||
    !(url.origin === "https://www.wikidata.org"
      ? ["wbsearchentities", "wbgetentities"].includes(url.searchParams.get("action"))
      : url.searchParams.get("action") === "parse" && url.searchParams.get("prop") === "text") ||
    url.searchParams.get("origin") !== "*" ||
    url.searchParams.has("callback") ||
    url.username ||
    url.password
  )
    throw new Error("企業検索の接続先を確認してください。");
  const response = await fetch(url.href, {
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok)
    throw new Error(
      "企業検索に接続できませんでした。時間をおいてお試しください。",
    );
  const reader = response.body.getReader(),
    chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new Error("企業情報が容量の上限を超えました。");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return { status: response.status, text: new TextDecoder().decode(bytes) };
}
// Portable directory lookup; only its fixed Wikidata API URLs are fetched.
const normalizeLookup = (s) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/株式会社|有限会社|合同会社|\(株\)|\(有\)/gu, "")
    .replace(/[\s\p{P}]/gu, "");
export function companyMetadata(tree, name = "", { directory = false } = {}) {
  const tag = (n) => String(n.tagName ?? "").toLowerCase();
  const attr = (n, key) => n.getAttribute?.(key) ?? n.attrs?.find((a) => a.name === key)?.value;
  const nodes = (root) => {
    const result = [], stack = [root];
    while (stack.length && result.length < 30000) {
      const n = stack.pop();
      if (["script", "style", "noscript", "nav", "header", "footer", "template"].includes(tag(n))) continue;
      result.push(n);
      stack.push(...Array.from(n.childNodes ?? []).reverse());
    }
    return result;
  };
  const text = (n) => nodes(n).filter((x) => x.nodeName === "#text").map((x) => x.value ?? x.textContent ?? "").join(" ").replace(/\s+/gu, " ").trim();
  const all = nodes(tree), fields = {};
  let scope = all;
  if (directory) {
    const box = all.find((n) => tag(n) === "table" && /(?:^|\s)infobox(?:\s|$)/u.test(attr(n, "class") ?? ""));
    scope = box ? nodes(box) : [];
  } else if (name) {
    scope = [];
    // A profile may list subsidiaries before or after the requested company.
    // Start at that company's explicitly labelled name, not the first table.
    const anchor = all.find((n) => {
      if (!["tr", "p"].includes(tag(n))) return false;
      const value = text(n);
      return /^(?:会社名|商号|Company name)\s/iu.test(value) && normalizeLookup(value.replace(/^(?:会社名|商号|Company name)\s*/iu, "")) === normalizeLookup(name);
    });
    if (anchor) {
      const start = all.indexOf(anchor);
      let end = all.findIndex((n, i) => i > start && (/^h[1-4]$/u.test(tag(n)) || ["tr", "p"].includes(tag(n)) && /^(?:会社名|商号|Company name)(?:\s|[:：])/iu.test(text(n))));
      if (end < 0) end = all.length;
      scope = all.slice(start, end);
    }
  }
  let website = null;
  const labels = { business: /^(?:事業内容|事業概要|業務内容|Business)$/iu, industry: /^(?:業種|業界|Industry)$/iu, formalName: /^(?:会社名|商号|Company name)$/iu };
  for (const row of scope.filter((n) => tag(n) === "tr")) {
    const cells = Array.from(row.childNodes ?? []).filter((n) => ["th", "td"].includes(tag(n)));
    if (cells.length < 2) continue;
    const label = text(cells[0]), value = text(cells[1]);
    for (const [key, pattern] of Object.entries(labels)) if (!fields[key] && pattern.test(label)) fields[key] = value.slice(0, 1200);
    if (!website && /^(?:外部リンク|公式サイト|ウェブサイト|Website|Web site)$/iu.test(label)) {
      let parent = row.parentNode, infobox = false;
      while (parent) { if (/(?:^|\s)infobox(?:\s|$)/u.test(attr(parent, "class") ?? "")) infobox = true; parent = parent.parentNode; }
      if (!infobox) continue;
      for (const a of nodes(cells[1]).filter((n) => tag(n) === "a")) {
        try { const u = new URL(attr(a, "href")); if (u.protocol === "https:" && !u.username && !u.password && !u.hash && (!u.port || u.port === "443") && u.href.length <= 2048 && !/^(?:\[|\d+\.|localhost$)/iu.test(u.hostname)) { website = u.href; break; } } catch {}
      }
    }
  }
  const parts = scope.filter((n) => n.nodeName === "#text").map((n) => (n.value ?? n.textContent ?? "").trim()).filter(Boolean);
  for (const p of scope.filter((n) => tag(n) === "p")) {
    const leaves = nodes(p).filter((n) => n.nodeName === "#text").map((n) => (n.value ?? n.textContent ?? "").trim()).filter(Boolean);
    for (const [key, pattern] of Object.entries(labels)) if (!fields[key] && leaves.length > 1 && pattern.test(leaves[0])) fields[key] = leaves.slice(1).join(" ").slice(0, 1200);
  }
  for (let i = 0; i < parts.length - 1; i++)
    for (const [key, pattern] of Object.entries(labels)) if (!fields[key] && pattern.test(parts[i]) && !Object.values(labels).some((label) => label.test(parts[i + 1]))) fields[key] = parts[i + 1].slice(0, 1200);
  const main = all.find((n) => tag(n) === "main") ?? tree;
  const intro = nodes(main).find((n) => {
    if (tag(n) !== "p" || text(n).length < 40 || name && !normalizeLookup(text(n)).includes(normalizeLookup(name))) return false;
    if (directory) for (let parent = n.parentNode; parent; parent = parent.parentNode) if (tag(parent) === "table") return false;
    return true;
  });
  if (name && fields.formalName && normalizeLookup(fields.formalName) !== normalizeLookup(name)) { delete fields.business; delete fields.industry; }
  const overview = (fields.business ? `${fields.formalName ?? name}。${fields.business}` : intro ? text(intro) : directory || name && !normalizeLookup(text(main)).includes(normalizeLookup(name)) ? "" : text(main)).slice(0, 1800);
  let sector = "unknown", industry = "";
  if (/ITインフラ|ITサービス|情報システム.*(?:構築|運用)/iu.test(fields.business ?? "")) { sector = "tech"; industry = "services"; }
  else if (/情報通信|ITサービス|ソフトウェア/iu.test(fields.industry ?? "")) { sector = "tech"; industry = /ソフトウェア/u.test(fields.industry) ? "software" : ""; }
  else if (/銀行|金融|保険|証券/u.test(fields.industry ?? "")) { sector = "office"; industry = "finance"; }
  else if (/製薬|医薬|バイオ/u.test(fields.industry ?? "")) { sector = "care"; industry = "health"; }
  return { website, overview, sector, industry, fields };
}
export function makeDirectorySearch({ transport, parseHTML = typeof document === "object" ? (html) => {
  // A template's document fragment is inert: article images, iframes and script
  // never enter the live document or create extra network requests.
  const template = document.createElement("template"); template.innerHTML = html; return template.content;
} : null } = {}) {
  async function wikidata(params) {
    const url = new URL("https://www.wikidata.org/w/api.php");
    url.search = new URLSearchParams({
      format: "json",
      origin: "*",
      ...params,
    });
    const r = await transport(url.href, { timeout: 10000, maxBytes: 512000 });
    if (r.status !== 200)
      throw new Error(
        "企業名の検索に接続できませんでした。時間をおいて再度お試しください。",
      );
    const d = JSON.parse(r.text);
    if (d.error) throw new Error("企業名を検索できませんでした。");
    return d;
  }
  return async function search(name) {
    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.length > 60 ||
      /[\u0000-\u001f\u007f]/u.test(name)
    )
      throw new Error("調べたい企業名を60文字以内で入力してください。");
    const query = normalizeLookup(name.trim());
    if (!query)
      throw new Error("「株式会社」などを除いた会社名を入力してください。");
    const params = {
      action: "wbsearchentities",
      search: name.trim(),
      language: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(
        name,
      )
        ? "ja"
        : "en",
      uselang: "ja",
      limit: "5",
      type: "item",
    };
    let result = await wikidata(params);
    // Some directory labels omit a legal suffix. At most one second search;
    // keep the readable spelling instead of sending the normalized lowercase key.
    const shortName = name
      .trim()
      .replace(/株式会社|有限会社|合同会社|[（(](?:株|有)[）)]/gu, "")
      .trim();
    if (!result.search?.length && shortName && shortName !== name.trim())
      result = await wikidata({ ...params, search: shortName });
    const hits = (Array.isArray(result.search) ? result.search : [])
      .filter((x) => /^Q\d+$/.test(x.id))
      .slice(0, 5);
    if (!hits.length) return [];
    const data = await wikidata({
      action: "wbgetentities",
      ids: hits.map((h) => h.id).join("|"),
      props: "labels|descriptions|claims|sitelinks",
      languages: "ja|en",
    });
    const candidates = [];
    let wikipediaLookups = 0;
    for (const hit of hits) {
      if (candidates.length >= 3) break;
      const entity = data.entities?.[hit.id];
      if (!entity || entity.missing !== undefined) continue;
      // A person, settlement or given name is not an employer candidate.
      const description =
        entity.descriptions?.ja?.value ??
        entity.descriptions?.en?.value ??
        hit.description ??
        "";
      if (
        !/企業|会社|法人|組織|銀行|大学|コングロマリット|メーカー|製造|持株|事業|サービス|company|corporation|business|bank|organization|enterprise|conglomerate|studio|manufacturer/iu.test(
          description,
        )
      )
        continue;
      const claims = (entity.claims?.P856 ?? []).filter(
        (c) => c.rank !== "deprecated" && !c.qualifiers?.P582,
      );
      const preferred = claims.some((c) => c.rank === "preferred")
        ? claims.filter((c) => c.rank === "preferred")
        : claims;
      const localized = [...preferred].sort(
        (a, b) =>
          Number(
            /\/(?:ja|jp|ja-jp)(?:\/|$)/i.test(
              b.mainsnak?.datavalue?.value ?? "",
            ),
          ) -
          Number(
            /\/(?:ja|jp|ja-jp)(?:\/|$)/i.test(
              a.mainsnak?.datavalue?.value ?? "",
            ),
          ),
      );
      for (const claim of localized) {
        const value = claim.mainsnak?.datavalue?.value;
        if (typeof value !== "string") continue;
        try {
          const u = new URL(value);
          // Only the HTTPS version is eligible, including old HTTP directory entries.
          if (u.protocol === "http:") u.protocol = "https:";
          if (
            u.protocol !== "https:" ||
            u.username ||
            u.password ||
            u.hash ||
            u.href.length > 2048 ||
            (u.port && u.port !== "443")
          )
            continue;
          if (candidates.some((c) => c.entityId === hit.id)) continue;
          candidates.push({
            name: String(
              entity.labels?.ja?.value ?? entity.labels?.en?.value ?? hit.label,
            ).slice(0, 60),
            url: u.href,
            description: String(description).slice(0, 180),
            directory: "Wikidataの公式サイト項目（候補）",
            known: false,
            entityId: hit.id,
            match: "外部ディレクトリの候補（会社の一致は未確認）",
            directoryURL: `https://www.wikidata.org/wiki/${hit.id}`,
            sector: "unknown",
          });
          break;
        } catch {
          /* malformed directory data is ignored */
        }
      }
      // Missing website does not mean missing company. Use only the article
      // linked by this entity, and only its explicitly labelled website field.
      if (!candidates.some((c) => c.entityId === hit.id) && parseHTML && wikipediaLookups < 2 && typeof entity.sitelinks?.jawiki?.title === "string" && entity.sitelinks.jawiki.title.length <= 200 && !/[\u0000-\u001f\u007f]/u.test(entity.sitelinks.jawiki.title)) {
        const title = entity.sitelinks.jawiki.title;
        wikipediaLookups++;
        const wikiURL = new URL("https://ja.wikipedia.org/w/api.php");
        wikiURL.search = new URLSearchParams({ action: "parse", page: title, prop: "text", section: "0", format: "json", origin: "*" });
        try {
          const r = await transport(wikiURL.href, { timeout: 5000, maxBytes: 512000 });
          const html = r.status === 200 ? JSON.parse(r.text).parse?.text?.["*"] : null;
          if (typeof html !== "string" || html.length > 512000) throw new Error("Article unavailable");
          const name = String(entity.labels?.ja?.value ?? hit.label).slice(0, 60);
          const info = companyMetadata(parseHTML(html), name, { directory: true });
          candidates.push({ name, url: info.website, description: String(description).slice(0, 180), directory: "Wikipediaの公式サイト欄（候補）", known: false, entityId: hit.id,
            match: "会社名はWikidata、公式サイトはWikipediaの会社記事から取得（一致は未確認）",
            directoryURL: `https://www.wikidata.org/wiki/${hit.id}`, sector: info.sector, industry: info.industry,
            overview: info.overview, overviewSource: { url: `https://ja.wikipedia.org/wiki/${encodeURIComponent(title)}`, title: `${name} / Wikipedia・CC BY-SA 4.0（公式本文ではありません）`, checkedAt: new Date().toISOString().slice(0, 10) } });
        } catch { /* Keep other valid candidates when an article is unavailable. */ }
      }
      if (!candidates.some((c) => c.entityId === hit.id) && !localized.length) {
        candidates.push({ name: String(entity.labels?.ja?.value ?? hit.label).slice(0, 60), url: null, description: String(description).slice(0, 180),
          directory: "Wikidataの会社名（公式サイトは未登録）", known: false, entityId: hit.id, match: "会社名の候補・公式サイトは未登録", directoryURL: `https://www.wikidata.org/wiki/${hit.id}`, sector: "unknown" });
      }
    }
    return candidates.slice(0, 3);
  };
}

export function lifeStory(game, ranks = {}) {
  const level = (rank) => ranks[rank]?.level ?? 0;
  const events = [];
  let partner = game.profile.partner === "partner",
    children = game.profile.children,
    rank = game.profile.rank ?? "unspecified",
    peakRank = rank;
  for (const r of game.history) {
    const at = { year: r.year, age: r.age };
    if (r.choice === "switch" && r.employer?.kind !== "seeking")
      events.push({ ...at, kind: "work", text: `${r.employer.name}へ転職` });
    if (r.choice === "startup") events.push({ ...at, kind: "work", text: `${r.employer.name}を起業` });
    // Automatic re-employment is a move too (2026-10-21), not a promotion.
    const reemployed = r.outcome?.kind === "reemployed";
    if (reemployed) events.push({ ...at, kind: "work", text: `${r.employer?.name ?? "新しい勤務先"}に再就職` });
    if (r.position && r.position.rank !== rank) {
      if (level(r.position.rank) > level(peakRank)) peakRank = r.position.rank;
      const moved = r.choice === "switch" || reemployed;
      if (!moved && level(r.position.rank) >= level(rank))
        events.push({ ...at, kind: "rise", text: `${ranks[r.position.rank]?.label ?? r.position.rank}に昇格` });
      else if (moved && level(r.position.rank) > level(rank))
        events.push({ ...at, kind: "rise", text: `${ranks[r.position.rank]?.label ?? r.position.rank}として迎えられる` });
      rank = r.position.rank;
    }
    if (["transfer", "internalVenture"].includes(r.choice) && r.outcome?.kind === "success" && r.position?.unit)
      events.push({ ...at, kind: "work", text: `社内で「${r.position.unit}」へ` });
    if (r.incident)
      events.push({ ...at, kind: r.incident.tone === "good" ? "luck" : r.incident.tone === "hard" ? "hardship" : "work", text: r.incident.title });
    if (r.family?.partner && !partner) events.push({ ...at, kind: "family", text: "パートナーと暮らしはじめる" });
    if ((r.family?.childAges.length ?? children) > children)
      events.push({ ...at, kind: "family", text: `子どもを迎える（${r.family.childAges.length}人目）` });
    partner = r.family?.partner ?? partner;
    children = r.family?.childAges.length ?? children;
    if (r.choice === "home") events.push({ ...at, kind: "life", text: "家を買う" });
    if (r.choice === "move") events.push({ ...at, kind: "life", text: "住む地域を変える" });
    if (r.careerEnd) events.push({ ...at, kind: "end", text: r.careerEnd.title });
  }
  const chapters = [];
  for (const e of events) {
    const decade = Math.floor(e.age / 10) * 10;
    if (chapters.at(-1)?.decade !== decade) chapters.push({ decade, label: `${decade}代`, events: [] });
    chapters.at(-1).events.push(e);
  }
  const incomes = game.history.map((r) => r.income);
  const end = game.history.at(-1)?.careerEnd;
  return {
    startAge: game.profile.age,
    endAge: game.age,
    years: game.decisions.length,
    headline: end
      ? `${game.age}歳、${end.title}。`
      : game.ended
        ? deathHeadline(game.age)
        : `${game.age}歳、物語はまだ続いている。`,
    stats: {
      startIncome: game.profile.income,
      peakIncome: Math.max(game.profile.income, ...incomes),
      startNetWorth: game.profile.savings + game.profile.homeValue - game.profile.mortgage,
      endNetWorth: game.savings,
      peakRank,
      moves: game.history.filter((r) => r.choice === "switch").length,
      employers: new Set([
        ...(game.profile.company ? [game.profile.company] : []),
        ...careerRecord(game).tenures
          .filter((t) => !["retired", "nonworking", "seeking", "venture"].includes(t.kind))
          .map((t) => t.employer),
      ]).size,
      partner: game.family.partner,
      children: game.family.childAges.length,
      housing: game.housing,
      studyHours: game.studyHours,
      hardships: game.history.filter((r) => r.incident?.tone === "hard").length,
      luck: game.history.filter((r) => r.incident?.tone === "good").length,
    },
    chapters,
  };
}

// Only fixed labels cross the image privacy boundary; event text may contain names.
export function shareCardContent(story, rankLabel, headline = story.headline) {
  const labels = { work: "仕事の転機", rise: "役職の変化", luck: "うれしい出来事", hardship: "困難な出来事", family: "家族の変化", life: "暮らしの変化", end: "仕事の区切り" };
  const points = story.chapters.flatMap((c) => c.events)
    .filter((e) => labels[e.kind]).slice(0, 3)
    .map((e) => `${e.age}歳・${labels[e.kind]}`);
  const s = story.stats, fmt = (n) => new Intl.NumberFormat("ja-JP").format(Math.round(n / 10) * 10);
  return { headline, income: `${fmt(s.startIncome)} → ${fmt(s.peakIncome)}万円`, netWorth: `${fmt(s.startNetWorth)} → ${fmt(s.endNetWorth)}万円`, rank: rankLabel, moves: `${s.moves}回`, points };
}

// The caller supplies a text-width function; this has no browser dependencies.
export function wrapCardText(value, width, maxLines, measure) {
  const chars = Array.from(String(value).replace(/\s+/gu, " "));
  const lines = [];
  while (chars.length && lines.length < maxLines) {
    let line = "";
    while (chars.length && measure(line + chars[0]) <= width) line += chars.shift();
    if (!line && chars.length) chars.shift();
    if (lines.length === maxLines - 1 && chars.length) {
      while (line && measure(line + "…") > width) line = Array.from(line).slice(0, -1).join("");
      line += measure("…") <= width ? "…" : "";
      chars.length = 0;
    }
    lines.push(line);
  }
  return lines;
}

export function lifeChartSeries(game) {
  const startNetWorth = Math.round(
    (game.profile.savings ?? 0) +
      (game.profile.housing === "own" ? (game.profile.homeValue ?? 0) - (game.profile.mortgage ?? 0) : 0),
  );
  const points = [
    {
      age: game.profile.age,
      year: 2026,
      income: Math.round(game.profile.income ?? 0),
      savings: startNetWorth,
      event: null,
    },
  ];
  for (const h of game.history ?? []) {
    const event = h.outcome?.promotion ? "promotion"
      : h.choice === "switch" ? "switch"
      : ["startup", "opportunity"].includes(h.choice) ? "startup"
      : ["layoff", "burnout", "harassment"].includes(h.incident?.id) ? "hardship"
      : null;
    points.push({
      age: h.age,
      year: h.year,
      income: Math.round(h.income ?? 0),
      savings: Math.round(h.savings ?? 0),
      event,
    });
  }
  let peakIncome = points[0].income, peakIncomeAge = points[0].age;
  let maxIncome = Math.max(100, peakIncome);
  let maxSavings = points[0].savings, minSavings = points[0].savings;
  for (const p of points) {
    if (p.income > peakIncome) { peakIncome = p.income; peakIncomeAge = p.age; }
    if (p.income > maxIncome) maxIncome = p.income;
    if (p.savings > maxSavings) maxSavings = p.savings;
    if (p.savings < minSavings) minSavings = p.savings;
  }
  return {
    points,
    peakIncome,
    peakIncomeAge,
    finalSavings: points.at(-1).savings,
    maxIncome,
    maxSavings,
    minSavings,
  };
}

// National Tax Agency (国税庁) 令和6年分 民間給与実態統計調査 (published 2025):
// 1-year salaried worker annual salary bands & approximate top-share thresholds.
const NTA_SALARY_BANDS = Object.freeze([
  { min: 2000, band: "2,000万円超", topPercentLabel: "上位約0.6%帯", tier: "legend" },
  { min: 1500, band: "1,500〜2,000万円帯", topPercentLabel: "上位約1.4%帯", tier: "elite" },
  { min: 1000, band: "1,000万円超", topPercentLabel: "上位約5.5%帯", tier: "high" },
  { min: 900, band: "900〜1,000万円帯", topPercentLabel: "上位約7.7%帯", tier: "high" },
  { min: 800, band: "800〜900万円帯", topPercentLabel: "上位約11%帯", tier: "upper" },
  { min: 700, band: "700〜800万円帯", topPercentLabel: "上位約16%帯", tier: "upper" },
  { min: 600, band: "600〜700万円帯", topPercentLabel: "上位約23%帯", tier: "mid-high" },
  { min: 500, band: "500〜600万円帯", topPercentLabel: "上位約34%帯", tier: "mid" },
  { min: 400, band: "400〜500万円帯", topPercentLabel: "上位約50%帯（平均478万円前後）", tier: "mid" },
  { min: 300, band: "300〜400万円帯", topPercentLabel: "中央値付近（300〜400万円帯）", tier: "base" },
]);

export function japanIncomeBracket(income) {
  const value = Math.round(Number(income) || 0);
  if (value <= 0) {
    return {
      band: "収入なし・休養中",
      topPercentLabel: "給与収入なし",
      tier: "none",
      source: "国税庁「令和6年分 民間給与実態統計調査」",
    };
  }
  const found = NTA_SALARY_BANDS.find((b) => value >= b.min) ?? {
    band: "300万円以下",
    topPercentLabel: "300万円以下帯（全体の約34%）",
    tier: "base",
  };
  return {
    ...found,
    source: "国税庁「令和6年分 民間給与実態統計調査」",
  };
}

// 国税庁「令和6年分 民間給与実態統計調査」年齢階層別平均給与（万円）
const NTA_R6_AGE_AVG_SALARY = Object.freeze([
  { maxAge: 24, label: "20〜24歳", all: 277, male: 295, female: 258 },
  { maxAge: 29, label: "25〜29歳", all: 407, male: 438, female: 370 },
  { maxAge: 34, label: "30〜34歳", all: 449, male: 512, female: 362 },
  { maxAge: 39, label: "35〜39歳", all: 482, male: 574, female: 351 },
  { maxAge: 44, label: "40〜44歳", all: 516, male: 630, female: 359 },
  { maxAge: 49, label: "45〜49歳", all: 540, male: 663, female: 369 },
  { maxAge: 54, label: "50〜54歳", all: 559, male: 709, female: 363 },
  { maxAge: 59, label: "55〜59歳", all: 569, male: 735, female: 360 },
  { maxAge: 64, label: "60〜64歳", all: 445, male: 573, female: 278 },
  { maxAge: 120, label: "65歳以上", all: 340, male: 420, female: 240 },
]);
// J-FLEC（金融経済教育推進機構）2024年 家計の金融行動に関する世論調査（万円）
const JFLEC_2024_ASSETS = Object.freeze([
  { maxAge: 29, label: "20代", soloMedian: 15, soloMean: 161, familyMedian: 84, familyMean: 382 },
  { maxAge: 39, label: "30代", soloMedian: 90, soloMean: 459, familyMedian: 180, familyMean: 677 },
  { maxAge: 49, label: "40代", soloMedian: 85, soloMean: 883, familyMedian: 250, familyMean: 944 },
  { maxAge: 59, label: "50代", soloMedian: 30, soloMean: 1087, familyMedian: 250, familyMean: 1168 },
  { maxAge: 69, label: "60代", soloMedian: 350, soloMean: 1679, familyMedian: 650, familyMean: 2033 },
  { maxAge: 120, label: "70代以上", soloMedian: 475, soloMean: 1634, familyMedian: 800, familyMean: 1923 },
]);
export function japanAgeBenchmarks(age, gender = "undisclosed", hasFamily = false) {
  const safeAge = Number.isFinite(age) ? age : 30;
  const sal = NTA_R6_AGE_AVG_SALARY.find((r) => safeAge <= r.maxAge) ?? NTA_R6_AGE_AVG_SALARY.at(-1);
  const ast = JFLEC_2024_ASSETS.find((r) => safeAge <= r.maxAge) ?? JFLEC_2024_ASSETS.at(-1);
  const avgIncome = gender === "man" ? sal.male : gender === "woman" ? sal.female : sal.all;
  return {
    ageLabel: sal.label,
    avgIncome,
    avgIncomeAll: sal.all,
    assetDecadeLabel: `${ast.label}${hasFamily ? "二人以上" : "単身"}`,
    medianAssets: hasFamily ? ast.familyMedian : ast.soloMedian,
    meanAssets: hasFamily ? ast.familyMean : ast.soloMean,
    koseiMonthly: 14.6,
    kokuminMonthly: 5.8,
  };
}
export function japanAverageIncomeCurve(ages, gender = "undisclosed") {
  return (Array.isArray(ages) ? ages : []).map((age) => japanAgeBenchmarks(age, gender).avgIncome);
}

// Purely derived from game state & history (presentation-only, save-compatible).
export const CAREER_ACHIEVEMENTS = Object.freeze([
  { id: "firstPromo", icon: "▲", name: "初昇格", hint: "社内で昇格を勝ち取る", check: (g) => (g.history ?? []).some((h) => h.outcome?.promotion) },
  { id: "execRank", icon: "♛", name: "トップ層の階段", hint: "部長級または上級専門職に到達", check: (g) => ["director", "principal"].includes(g.position?.rank) || (g.history ?? []).some((h) => ["director", "principal"].includes(h.position?.rank)) },
  { id: "income1000", icon: "★", name: "年収1,000万円の大台", hint: "年収1,000万円に到達（日本の給与所得者の上位約5.5%帯）", check: (g) => Math.max(g.income ?? 0, ...(g.history ?? []).map((h) => h.income ?? 0)) >= 1000 },
  { id: "foreignChallenge", icon: "✈", name: "外資系チャレンジャー", hint: "外資系企業で働く", check: (g) => g.employer?.companyType === "foreign" || (g.history ?? []).some((h) => h.employer?.companyType === "foreign") },
  { id: "careerHopper", icon: "⇄", name: "越境キャリア", hint: "転職を2回以上経験する", check: (g) => (g.history ?? []).filter((h) => h.choice === "switch").length >= 2 },
  { id: "founder", icon: "◆", name: "起業家の第一歩", hint: "自分の事業を立ち上げる", check: (g) => g.employer?.kind === "venture" || (g.history ?? []).some((h) => h.employer?.kind === "venture" || ["startup", "opportunity"].includes(h.choice)) },
  { id: "profitableVenture", icon: "◎", name: "黒字経営", hint: "自分の事業で赤字なしの年を達成", check: (g) => (g.history ?? []).some((h) => h.employer?.kind === "venture" && h.outcome?.kind === "success" && !h.outcome?.deficit) },
  { id: "homeOwner", icon: "⌂", name: "マイホーム取得", hint: "持ち家を手に入れる", check: (g) => g.housing === "own" || (g.history ?? []).some((h) => h.choice === "home") },
  { id: "netWorth5000", icon: "¥", name: "純資産5,000万円", hint: "純資産5,000万円を突破", check: (g) => Math.max(g.savings ?? 0, ...(g.history ?? []).map((h) => h.savings ?? 0)) >= 5000 },
  { id: "netWorth100m", icon: "✦", name: "億り人（純資産1億円）", hint: "純資産1億円に到達", check: (g) => Math.max(g.savings ?? 0, ...(g.history ?? []).map((h) => h.savings ?? 0)) >= 10000 },
  { id: "study1000", icon: "+", name: "学びの探究者", hint: "累計学習1,000時間を達成", check: (g) => (g.studyHours ?? 0) >= 1000 },
  { id: "comeback", icon: "↺", name: "逆境からの復活", hint: "人員整理や休職の後に再び働く", check: (g) => {
    const hist = g.history ?? [];
    const hit = hist.findIndex((h) => ["layoff", "burnout", "harassmentLeave"].includes(h.incident?.id));
    return hit >= 0 && hist.slice(hit + 1).some((h) => h.salary > 0 && h.employer?.kind !== "seeking");
  } },
  { id: "wellbeing80", icon: "♥", name: "心身ゆとりマスター", hint: "心と体のゆとり80以上を達成", check: (g) => (g.health ?? 0) >= 80 || (g.history ?? []).some((h) => (h.health ?? 0) >= 80) },
  { id: "fullRun", icon: "⚑", name: "キャリア完走", hint: "定年・退職の節目まで走り切る", check: (g) => !!(g.retired || g.ended) },
]);

export function careerAchievements(game) {
  const unlocked = [];
  const locked = [];
  for (const item of CAREER_ACHIEVEMENTS) {
    const entry = { id: item.id, icon: item.icon, name: item.name, hint: item.hint };
    if (item.check(game)) unlocked.push(entry);
    else locked.push(entry);
  }
  return { unlocked, locked, total: CAREER_ACHIEVEMENTS.length };
}

export function careerTitle(game) {
  const hist = game.history ?? [];
  const moves = hist.filter((h) => h.choice === "switch").length;
  const peakIncome = Math.max(game.income ?? 0, ...hist.map((h) => h.income ?? 0));
  const netWorth = game.savings ?? 0;
  const rank = game.position?.rank ?? "unspecified";

  if (game.retired || game.ended) {
    if (netWorth >= 10000) return { badge: "S", title: "資産1億のレジェンド完走者", subtitle: "仕事と資産形成をやり切った第二章" };
    if (peakIncome >= 1000 && (game.health ?? 0) >= 60) return { badge: "S", title: "実力とゆとりの完走者", subtitle: "高収入と暮らしの両立を駆け抜けた" };
    if (hist.some((h) => h.employer?.kind === "venture")) return { badge: "A", title: "挑戦を続けた自由な起業家", subtitle: "自分の手で仕事をつくった軌跡" };
    return { badge: "A", title: "自分らしく歩んだセカンドライフ", subtitle: "積み重ねた経験とつながりの先へ" };
  }
  if (game.employer?.kind === "venture") {
    return netWorth >= 5000
      ? { badge: "S", title: "軌道に乗せた実力派起業家", subtitle: "事業と資産を両輪で伸ばす経営者" }
      : { badge: "A", title: "独立に挑むチャレンジャー起業家", subtitle: "自分の看板で市場に挑む日々" };
  }
  if (game.employer?.kind === "seeking") {
    return { badge: "B", title: "次の一手を探る再起の旅人", subtitle: "経験を抱えて新しい舞台を探す途中" };
  }
  if (game.employer?.companyType === "foreign") {
    if (["director", "principal"].includes(rank) || peakIncome >= 1400) {
      return { badge: "S", title: "外資系トップ層のエリート実力派", subtitle: "高い成果と市場価値で渡り歩く" };
    }
    return { badge: "A", title: "外資系を渡り歩く実力派", subtitle: "成果主義の荒波で腕を磨く" };
  }
  if (["director", "principal"].includes(rank)) {
    return { badge: "S", title: rank === "principal" ? "現場を導く上級スペシャリスト" : "組織を背負う叩き上げの部長", subtitle: "長年の実績が実を結んだ到達点" };
  }
  if (["manager", "specialist"].includes(rank)) {
    return { badge: "A", title: rank === "specialist" ? "専門性で頼られるプロフェッショナル" : "チームを率いる中核リーダー", subtitle: "責任と裁量が大きく広がる時期" };
  }
  if (netWorth >= 5000) {
    return { badge: "A", title: "堅実に築く資産形成の達人", subtitle: "お金の安心感を土台に選べる立場" };
  }
  if (moves >= 2) {
    return { badge: "A", title: "環境を切り拓く越境キャリア", subtitle: "複数の職場を経験し視野を広げる" };
  }
  if ((game.studyHours ?? 0) >= 700) {
    return { badge: "B", title: "学び続ける静かな探究者", subtitle: "日々の積み上げが次の武器になる" };
  }
  if (game.family?.childAges?.length > 0 && (game.health ?? 0) >= 65) {
    return { badge: "A", title: "仕事と家族を守るバランス派", subtitle: "大切な人との時間も手放さない" };
  }
  if ((game.age ?? 30) <= 26) {
    return { badge: "C", title: "駆け出しのチャレンジャー", subtitle: "経験とスキルをぐんぐん吸収する時期" };
  }
  return { badge: "B", title: "キャリアを磨く堅実な働き手", subtitle: "日々の仕事から次の一手を探る" };
}

// Deterministic synthetic Japanese starter character for the "Random Life" button.
// Draws age, region, job, company type, income, and family with grounded Japanese
// rough population/wage shapes (never real personal data).
export function randomJapaneseProfile(seed = 1) {
  let s = (Number(seed) || 1) >>> 0;
  const next = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
  const pick = (items) => {
    let r = next();
    for (const [weight, value] of items) {
      r -= weight;
      if (r <= 0) return value;
    }
    return items.at(-1)[1];
  };
  const age = 22 + Math.floor(next() * 24); // 22〜45歳
  const region = pick([
    [0.52, "metro"],
    [0.33, "city"],
    [0.15, "rural"],
  ]);
  const [job, jobLabel, workModel, basePay] = pick([
    [0.24, ["tech", "IT・エンジニア", "product", 540]],
    [0.16, ["office", "企画・事務", "inhouse", 440]],
    [0.15, ["marketing", "営業・マーケ", "services", 490]],
    [0.12, ["people", "人事・教育・対人", "inhouse", 460]],
    [0.11, ["creative", "デザイン・創作", "services", 430]],
    [0.11, ["care", "医療・福祉", "inhouse", 410]],
    [0.11, ["physical", "ものづくり・現場", "inhouse", 430]],
  ]);
  const [companyType, companyLabel, payMult, companyName] = pick([
    [0.44, ["small", "中小・成長企業", 0.92, "合成ワークス社（架空）"]],
    [0.30, ["large", "国内大手企業", 1.16, "国内大手グループ社（架空）"]],
    [0.12, ["foreign", "外資系企業", 1.38, "グローバルテック社（架空）"]],
    [0.14, ["public", "自治体・公的機関", 0.98, "地域の公的機関（架空）"]],
  ]);
  const ageFactor = 0.72 + Math.min(20, age - 22) * 0.028;
  const regionFactor = { metro: 1.12, city: 0.98, rural: 0.88 }[region];
  const jitter = 0.88 + next() * 0.24;
  const income = Math.max(260, Math.min(1400, Math.round((basePay * payMult * ageFactor * regionFactor * jitter) / 10) * 10));
  const yearsWorked = Math.max(0, age - 22);
  const savings = Math.max(40, Math.round((60 + yearsWorked * (income * 0.14) * (0.5 + next())) / 10) * 10);
  const stocks = Math.round((savings * (next() * 0.45)) / 10) * 10;
  const hasPartner = age >= 27 && next() < (age >= 33 ? 0.58 : 0.35);
  const children = hasPartner && age >= 29 && next() < 0.6 ? (next() < 0.5 ? 1 : 2) : 0;
  const rent = { metro: 9, city: 7, rural: 5 }[region] + (hasPartner ? 3 : 0);
  const monthlyCost = (hasPartner ? 17 : 12) + children * 4;
  const rank = age >= 38 && next() < 0.45 ? "manager" : age >= 30 && next() < 0.55 ? "lead" : "staff";
  const priority = pick([
    [0.28, "balance"],
    [0.26, "work"],
    [0.20, "time"],
    [0.16, "people"],
    [0.10, "freedom"],
  ]);
  const regionLabel = { metro: "大都市圏", city: "地方都市", rural: "地方の町" }[region];

  return {
    label: `${age}歳・${regionLabel}・${companyLabel}の${jobLabel}（年収${income}万円）`,
    profile: {
      age,
      region,
      job,
      income,
      partnerIncome: hasPartner ? Math.round((220 + next() * 260) / 10) * 10 : 0,
      savings,
      stocks,
      monthlyCost,
      housing: "rent",
      rent,
      ai: pick([[0.35, "daily"], [0.45, "sometimes"], [0.20, "beginner"]]),
      priority,
      gender: "undisclosed",
      household: children > 0 ? "care" : hasPartner ? "shared" : "solo",
      companyType,
      workModel,
      rank,
      company: companyName,
      retirementAge: 65,
      pension: 180,
      tone: "realistic",
      partner: hasPartner ? "partner" : "solo",
      children,
      childStage: children > 0 ? (age >= 38 ? "school" : "young") : "young",
      childrenWish: children >= 2 ? "none" : "undecided",
    },
  };
}

// Pure 5-axis RPG Career Report Card (presentation-only, save-compatible).
export function careerReportCard(game) {
  const clampScore = (v) => Math.max(0, Math.min(100, Math.round(v)));
  const hist = game.history ?? [];
  const peakIncome = Math.max(game.income ?? 0, ...hist.map((h) => h.income ?? 0));
  const netWorth = game.savings ?? 0;

  // Map peak income (0..1200+万) and net worth (0..10000+万) smoothly to 0..100.
  const incomeScore = clampScore(peakIncome <= 0 ? 0 : Math.min(100, (peakIncome / 1200) * 90 + (peakIncome > 1200 ? Math.min(10, (peakIncome - 1200) / 80) : 0)));
  const wealthScore = clampScore(netWorth <= 0 ? 5 : Math.min(100, Math.sqrt(netWorth / 10000) * 100));
  const skillScore = clampScore(game.skill ?? 50);
  const healthScore = clampScore(game.health ?? 50);
  const connectionScore = clampScore(game.connection ?? 50);

  const axes = [
    { key: "income", label: "収入力", score: incomeScore, detail: `ピーク ${Math.round(peakIncome).toLocaleString("ja-JP")}万` },
    { key: "wealth", label: "資産力", score: wealthScore, detail: `純資産 ${Math.round(netWorth).toLocaleString("ja-JP")}万` },
    { key: "skill", label: "スキル", score: skillScore, detail: `${skillScore}/100` },
    { key: "health", label: "ゆとり", score: healthScore, detail: `${healthScore}/100` },
    { key: "connection", label: "つながり", score: connectionScore, detail: `${connectionScore}/100` },
  ];

  const average = Math.round(axes.reduce((sum, a) => sum + a.score, 0) / axes.length);
  const grade = average >= 78 ? "S" : average >= 63 ? "A" : average >= 48 ? "B" : "C";

  const strongest = [...axes].sort((a, b) => b.score - a.score)[0];
  const weakest = [...axes].sort((a, b) => a.score - b.score)[0];

  let comment;
  if (grade === "S") {
    comment = `「${strongest.label}」を筆頭に5項目すべてが高水準。仕事も暮らしもやり切った伝説級のキャリア！`;
  } else if (incomeScore >= 75 && healthScore < 45) {
    comment = "高い収入を勝ち取った一方、心身のゆとりは削られがちだった。次は休養や暮らし重視のルートも面白いかも。";
  } else if (wealthScore >= 75 && incomeScore < 65) {
    comment = "堅実な資産形成が光るキャリア。派手さよりも手元の安心感を着実に積み上げた。";
  } else if (healthScore >= 72 && connectionScore >= 65) {
    comment = "心と体のゆとり、人とのつながりをしっかり守り抜いた豊かな歩み。";
  } else if (skillScore >= 75) {
    comment = `「${strongest.label}」が大きな武器になったキャリア。「${weakest.label}」を伸ばす別ルートも試してみよう。`;
  } else {
    comment = `いちばん伸びたのは「${strongest.label}」。次は「${weakest.label}」を意識した別ルートで違いを比べてみよう。`;
  }

  return { axes, average, grade, strongest: strongest.label, weakest: weakest.label, comment };
}

// Dynamic short-term RPG quests derived purely from current game state (save-compatible).
const QUEST_CATALOG = Object.freeze([
  {
    id: "recoverHealth",
    priority: 1,
    when: (g) => !g.ended && (g.health ?? 50) < 45,
    cleared: (g) => (g.health ?? 50) >= 60,
    title: "心身のゆとりを60まで回復",
    detail: (g) => `現在 ${Math.round(g.health ?? 0)} / 60`,
    progress: (g) => Math.max(0, Math.min(100, Math.round(((g.health ?? 0) / 60) * 100))),
  },
  {
    id: "rankUp",
    priority: 2,
    when: (g) => !g.ended && !g.retired && !["venture", "seeking"].includes(g.employer?.kind) && ["unspecified", "staff", "lead"].includes(g.position?.rank ?? "unspecified"),
    cleared: (g) => ["manager", "specialist", "director", "principal"].includes(g.position?.rank),
    title: (g) => (g.position?.rank === "lead" ? "管理職・専門職へ昇格する" : "リーダーへ昇格する"),
    detail: (g) => (g.position?.rank === "lead" ? "現在：リーダー" : "現在：担当"),
    progress: (g) => (g.position?.rank === "lead" ? 50 : 20),
  },
  {
    id: "income800",
    priority: 3,
    when: (g) => !g.ended && !g.retired && (g.income ?? 0) > 0 && (g.income ?? 0) < 800,
    cleared: (g) => Math.max(g.income ?? 0, ...(g.history ?? []).map((h) => h.income ?? 0)) >= 800,
    title: "年収800万円を突破する",
    detail: (g) => `あと ${Math.max(0, Math.round(800 - (g.income ?? 0))).toLocaleString("ja-JP")}万円`,
    progress: (g) => Math.max(0, Math.min(100, Math.round(((g.income ?? 0) / 800) * 100))),
  },
  {
    id: "income1000",
    priority: 3,
    when: (g) => !g.ended && !g.retired && (g.income ?? 0) >= 800 && (g.income ?? 0) < 1000,
    cleared: (g) => Math.max(g.income ?? 0, ...(g.history ?? []).map((h) => h.income ?? 0)) >= 1000,
    title: "年収1,000万円の大台へ",
    detail: (g) => `あと ${Math.max(0, Math.round(1000 - (g.income ?? 0))).toLocaleString("ja-JP")}万円`,
    progress: (g) => Math.max(0, Math.min(100, Math.round(((g.income ?? 0) / 1000) * 100))),
  },
  {
    id: "income1500",
    priority: 4,
    when: (g) => !g.ended && !g.retired && (g.income ?? 0) >= 1000 && (g.income ?? 0) < 1500,
    cleared: (g) => Math.max(g.income ?? 0, ...(g.history ?? []).map((h) => h.income ?? 0)) >= 1500,
    title: "年収1,500万円（上位1.4%帯）へ",
    detail: (g) => `あと ${Math.max(0, Math.round(1500 - (g.income ?? 0))).toLocaleString("ja-JP")}万円`,
    progress: (g) => Math.max(0, Math.min(100, Math.round(((g.income ?? 0) / 1500) * 100))),
  },
  {
    id: "wealth2000",
    priority: 4,
    when: (g) => !g.ended && (g.savings ?? 0) < 2000,
    cleared: (g) => Math.max(g.savings ?? 0, ...(g.history ?? []).map((h) => h.savings ?? 0)) >= 2000,
    title: "純資産2,000万円を築く",
    detail: (g) => `現在 ${Math.round(g.savings ?? 0).toLocaleString("ja-JP")}万 / 2,000万`,
    progress: (g) => Math.max(0, Math.min(100, Math.round((Math.max(0, g.savings ?? 0) / 2000) * 100))),
  },
  {
    id: "wealth5000",
    priority: 5,
    when: (g) => !g.ended && (g.savings ?? 0) >= 2000 && (g.savings ?? 0) < 5000,
    cleared: (g) => Math.max(g.savings ?? 0, ...(g.history ?? []).map((h) => h.savings ?? 0)) >= 5000,
    title: "純資産5,000万円を突破",
    detail: (g) => `現在 ${Math.round(g.savings ?? 0).toLocaleString("ja-JP")}万 / 5,000万`,
    progress: (g) => Math.max(0, Math.min(100, Math.round((Math.max(0, g.savings ?? 0) / 5000) * 100))),
  },
  {
    id: "wealth100m",
    priority: 5,
    when: (g) => !g.ended && (g.savings ?? 0) >= 5000 && (g.savings ?? 0) < 10000,
    cleared: (g) => Math.max(g.savings ?? 0, ...(g.history ?? []).map((h) => h.savings ?? 0)) >= 10000,
    title: "億り人（純資産1億円）を目指す",
    detail: (g) => `現在 ${Math.round(g.savings ?? 0).toLocaleString("ja-JP")}万 / 1億円`,
    progress: (g) => Math.max(0, Math.min(100, Math.round((Math.max(0, g.savings ?? 0) / 10000) * 100))),
  },
  {
    id: "study365",
    priority: 6,
    when: (g) => !g.ended && (g.studyHours ?? 0) < 365,
    cleared: (g) => (g.studyHours ?? 0) >= 365,
    title: "累計365時間の学びを積む",
    detail: (g) => `現在 ${Math.round(g.studyHours ?? 0)} / 365時間`,
    progress: (g) => Math.max(0, Math.min(100, Math.round(((g.studyHours ?? 0) / 365) * 100))),
  },
]);

export function activeCareerQuests(game) {
  const clearedIds = QUEST_CATALOG.filter((q) => q.cleared(game)).map((q) => q.id);
  const active = QUEST_CATALOG
    .filter((q) => q.when(game) && !q.cleared(game))
    .sort((a, b) => a.priority - b.priority)
    .slice(0, 2)
    .map((q) => ({
      id: q.id,
      title: typeof q.title === "function" ? q.title(game) : q.title,
      detail: q.detail(game),
      progress: q.progress(game),
    }));
  return { active, clearedIds };
}

export function characterVoiceLine(game) {
  const last = (game.history ?? []).at(-1);
  if (game.ended || game.retired) return "長い旅路だったな…ここまで積み上げた歩みを振り返ろう。";
  if (last?.incident?.id === "layoff") return "まさかの人員整理…まずは深呼吸して、次の一手を立て直そう。";
  if (last?.incident?.leave || last?.incident?.id === "leaveContinues") return "少し無理しすぎたかも。焦らず回復を最優先にしよう。";
  if (last?.incident?.id === "scout") return "おっ、他社からスカウトの連絡が来たぞ！話だけでも聞いてみようか。";
  if (last?.incident?.id === "promotionOffer") return "上司から昇進の打診が来た！受けるか、別の道を選ぶか迷うな。";
  if (last?.outcome?.promotion) return "やった、昇格できた！責任も増えるけど気合が入る。";
  if (last?.choice === "switch") return "新しい職場でのスタート。まずは現場に馴染んで手応えをつかみたい。";
  if (["startup", "opportunity"].includes(last?.choice)) return "ついに自分の事業が始まった。不安もあるけど、ここからが本番だ。";
  if (last?.incident?.tone === "good") return "いい追い風が吹いている！この流れを次の5年に活かしたい。";
  if (last?.incident?.tone === "hard") return "思わぬ波乱があったな…無理しすぎず体制を立て直そう。";
  if ((game.health ?? 60) < 35) return "だいぶ疲れが溜まってきたな…そろそろ休む頃合いかも。";
  const prevIncome = (game.history ?? []).at(-2)?.income ?? game.profile?.income ?? 0;
  if (last && last.income - prevIncome >= 80) return "年収がぐっと伸びた！この勢いで次のステージを狙うか、備えるか。";
  if ((game.decisions ?? []).length === 0) return "さあ、ここから始まる。最初の5年、どの道を選ぼうか。";
  return "悪くないペース。次の5年でどう仕掛けるか、じっくり考えよう。";
}
