import test from "node:test";
import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import { SUBSCRIPTIONS, subscriptionLimitError, makeSubscriptionCLI, subscriptionEnvironment, subscriptionArgs, formatSubscriptionPrompt, parseSubscriptionReply, runSubscriptionProcess } from "../lib/subscription-ai.mjs";
import { makeAI, configFrom } from "../lib/ai.mjs";
import { createGame, encodeSave } from "../public/engine.js";
import { fourReply } from "./fixtures/ai-replies.js";

const claude = (patch = {}) => JSON.stringify({ subtype: "success", is_error: false, num_turns: 1, permission_denials: [], result: "完成", usage: { input_tokens: 10, output_tokens: 20 }, ...patch });
const codex = (items = [{ type: "agent_message", text: "完成" }]) => [...items.map((item) => ({ type: "item.completed", item })), { type: "turn.completed", usage: { input_tokens: 10, output_tokens: 20 } }].map(JSON.stringify).join("\n");

test("CLI environment drops paid credentials, endpoints and startup injection; arguments are fixed", () => {
  const env = subscriptionEnvironment({ HOME: "/home/example", PATH: "/bin", OPENAI_API_KEY: "secret", ANTHROPIC_API_KEY: "secret", ANTHROPIC_AUTH_TOKEN: "secret", ANTHROPIC_BASE_URL: "https://example.invalid", NODE_OPTIONS: "--require=evil", CODEX_HOME: "/other", CLAUDE_CONFIG_DIR: "/other" });
  assert.equal(env.HOME, "/home/example");
  for (const key of ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "NODE_OPTIONS", "CODEX_HOME", "CLAUDE_CONFIG_DIR"]) assert.equal(env[key], undefined);
  const c = subscriptionArgs("codex-cli"), a = subscriptionArgs("claude-cli");
  for (const arg of ["--ignore-user-config", "--ignore-rules", "--ephemeral", "read-only", 'forced_login_method="chatgpt"', 'web_search="disabled"']) assert.ok(c.includes(arg), arg);
  assert.equal(a[a.indexOf("--tools") + 1], "");
  assert.equal(a[a.indexOf("--max-turns") + 1], "1");
  assert.equal(env.CLAUDE_CODE_MAX_OUTPUT_TOKENS, "8192");
  assert.equal(env.CLAUDE_CODE_DISABLE_REFUSAL_FALLBACK, "1");
  assert.ok(a.includes("--strict-mcp-config"));
  assert.ok(a.includes('{"disableAllHooks":true}'));
  assert.throws(() => subscriptionArgs("arbitrary-command"));
});

test("only completed text replies are accepted; tool operations and partial or repeated turns are rejected", () => {
  assert.equal(parseSubscriptionReply("claude-cli", claude()).content, "完成");
  assert.equal(parseSubscriptionReply("codex-cli", codex()).outputTokens, 20);
  for (const patch of [{ is_error: true }, { num_turns: 0 }, { num_turns: 4 }, { num_turns: "2" }, { permission_denials: [{}] }, { subtype: "error_max_budget_usd" }, { result: null }]) assert.throws(() => parseSubscriptionReply("claude-cli", claude(patch)), /Claude Codeの生成が完了しませんでした。./);
  // Regression (2026-10-20): Haiku thought past the output cap and the CLI finished the reply in a 2nd turn.
  assert.equal(parseSubscriptionReply("claude-cli", claude({ num_turns: 2 })).content, "完成");
  assert.throws(() => parseSubscriptionReply("claude-cli", claude({ subtype: "error_max_budget_usd", is_error: true })), /予算の上限/);
  assert.throws(() => parseSubscriptionReply("claude-cli", claude({ num_turns: 4 })), /ターン数（4）/);
  assert.throws(() => parseSubscriptionReply("claude-cli", claude({ subtype: "error <script>", is_error: true })), /終了種別: 不明/);
  assert.throws(() => parseSubscriptionReply("codex-cli", codex([{ type: "command_execution", command: "bad" }])));
  assert.throws(() => parseSubscriptionReply("codex-cli", codex() + '\n{"type":"turn.failed"}'));
  assert.throws(() => parseSubscriptionReply("codex-cli", codex() + '\n{"type":"turn.completed"}'));
  const agy = (patch = {}) => JSON.stringify({ status: "SUCCESS", num_turns: 1, response: "完成", usage: { input_tokens: 15, output_tokens: 25 }, ...patch });
  assert.equal(parseSubscriptionReply("agy-cli", agy()).content, "完成");
  assert.equal(parseSubscriptionReply("agy-cli", agy()).outputTokens, 25);
  assert.throws(() => parseSubscriptionReply("agy-cli", agy({ status: "ERROR", error: "usage limit reached" })), /利用上限/);
  assert.throws(() => parseSubscriptionReply("agy-cli", agy({ status: "ERROR", error: "other" })), /Antigravity CLI/);
  assert.throws(() => parseSubscriptionReply("agy-cli", agy({ num_turns: 0 })), /完成した文章/);
});

