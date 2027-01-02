import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { makeServer } from "../server.mjs";
import { PROFILE_DEFAULTS, createGame, simulateWhatIfRoutes } from "../public/engine.js";

test("client scripts avoid unsafe DOM HTML injection and dynamic code execution sinks", () => {
  const files = [
    "public/app.js",
    "public/engine.js",
    "public/story.js",
    "public/world.js",
    "public/profile-guide.js",
    "public/profile-extraction.js",
    "public/text-reveal.js",
    "public/book.js",
  ];
  for (const file of files) {
    const src = fs.readFileSync(file, "utf8");
    assert.doesNotMatch(src, /\b(?:innerHTML|outerHTML|insertAdjacentHTML|document\.write)\b/, `${file} must not use unsafe HTML sinks`);
    assert.doesNotMatch(src, /\beval\s*\(|\bnew\s+Function\b/, `${file} must not use dynamic code evaluation`);
  }
});

test("simulateWhatIfRoutes clamps NaN, Infinity, and huge run counts against CPU exhaustion DoS", () => {
  const game = createGame(
    {
      ...PROFILE_DEFAULTS,
      age: 30,
      region: "metro",
      job: "tech",
      priority: "work",
      ai: "daily",
      gender: "undisclosed",
      household: "solo",
      companyType: "large",
      income: 600,
      savings: 300,
    },
    "steady",
    42,
  );
  const bad = simulateWhatIfRoutes(game, { runs: Number.NaN, years: Number.POSITIVE_INFINITY, seedOffset: Number.NaN });
  assert.equal(bad.runs, 20);
  assert.equal(bad.years, 10);
  assert.equal(bad.seedOffset, 0);
  const huge = simulateWhatIfRoutes(game, { runs: 999999, years: 99999, seedOffset: 1 });
  assert.equal(huge.runs, 50);
  assert.equal(huge.years, 20);
});

test("local server sets strict CSP/security headers and rejects cross-origin or missing CSRF token POSTs", async (t) => {
  const server = makeServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  const statusRes = await fetch(`${base}/api/status`);
  assert.equal(statusRes.status, 200);
  const csp = statusRes.headers.get("content-security-policy") ?? "";
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /script-src 'self'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.equal(statusRes.headers.get("x-content-type-options"), "nosniff");
  assert.equal(statusRes.headers.get("x-frame-options"), "DENY");
  assert.equal(statusRes.headers.get("referrer-policy"), "no-referrer");

  // Missing CSRF token must be rejected
  const noToken = await fetch(`${base}/api/scene`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: base },
    body: JSON.stringify({}),
  });
  assert.equal(noToken.status, 403);

  // Cross-origin POST must be rejected even with token
  const { token } = await statusRes.json();
  const badOrigin = await fetch(`${base}/api/scene`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://evil.example", "X-Unwritten-Token": token },
    body: JSON.stringify({}),
  });
  assert.equal(badOrigin.status, 403);
});
