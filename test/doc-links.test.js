import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

function proseLines(markdown) {
  let fence;
  return markdown.split(/\r?\n/).map((line) => {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker?.[1].startsWith(fence) && !marker[2].trim()) fence = undefined;
      return "";
    }
    if (!marker) return line;
    fence = marker[1];
    return "";
  });
}

function headingAnchors(markdown) {
  const anchors = new Set();
  for (const line of proseLines(markdown)) {
    const title = /^ {0,3}#{1,6}\s+(.+)$/.exec(line)?.[1];
    if (!title) continue;
    const slug = title.trim().replace(/\s+#+$/, "").replace(/`/g, "").toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}_ -]/gu, "").replaceAll(" ", "-");
    let anchor = slug;
    for (let suffix = 1; anchors.has(anchor); suffix++) anchor = `${slug}-${suffix}`;
    anchors.add(anchor);
  }
  return anchors;
}

function linkProblems(documents, exists, base = root) {
  const errors = [];
  for (const [source, markdown] of documents) {
    for (const [index, line] of proseLines(markdown).entries()) {
      for (const [, raw] of line.matchAll(/\]\(<?([^\s<>)]*)>?(?:\s+"[^"]*")?\)/g)) {
        if (/^(?:[a-z][a-z\d+.-]*:|\/)/i.test(raw)) continue;
        const [path, fragment] = raw.split("#", 2).map(decodeURIComponent);
        const destination = path ? relative(base, resolve(base, dirname(source), path)) : source;
        const location = `${source}:${index + 1}: ${raw}`;
        if (isAbsolute(destination) || destination === ".." || destination.startsWith("../") || !exists(destination))
          errors.push(`${location} (missing repository target)`);
        else if (fragment && destination.endsWith(".md") && !headingAnchors(documents.get(destination) ?? "").has(fragment))
          errors.push(`${location} (missing heading)`);
      }
    }
  }
  return errors;
}

test("relative inline repository links resolve to existing files and ATX headings", () => {
  const documents = new Map();
  for (const directory of [".", "docs", "hosted"]) {
    if (!existsSync(join(root, directory))) continue;
    for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
      const path = join(directory, entry.name);
      documents.set(path, readFileSync(join(root, path), "utf8"));
    }
  }
  assert.deepEqual(linkProblems(documents, (path) => existsSync(join(root, path))), []);
});

test("link check accepts Japanese headings and rejects stale paths and renamed headings", () => {
  const markdown = [
    "[valid](model.md#集計2026-10-21-1)",
    "[encoded](model.md#%E9%9B%86%E8%A8%882026-10-21)",
    "[wrong path](docs/model.md#集計2026-10-21)",
    "[wrong heading](model.md#以前の名前)",
    "[outside](../../private.md)",
    "[external](https://example.com/missing.md#anchor)",
    "```md", "[example](nonexistent.md)", "```",
  ].join("\n");
  const documents = new Map([
    ["docs/history.md", markdown],
    ["docs/model.md", "# 集計（2026-10-21）\n## 集計（2026-10-21）\n~~~\n# 以前の名前\n~~~"],
  ]);
  assert.deepEqual(linkProblems(documents, (path) => documents.has(path)), [
    "docs/history.md:3: docs/model.md#集計2026-10-21 (missing repository target)",
    "docs/history.md:4: model.md#以前の名前 (missing heading)",
    "docs/history.md:5: ../../private.md (missing repository target)",
  ]);
});
