// Tests for the retro orchestrator. Every dependency is an injected stub — no fs, no network.
// Run: npm test (or `node --test lib/retro-core.test.mjs` from the repo root).
import { test } from "node:test";
import assert from "node:assert/strict";
import { runRetro, printOnlyRouter } from "./retro-core.mjs";

// The core treats a proposal as opaque — these fields are only here to prove
// the objects reach the router by reference and unmodified.
// Frozen, so any attempt by the core to mutate them would throw in strict mode.
const PROPOSALS = Object.freeze([
  Object.freeze({ target: "a", path: "x.md", risk: "low", proposed_change: "do a" }),
  Object.freeze({ target: "b", path: "y.md", risk: "low", proposed_change: "do b" }),
]);

test("runRetro wires load -> analyze -> route in order", async () => {
  const calls = [];
  const evidence = { topic: "t", n: 3 };
  const load = () => { calls.push("load"); return evidence; };
  const analyze = (ev, opts) => {
    calls.push("analyze");
    assert.equal(ev, evidence);          // analyzer receives the loader output
    assert.deepEqual(opts, { mode: "x" }); // opts passed through
    return { topic: ev.topic, proposals: PROPOSALS };
  };
  const route = (proposals, opts) => {
    calls.push("route");
    assert.equal(proposals.length, 2);
    assert.deepEqual(opts, { mode: "x" }); // opts passed through to router too
    return { routed: true, written: proposals.length };
  };

  const out = await runRetro({ load, analyze, route, opts: { mode: "x" } });
  assert.deepEqual(calls, ["load", "analyze", "route"]);
  assert.equal(out.evidence, evidence);
  assert.equal(out.analysis.topic, "t");
  assert.equal(out.proposals.length, 2);
  assert.deepEqual(out.routed, { routed: true, written: 2 });
});

test("proposals pass through to the router unmodified", async () => {
  let seen = null;
  await runRetro({
    load: () => ({}),
    analyze: () => ({ proposals: PROPOSALS }),
    route: (proposals) => { seen = proposals; return {}; },
  });
  // Same array reference — the core hands the proposals over untouched.
  assert.equal(seen, PROPOSALS);
});

test("with no route injected, the default print-only router runs", async () => {
  const out = await runRetro({
    load: () => ({}),
    analyze: () => ({ proposals: PROPOSALS }),
  });
  assert.deepEqual(out.routed, { routed: false, proposals: PROPOSALS });
  assert.equal(out.routed.proposals, PROPOSALS); // passed through by reference
  assert.equal(out.proposals.length, 2);
});

test("printOnly:true forces the print-only router even when a route is given", async () => {
  let realRouteCalled = false;
  const out = await runRetro({
    load: () => ({}),
    analyze: () => ({ proposals: PROPOSALS }),
    route: () => { realRouteCalled = true; return { routed: true }; },
    printOnly: true,
  });
  assert.equal(realRouteCalled, false);          // injected router skipped
  assert.equal(out.routed.routed, false);        // print-only sentinel
});

test("printOnlyRouter is a pure no-op returning the proposals", () => {
  const r = printOnlyRouter(PROPOSALS);
  assert.deepEqual(r, { routed: false, proposals: PROPOSALS });
  assert.deepEqual(printOnlyRouter(), { routed: false, proposals: [] });
});

test("runRetro awaits async load/analyze/route", async () => {
  const out = await runRetro({
    load: async () => ({ topic: "async" }),
    analyze: async (ev) => ({ proposals: PROPOSALS, topic: ev.topic }),
    route: async (p) => ({ routed: true, n: p.length }),
  });
  assert.equal(out.analysis.topic, "async");
  assert.deepEqual(out.routed, { routed: true, n: 2 });
});

test("runRetro tolerates an analyzer that returns no proposals key", async () => {
  const out = await runRetro({
    load: () => ({}),
    analyze: () => ({ topic: "empty" }), // no .proposals
  });
  assert.deepEqual(out.proposals, []);
  assert.deepEqual(out.routed, { routed: false, proposals: [] });
});

test("runRetro requires load() and analyze()", async () => {
  await assert.rejects(() => runRetro({ analyze: () => ({}) }), /load\(\) function is required/);
  await assert.rejects(() => runRetro({ load: () => ({}) }), /analyze\(\) function is required/);
});

test("runRetro() and runRetro(null) reject with the load() message, not a TypeError", async () => {
  await assert.rejects(() => runRetro(), /^Error: runRetro: a load\(\) function is required$/);
  await assert.rejects(() => runRetro(null), /^Error: runRetro: a load\(\) function is required$/);
});

test("a throwing loader propagates to the caller (runRetro rejects)", async () => {
  await assert.rejects(
    () => runRetro({
      load: () => { throw new Error("loader boom"); },
      analyze: () => ({ proposals: PROPOSALS }),
    }),
    /loader boom/,
  );
});

test("a throwing analyzer propagates to the caller (runRetro rejects)", async () => {
  await assert.rejects(
    () => runRetro({
      load: () => ({}),
      analyze: () => { throw new Error("analyzer boom"); },
    }),
    /analyzer boom/,
  );
});

test("a truthy non-function route falls back to the print-only router", async () => {
  const out = await runRetro({
    load: () => ({}),
    analyze: () => ({ proposals: PROPOSALS }),
    route: "not a function",
  });
  assert.deepEqual(out.routed, { routed: false, proposals: PROPOSALS });
});

test("falsy analysis.proposals values become []", async () => {
  for (const proposals of [undefined, null, 0, "", false]) {
    const out = await runRetro({
      load: () => ({}),
      analyze: () => ({ proposals }),
    });
    assert.deepEqual(out.proposals, []);
    assert.deepEqual(out.routed, { routed: false, proposals: [] });
  }
});

test("a null or undefined analysis yields proposals []", async () => {
  for (const analysis of [undefined, null]) {
    const out = await runRetro({ load: () => ({}), analyze: () => analysis });
    assert.equal(out.analysis, analysis);
    assert.deepEqual(out.proposals, []);
  }
});

test("when opts is omitted, analyze and route receive the same {} object", async () => {
  let analyzeOpts;
  let routeOpts;
  await runRetro({
    load: () => ({}),
    analyze: (_ev, opts) => { analyzeOpts = opts; return { proposals: PROPOSALS }; },
    route: (_p, opts) => { routeOpts = opts; return {}; },
  });
  assert.deepEqual(analyzeOpts, {});
  assert.equal(analyzeOpts, routeOpts);
});

test("a throwing router propagates to the caller (runRetro rejects)", async () => {
  await assert.rejects(
    () => runRetro({
      load: () => ({}),
      analyze: () => ({ proposals: PROPOSALS }),
      route: () => { throw new Error("router boom"); },
    }),
    /router boom/,
  );
});

test("null/undefined loader output passes straight through to analyze", async () => {
  for (const value of [undefined, null]) {
    let seen = "unset";
    const out = await runRetro({
      load: () => value,                // loader yields nothing
      analyze: (ev) => { seen = ev; return { proposals: [] }; },
    });
    assert.equal(seen, value);          // analyzer received the loader's value verbatim
    assert.equal(out.evidence, value);
    assert.deepEqual(out.proposals, []); // and runRetro did not crash before analyze
  }
});