test("agy-cli login check, generation, and Gemini API preset work cleanly", async () => {
  const args = subscriptionArgs("agy-cli", "gemini-4-carbon-low", "prompt");
  assert.ok(args.includes("--disable-slash-commands"));
  assert.ok(args.includes("--sandbox"));
  assert.equal(args[args.indexOf("--model") + 1], "gemini-4-carbon-low");
  assert.equal(args[args.indexOf("--print") + 1], "prompt");

  let calls = 0;
  const cli = makeSubscriptionCLI({ run: async (_exe, runArgs, options) => {
    calls++;
    if (options.captureStatus) {
      assert.deepEqual(runArgs, ["usage"]);
      return "Gemini Models\tWeekly Limit Remaining\t80%";
    }
    assert.ok(runArgs.includes("--print"));
    return JSON.stringify({ status: "SUCCESS", num_turns: 1, response: '{"ok":true}', usage: { input_tokens: 10, output_tokens: 5 } });
  } });
  const reply = await cli.generate({ provider: "agy-cli", model: "gemini-4-carbon-low", messages: [{ role: "user", content: "hi" }], schema: {} });
  assert.equal(reply.choices[0].message.content, '{"ok":true}');
  assert.equal(calls, 2);

  const denied = makeSubscriptionCLI({ run: async () => "Not logged in" });
  await assert.rejects(denied.generate({ provider: "agy-cli", model: "gemini-4-carbon-low", messages: [], schema: {} }), /agy login/);

  const geminiCfg = configFrom({ provider: "gemini", model: "gemini-2.5-flash", apiKey: "synthetic-key", inputRate: 0.15, outputRate: 0.6 });
  assert.equal(geminiCfg.type, "api");
  assert.equal(geminiCfg.baseURL, "https://generativelanguage.googleapis.com/v1beta/openai");

  assert.equal(SUBSCRIPTIONS["agy-cli"].model, "gemini-4-hydrogen-low");
  assert.equal(SUBSCRIPTIONS["agy-cli"].models[0], "gemini-4-hydrogen-low");
  const prompt = formatSubscriptionPrompt([{ role: "system", content: 'テスト"引用"' }, { role: "user", content: "$(touch imaginary)" }], { type: "object" });
  assert.ok(prompt.includes("ツールは使わず"));
  assert.ok(prompt.includes("最小限の思考"));
  assert.ok(prompt.includes("簡潔さ："));
  assert.ok(prompt.includes('テスト"引用"'), "prompt should not double-escape JSON quotes");
  assert.ok(prompt.includes("$(touch imaginary)"));
  assert.ok(prompt.includes('[schema]\n{"type":"object"}'));
  const verifyPrompt = formatSubscriptionPrompt([{ role: "user", content: "ok" }], { ok: true }, true);
  assert.ok(verifyPrompt.includes("以下は接続確認です"));
  assert.ok(!verifyPrompt.includes("簡潔さ："));
});

