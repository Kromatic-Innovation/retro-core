// ci-workflow.test.mjs — asserts `.github/workflows/ci.yml` is merge-queue safe.
//
// `CI Required` is the required check on `develop`. Under a GitHub merge queue,
// a required check that never runs on `merge_group` events leaves every queued
// PR waiting until the queue times out. So this suite pins three properties of
// the workflow that produces that check:
//
//   1. it triggers on `merge_group` with `types: [checks_requested]`;
//   2. every step or job that reads PR-only context is guarded with
//      `if: github.event_name != 'merge_group'` (a guarded skip counts as
//      passing in the `CI Required` aggregator);
//   3. its `concurrency:` group is not keyed on `github.head_ref` or the PR
//      number, so queue batches do not cancel each other.
//
// The checks are plain text scans (the package has no YAML dependency and
// takes none). Each one is first shown to catch a violation in a synthetic
// workflow, then run against the real `ci.yml`.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CI_YML = join(REPO_ROOT, ".github", "workflows", "ci.yml");

/** Expressions that only make sense on a `pull_request` event. */
const PR_ONLY_CONTEXT = [
  /github\.head_ref/,
  /github\.base_ref/,
  /github\.event\.pull_request/,
  /github\.event\.number/,
];

const MERGE_GROUP_GUARD = /github\.event_name\s*!=\s*'merge_group'/;

