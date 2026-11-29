// retro-core.mjs — the retrospective orchestrator.
//
// A retro is three pluggable pieces:
//   - LOADER   load()                  -> evidence        (read the evidence)
//   - ANALYZER analyze(evidence, opts) -> { proposals[], ...summary }
//                                         (compare intent vs outcome -> structured proposals)
//   - ROUTER   route(proposals, opts)  -> routed          (perform the side effect)
//
// runRetro wires them: load -> analyze -> route, and returns the evidence, the
// analysis, the proposals, and whatever the router returned.
//
// HARD BOUNDARY: the core NEVER commits a change of its own. It only hands the
// proposals to the injected router. The default router is print-only: it
// performs no side effect and returns `{ routed: false, proposals }` with the
// proposals passed through unmodified, so a retro is offline-testable until a
// real router is injected. Any side effect is the router's responsibility, and
// a router is expected to write proposals out for review rather than apply
// them — the core gives it no path to commit.

/**
 * Default router: print-only. Performs no side effect and routes nothing.
 * Returns a sentinel so callers can tell a no-route run from a routed one.
 * Any falsy `proposals` value is replaced by `[]`.
 *
 * @param {object[]} [proposals]
 * @returns {{ routed: false, proposals: object[] }}
 */
export function printOnlyRouter(proposals) {
  return { routed: false, proposals: proposals || [] };
}

/**
 * Run a retrospective: read evidence, analyze it into proposals, route them.
 *
 * Rejects if `cfg.load` or `cfg.analyze` is not a function (including when
 * `cfg` itself is omitted or null), and propagates anything a piece throws.
 *
 * @param {object} [cfg]
 * @param {Function} cfg.load        () => evidence. Required loader.
 * @param {Function} cfg.analyze     (evidence, opts) => { proposals[], ... }. Required analyzer.
 * @param {Function} [cfg.route]     (proposals, opts) => routed. Router; defaults to printOnlyRouter.
 * @param {*} [cfg.printOnly]        Any truthy value forces the print-only router and ignores cfg.route.
 * @param {object} [cfg.opts]        Passed through to analyze() and route(); defaults to `{}`.
 * @returns {Promise<{ evidence: *, analysis: *, proposals: object[], routed: * }>}
 */
export async function runRetro(cfg) {
  const c = cfg ?? {};
  const { load, analyze, opts = {} } = c;
  if (typeof load !== "function") {
    throw new Error("runRetro: a load() function is required");
  }
  if (typeof analyze !== "function") {
    throw new Error("runRetro: an analyze() function is required");
  }
  const route = (c.printOnly || typeof c.route !== "function")
    ? printOnlyRouter
    : c.route;

  const evidence = await load();
  const analysis = await analyze(evidence, opts);
  const proposals = (analysis && analysis.proposals) || [];
  const routed = await route(proposals, opts);

  return { evidence, analysis, proposals, routed };
}
