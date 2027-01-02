import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createContext, runInContext } from "node:vm";

const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");

function makeElements() {
  const entries = new Map();
  return (id) => {
    if (!entries.has(id)) {
      const classes = new Set();
      entries.set(id, {
        value: "",
        textContent: "",
        hidden: false,
        disabled: false,
        open: false,
        checked: false,
        children: [],
        classList: {
          toggle(name, force) {
            const add = force === undefined ? !classes.has(name) : Boolean(force);
            if (add) classes.add(name);
            else classes.delete(name);
          },
          contains: (name) => classes.has(name),
        },
        setAttribute() {},
        closest: () => ({ hidden: false }),
        replaceChildren() {
          this.children = [];
          this.value = "";
        },
        append(option) {
          this.children.push(option);
          if (this.children.length === 1) this.value = option.value;
        },
      });
    }
    return entries.get(id);
  };
}

test("AI setup banner sits above the hero and dialog uses streamlined cards and advanced details", () => {
  const bannerPos = html.indexOf('id="ai-setup-banner"');
  const heroPos = html.indexOf('<section class="hero"');
  assert.ok(bannerPos > 0 && heroPos > 0, "banner and hero must exist");
  assert.ok(bannerPos < heroPos, "#ai-setup-banner must appear before <section class=\"hero\">");
  assert.match(html, /id="ai-setup-badge"/);
  assert.match(html, /class="ai-type-card"/);
  assert.match(html, /id="ai-type-subscription"/);
  assert.match(html, /id="ai-type-local"/);
  assert.match(html, /id="ai-type-api"/);
  assert.match(html, /id="ai-setup-guide"/);
  assert.match(html, /id="ai-advanced-options"/);
  for (const id of ["ai-base-url", "ai-input-rate", "ai-output-rate", "ai-usd-cap", "ai-request-cap"]) {
    const advancedStart = html.indexOf('id="ai-advanced-options"');
    const advancedEnd = html.indexOf("</details>", advancedStart);
    assert.ok(html.slice(advancedStart, advancedEnd).includes(`id="${id}"`), `${id} must sit inside #ai-advanced-options`);
  }
});

test("renderAI updates banner emphasis, badge, status copy, and hosted visibility", () => {
  const cases = [
    {
      hosted: false,
      serverStale: false,
      aiState: { provider: "ollama", cloud: false, ready: false, calls: 0, requestCap: 100, reservedUSD: 0, usdCap: 1, model: "qwen3:8b" },
      badge: "⚠ 先にAIを接続",
      statusIncludes: "AIを接続してください",
      needed: true,
      ready: false,
      hidden: false,
      buttonText: "AIを接続する →",
      headerClass: "is-needed",
    },
    {
      hosted: false,
      serverStale: false,
      aiState: { provider: "agy-cli", cloud: true, subscription: true, ready: true, calls: 2, requestCap: 1000, reservedUSD: 0, usdCap: 1, model: "gemini-4-carbon-low" },
      badge: "✓ AI接続済み",
      statusIncludes: "Antigravity CLI / gemini-4-carbon-low（すぐ遊べます）",
      needed: false,
      ready: true,
      hidden: false,
      buttonText: "接続を変える ↗",
      headerClass: "is-ready",
    },
    {
      hosted: true,
      serverStale: false,
      aiState: { provider: "openai", cloud: true, ready: true, calls: 1, requestCap: 100, reservedUSD: 0.01, usdCap: 5, model: "gpt-6-luna" },
      badge: "✓ AI接続済み",
      statusIncludes: "OpenAI API / gpt-6-luna（すぐ遊べます）",
      needed: false,
      ready: true,
      hidden: true,
      buttonText: "接続を変える ↗",
      headerClass: "is-ready",
    },
  ];
  for (const c of cases) {
    const $ = makeElements();
    const context = createContext({
      $,
      hosted: c.hosted,
      serverStale: c.serverStale,
      aiTesting: false,
      aiState: c.aiState,
      cloudConsented: true,
      generating: false,
      staleNotice: "更新されています。",
      game: null,
      isRetiredAt: () => false,
      renderAITiming() {},
    });
    runInContext(app.slice(app.indexOf("function aiReady()"), app.indexOf("function renderAITiming()")), context);
    runInContext("renderAI()", context);
    assert.equal($("ai-setup-badge").textContent, c.badge);
    assert.ok($("ai-setup-status").textContent.includes(c.statusIncludes), $("ai-setup-status").textContent);
    assert.equal($("ai-setup-banner").classList.contains("is-needed"), c.needed);
    assert.equal($("ai-setup-banner").classList.contains("is-ready"), c.ready);
    assert.equal($("ai-setup-banner").hidden, c.hidden);
    assert.equal($("ai-setup-button").textContent, c.buttonText);
    assert.equal($("ai-settings-button").classList.contains(c.headerClass), true);
  }
});

test("refreshModels updates concise step guide and opens advanced options only for custom API", async () => {
  const cases = [
    { type: "subscription", provider: "agy-cli", match: /Antigravity（agy）/, advancedOpen: false },
    { type: "local", provider: "ollama", match: /Ollamaを起動/, advancedOpen: false },
    { type: "api", provider: "openai", match: /APIキーを入力/, advancedOpen: false },
    { type: "api", provider: "custom", match: /APIキーを入力/, advancedOpen: true },
  ];
  for (const c of cases) {
    const $ = makeElements();
    $("ai-provider").value = c.provider;
    const context = createContext({
      $,
      modelListRevision: 0,
      aiTesting: false,
      aiState: { ready: false, subscriptionModels: { "agy-cli": ["gemini-4-carbon-low"] } },
      readAISettings: () => null,
      selectedConnectionType: () => c.type,
      renderLocalGuide() {},
      node: (_tag, textContent) => ({ textContent }),
      api: async () => ({ models: [{ id: "gemma4:12b-it-q4_K_M", size: null }] }),
    });
    runInContext(app.slice(app.indexOf("async function refreshModels()"), app.indexOf('$("refresh-models").addEventListener')), context);
    await runInContext("refreshModels()", context);
    assert.match($("ai-setup-guide").textContent, c.match);
    assert.equal($("ai-advanced-options").open, c.advancedOpen);
  }
});