/** Drop full-line and trailing `#` comments so prose never counts as config. */
function stripComments(text) {
  return text
    .split("\n")
    .map((line) => line.replace(/(^|\s)#.*$/, ""))
    .join("\n");
}

function indentOf(line) {
  return line.length - line.trimStart().length;
}

/** The `on:` block's trigger names, and the body of the `merge_group` trigger. */
function readTriggers(text) {
  const lines = stripComments(text).split("\n");
  const start = lines.findIndex((l) => /^on:\s*$/.test(l));
  if (start === -1) return { triggers: [], mergeGroupBody: "" };
  const triggers = [];
  let mergeGroupBody = [];
  let current = null;
  for (const line of lines.slice(start + 1)) {
    if (line.trim() === "") continue;
    const indent = indentOf(line);
    if (indent === 0) break;
    const key = line.match(/^ {2}([\w-]+):/);
    if (key) {
      current = key[1];
      triggers.push(current);
      if (current === "merge_group") mergeGroupBody.push(line);
      continue;
    }
    if (current === "merge_group") mergeGroupBody.push(line);
  }
  return { triggers, mergeGroupBody: mergeGroupBody.join("\n") };
}

/**
 * Every line reading PR-only context whose enclosing step (or job) carries no
 * merge_group guard. A step is a `- ` list item; its block runs until the next
 * line at the same or a lower indent. The enclosing job is the `  <id>:` block.
 */
function unguardedPrOnlyReads(text) {
  const lines = stripComments(text).split("\n");
  const problems = [];
  lines.forEach((line, i) => {
    if (!PR_ONLY_CONTEXT.some((re) => re.test(line))) return;
    const blocks = [];
    // Enclosing step: the nearest list item at or above this line.
    for (let j = i; j >= 0; j--) {
      const m = lines[j].match(/^(\s*)- /);
      if (m) {
        blocks.push(blockFrom(lines, j, m[1].length));
        break;
      }
      if (/^ {2}[\w-]+:\s*$/.test(lines[j])) break;
    }
    // Enclosing job.
    for (let j = i; j >= 0; j--) {
      if (/^ {2}[\w-]+:\s*$/.test(lines[j])) {
        blocks.push(blockFrom(lines, j, 2, true));
        break;
      }
      if (/^\S/.test(lines[j])) break;
    }
    const guarded = blocks.some((block) =>
      block.some((l) => /^\s*-?\s*if:/.test(l) && MERGE_GROUP_GUARD.test(l)),
    );
    if (!guarded) problems.push({ line: i + 1, text: line.trim() });
  });
  return problems;
}

/** Lines of the block starting at `start`, ending before a sibling or parent. */
function blockFrom(lines, start, indent, ownOnly = false) {
  const out = [lines[start]];
  for (let k = start + 1; k < lines.length; k++) {
    const l = lines[k];
    if (l.trim() === "") continue;
    if (indentOf(l) <= indent) break;
    // For a job, only its own keys (`if:` sits at indent + 2), not its steps'.
    if (ownOnly && indentOf(l) !== indent + 2) continue;
    out.push(l);
  }
  return out;
}

/** The top-level `concurrency:` group expression, or null. */
function concurrencyGroup(text) {
  const m = stripComments(text).match(/^concurrency:\s*\n\s+group:\s*(.+)$/m);
  return m ? m[1].trim() : null;
}

const UNSAFE_CONCURRENCY_KEY = [
  /github\.head_ref/,
  /github\.event\.pull_request\.number/,
  /github\.event\.number/,
];

// ---------------------------------------------------------------------------
// The checks catch what they claim to catch.
// ---------------------------------------------------------------------------

test("a workflow without a merge_group trigger is detected", () => {
  const { triggers } = readTriggers(
    "on:\n  pull_request:\n    branches: [develop]\n  # merge_group:\njobs: {}\n",
  );
  assert.deepEqual(triggers, ["pull_request"]);
});

test("a merge_group trigger without checks_requested is detected", () => {
  const { triggers, mergeGroupBody } = readTriggers(
    "on:\n  merge_group:\n  push:\n    branches: [develop]\njobs: {}\n",
  );
  assert.ok(triggers.includes("merge_group"));
  assert.doesNotMatch(mergeGroupBody, /checks_requested/);
});

test("an unguarded PR-only read is reported, a guarded one is not", () => {
  const workflow = [
    "jobs:",
    "  lint:",
    "    runs-on: ubuntu-latest",
    "    steps:",
    "      - name: Branch name",
    "        run: echo ${{ github.head_ref }}",
    "      - name: Guarded diff",
    "        if: github.event_name != 'merge_group'",
    "        run: git diff origin/${{ github.base_ref }}",
    "  body:",
    "    if: github.event_name != 'merge_group'",
    "    runs-on: ubuntu-latest",
    "    steps:",
    "      - run: echo ${{ github.event.pull_request.body }}",
    "",
  ].join("\n");
  const problems = unguardedPrOnlyReads(workflow);
  assert.deepEqual(
    problems.map((p) => p.line),
    [6],
    JSON.stringify(problems),
  );
});

test("PR-only context mentioned only in a comment is not a read", () => {
  const workflow =
    "jobs:\n  t:\n    steps:\n      # never use github.head_ref here\n      - run: true\n";
  assert.deepEqual(unguardedPrOnlyReads(workflow), []);
});

test("a concurrency group keyed on head_ref is detected", () => {
  const group = concurrencyGroup(
    "concurrency:\n  group: ci-${{ github.head_ref }}\n  cancel-in-progress: true\n",
  );
  assert.ok(UNSAFE_CONCURRENCY_KEY.some((re) => re.test(group)));
});

// ---------------------------------------------------------------------------
// The real workflow.
// ---------------------------------------------------------------------------

const ci = readFileSync(CI_YML, "utf8");

test("ci.yml produces the CI Required check", () => {
  assert.match(ci, /^ {4}name: CI Required\s*$/m);
});

test("ci.yml triggers on merge_group checks_requested", () => {
  const { triggers, mergeGroupBody } = readTriggers(ci);
  assert.ok(
    triggers.includes("merge_group"),
    `on: triggers are [${triggers.join(", ")}]`,
  );
  assert.match(mergeGroupBody, /types:\s*\[\s*checks_requested\s*\]/);
});

test("ci.yml reads no PR-only context without a merge_group guard", () => {
  assert.deepEqual(unguardedPrOnlyReads(ci), []);
});

test("ci.yml's concurrency group is safe on merge_group", () => {
  const group = concurrencyGroup(ci);
  assert.ok(group, "ci.yml has a top-level concurrency group");
  for (const re of UNSAFE_CONCURRENCY_KEY) assert.doesNotMatch(group, re);
});

test("CI Required treats a skipped quality job as passing", () => {
  assert.match(ci, /success\|skipped\)/);
});