test("official subscription login is required before inference, stdin is data, isolated workspace is removed", async () => {
  for (const provider of ["codex-cli", "claude-cli"]) {
    let cwd, calls = 0;
    const cli = makeSubscriptionCLI({ run: async (_exe, args, options) => {
      cwd = options.cwd;
      await access(cwd);
      calls++;
      if (calls === 1) return provider === "codex-cli" ? "Logged in using ChatGPT" : JSON.stringify({ loggedIn: true, authMethod: "claude.ai", subscriptionType: "pro" });
      assert.equal(args.join(" ").includes("$(touch"), false);
      assert.ok(options.input.includes("$(touch imaginary)"));
      return provider === "codex-cli" ? codex() : claude();
    } });
    const result = await cli.generate({ provider, model: provider === "codex-cli" ? "gpt-6.1-sol" : "haiku", messages: [{ content: "$(touch imaginary)" }], schema: {} });
    assert.equal(result.choices[0].message.content, "完成");
    assert.equal(calls, 2);
    await assert.rejects(access(cwd), { code: "ENOENT" });
    let rejectedCalls = 0;
    const denied = makeSubscriptionCLI({ run: async () => { rejectedCalls++; return provider === "codex-cli" ? "Logged in using an API key" : JSON.stringify({ loggedIn: true, authMethod: "api_key", subscriptionType: "pro" }); } });
    await assert.rejects(denied.generate({ provider, model: provider === "codex-cli" ? "gpt-6.1-sol" : "haiku", messages: [], schema: {} }), /ログイン/);
    assert.equal(rejectedCalls, 1);
  }
});

test("subscription auth check is cached within TTL and invalidated on generation failure", async () => {
  let clock = 0, checks = 0, gens = 0, shouldFail = false;
  const cli = makeSubscriptionCLI({
    checkTtlMs: 60_000,
    now: () => clock,
    run: async (_exe, _args, options) => {
      if (options.captureStatus) {
        checks++;
        return "Gemini Models\tWeekly Limit Remaining\t80%";
      }
      gens++;
      if (shouldFail) throw new Error("CLI error");
      return JSON.stringify({ status: "SUCCESS", num_turns: 1, response: '{"ok":true}', usage: { input_tokens: 1, output_tokens: 1 } });
    },
  });
  await cli.generate({ provider: "agy-cli", model: "gemini-4-carbon-low", messages: [], schema: {} });
  clock = 10_000;
  await cli.generate({ provider: "agy-cli", model: "gemini-4-carbon-low", messages: [], schema: {} });
  assert.equal(checks, 1);
  assert.equal(gens, 2);
  shouldFail = true;
  await assert.rejects(cli.generate({ provider: "agy-cli", model: "gemini-4-carbon-low", messages: [], schema: {} }), /CLI error/);
  shouldFail = false;
  clock = 12_000;
  await cli.generate({ provider: "agy-cli", model: "gemini-4-carbon-low", messages: [], schema: {} });
  assert.equal(checks, 2);
  assert.equal(gens, 4);
});

test("real child process transport bounds output and runtime, hides failures and preserves UTF-8", async () => {
  assert.equal(await runSubscriptionProcess(process.execPath, ["-e", 'process.stdin.resume();process.stdout.write("文章")'], { input: "data" }), "文章");
  await assert.rejects(runSubscriptionProcess(process.execPath, ["-e", 'process.stdout.write("x".repeat(2000))'], { maxBytes: 100 }), /容量/);
  await assert.rejects(runSubscriptionProcess(process.execPath, ["-e", "setInterval(()=>{},1000)"], { timeout: 80 }), /制限時間/);
  await assert.rejects(runSubscriptionProcess(process.execPath, ["-e", 'process.stderr.write("secret");process.exit(1)']), (e) => !e.message.includes("secret") && /切り替えません/.test(e.message));
});

const profile = { age: 30, region: "city", job: "tech", income: 500, ai: "sometimes", priority: "balance", gender: "undisclosed", household: "solo", savings: 300, monthlyCost: 12, companyType: "unknown", company: "架空会社" };
const reply = ({ messages }) => ({ choices: [{ message: { content: JSON.stringify(fourReply(JSON.parse(messages[1].content))) } }] });
test("CLI shares consent, cache and attempt limits with AI; no HTTP fallback and no key carryover", async () => {
  for (const provider of ["codex-cli", "claude-cli"]) {
    let checks = 0, inference = 0;
    const ai = makeAI({
      transport: () => assert.fail("must not call API"), validateDestination: () => assert.fail("must not validate an API destination"),
      subscription: { check: async () => { checks++; }, generate: async (request) => { if (request.verification) return { choices: [{ message: { content: '{"ok":true}' } }] }; inference++; return reply(request); } },
    });
    assert.equal(configFrom({ provider, requestCap: 200 }, "old-api-key").apiKey, "");
    // Every year is generated, so the cap follows the setting like other providers.
    assert.equal(configFrom({ provider, requestCap: 200 }).requestCap, 200);
    assert.equal(configFrom({ provider }).requestCap, 1000);
    assert.throws(() => configFrom({ provider, requestCap: 5001 }));
    assert.throws(() => configFrom({ provider, apiKey: "key" }));
    assert.throws(() => configFrom({ provider, model: "other" }));
    await ai.configure({ provider, consent: true, requestCap: 1 });
    assert.equal(checks, 0);
    const save = encodeSave(createGame(profile));
    await assert.rejects(ai.generate(save), /同意/);
    assert.equal(inference, 0);
    assert.equal(ai.status().calls, 0);
    await ai.generate(save, true);
    assert.equal((await ai.generate(save, true)).cached, true);
    await assert.rejects(ai.generate(encodeSave(createGame({ ...profile, age: 31 })), true), /上限/);
    assert.equal(inference, 1);
    assert.equal(ai.status().reservedUSD, 0);
  }
});

test("failed CLI generation consumes an attempt, does not retry and releases busy", async () => {
  let calls = 0;
  const ai = makeAI({ transport: () => assert.fail("no HTTP fallback"), subscription: { check: async () => {}, generate: async ({ verification }) => { if (verification) return { choices: [{ message: { content: '{"ok":true}' } }] }; calls++; throw Error("CLI unavailable"); } } });
  await ai.configure({ provider: "codex-cli", consent: true, requestCap: 1 });
  const save = encodeSave(createGame(profile));
  await assert.rejects(ai.generate(save, true), /CLI unavailable/);
  await assert.rejects(ai.generate(save, true), /上限/);
  assert.equal(calls, 1);
  assert.equal(ai.status().busy, false);
});

test("CLI models are strict per-provider allow-lists, with model-specific Claude budgets", async () => {
  for (const [provider, preset] of Object.entries(SUBSCRIPTIONS)) {
    assert.equal(configFrom({ provider }).model, preset.model);
    assert.equal(configFrom({ provider }).requestCap, 1000);
    assert.equal(configFrom({ provider, requestCap: 5000 }).requestCap, 5000);
    for (const model of preset.models) {
      assert.equal(configFrom({ provider, model }).model, model);
      const args = subscriptionArgs(provider, model);
      assert.equal(args[args.indexOf("--model") + 1], model);
      if (provider === "claude-cli") assert.equal(args[args.indexOf("--max-budget-usd") + 1], { haiku: "0.05", sonnet: "0.3", opus: "1.0" }[model]);
    }
    for (const model of ["other", "--help", "$(touch bad)", provider === "codex-cli" ? "sonnet" : "gpt-6.1-sol"]) {
      assert.throws(() => configFrom({ provider, model }));
      assert.throws(() => subscriptionArgs(provider, model));
      const cli = makeSubscriptionCLI({ run: () => assert.fail("invalid models must not spawn") });
      await assert.rejects(cli.generate({ provider, model, messages: [], schema: {} }));
    }
    assert.throws(() => configFrom({ provider, requestCap: 5001 }));
  }
});

test("both CLIs map structured and non-zero stdout/stderr usage limits without leaking diagnostics", async () => {
  const expected = /サブスクの利用上限に達しました（CLIの表示: .+）。時間をおいて再開するか、別の接続方式を選んでください。/;
  for (const text of ["usage limit", "rate_limit_error", "limit reached", "5-hour", "429", "You've hit your limit"]) {
    assert.match(subscriptionLimitError(text).message, expected);
    assert.throws(() => parseSubscriptionReply("claude-cli", claude({ is_error: true, subtype: "error_rate_limit", result: text + " synthetic-secret" })), (e) => expected.test(e.message) && !e.message.includes("synthetic-secret"));
    assert.throws(() => parseSubscriptionReply("codex-cli", JSON.stringify({ type: "turn.failed", error: { message: text + " synthetic-secret" } })), (e) => expected.test(e.message) && !e.message.includes("synthetic-secret"));
    for (const stream of ["stdout", "stderr"]) {
      await assert.rejects(runSubscriptionProcess(process.execPath, ["-e", `process.${stream}.write(${JSON.stringify(text + " synthetic-secret")});process.exit(1)`]), (e) => expected.test(e.message) && !e.message.includes("synthetic-secret"));
    }
  }
  assert.equal(subscriptionLimitError("max budget exceeded"), null);
  assert.equal(parseSubscriptionReply("codex-cli", codex([{ type: "agent_message", text: "429万円の例" }])).content, "429万円の例");
  // Codex reports disabled features as non-fatal error items before a normal reply.
  assert.equal(parseSubscriptionReply("codex-cli", codex([{ type: "error", message: "Code Mode is unavailable because code-mode host is disabled." }, { type: "agent_message", text: "完成" }])).content, "完成");
  assert.throws(() => parseSubscriptionReply("codex-cli", codex([{ type: "error", message: "usage limit synthetic-secret" }, { type: "agent_message", text: "完成" }])), (e) => expected.test(e.message) && !e.message.includes("synthetic-secret"));
  assert.equal(await runSubscriptionProcess(process.execPath, ["-e", 'process.stdout.write("完成");process.stderr.write("synthetic-secret")']), "完成");
});

for (const provider of Object.keys(SUBSCRIPTIONS)) test(`${provider} verification and later usage limits stop once without fallback or retry`, async () => {
  let requests = 0, limit = true;
  const ai = makeAI({
    transport: () => assert.fail("no API fallback"),
    subscription: { generate: async (request) => {
      requests++;
      if (limit) throw subscriptionLimitError("usage limit synthetic-secret");
      return request.verification ? { choices: [{ message: { content: '{"ok":true}' } }] } : reply(request);
    } },
  });
  await assert.rejects(ai.configure({ provider, consent: true }), /サブスクの利用上限/);
  assert.equal(requests, 1);
  assert.equal(ai.status().ready, false);
  assert.equal(ai.status().verifiedAt, null);
  assert.equal(ai.status().calls, 0);
  limit = false;
  await ai.configure({ provider, consent: true });
  limit = true;
  await assert.rejects(ai.generate(encodeSave(createGame(profile)), true), /サブスクの利用上限/);
  assert.equal(requests, 3);
  assert.equal(ai.status().calls, 1);
  assert.equal(ai.status().reservedUSD, 0);
  assert.equal(ai.status().busy, false);
});

test("CLI verification uses the selected model, a short deadline and bounded output; invalid JSON never makes AI ready", async () => {
  for (const provider of Object.keys(SUBSCRIPTIONS)) {
    let calls = 0;
    const cli = makeSubscriptionCLI({ run: async (_executable, args, options) => {
      calls++;
      if (options.captureStatus) return provider === "codex-cli" ? "Logged in using ChatGPT" : provider === "agy-cli" ? "Gemini Models\tWeekly Limit Remaining\t80%" : JSON.stringify({ loggedIn: true, authMethod: "claude.ai", subscriptionType: "pro" });
      assert.equal(args[args.indexOf("--model") + 1], SUBSCRIPTIONS[provider].model);
      assert.equal(options.timeout, 90000);
      assert.equal(options.maxOutputTokens, 1024);
      assert.equal(options.maxBytes, 16000);
      return provider === "codex-cli" ? codex([{ type: "agent_message", text: '{"ok":false}' }])
        : provider === "agy-cli" ? JSON.stringify({ status: "SUCCESS", num_turns: 1, response: '{"ok":false}' })
        : claude({ result: '{"ok":false}' });
    } });
    const ai = makeAI({ subscription: cli, transport: () => assert.fail("no API") });
    await assert.rejects(ai.configure({ provider, consent: true }), /接続確認の返答/);
    assert.equal(calls, 2);
    assert.equal(ai.status().ready, false);
    assert.equal(ai.status().calls, 0);
    assert.equal(ai.status().verifiedAt, null);
    assert.equal(ai.status().busy, false);
  }
});
