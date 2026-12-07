# retro-core

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](https://github.com/Kromatic-Innovation/retro-core/blob/develop/LICENSE)

A retrospective orchestrator. It wires three pluggable pieces — a **loader**,
an **analyzer**, and a **router** — into a single run, and returns what each of
them produced.

The core performs **no side effects of its own**. It never writes a file, never
commits, and never calls out to a network. Any effect a retro has comes from
the pieces you supply, and the default router is print-only. (Whether your
loader and analyzer are themselves free of side effects is up to you.)

## North star

retro-core exists to be **the smallest possible orchestrator** for a
retrospective — a skeleton of read evidence → compare intent vs. outcome →
propose → route. It is finished when it is boring. Concretely:

- **One job.** Call `load`, then `analyze`, then `route`, in that order, and
  return what they produced. Nothing else belongs in the core.
- **The core never applies a change.** It hands proposals to an injected router
  and has no path to commit, write, or publish anything itself. This is a
  guarantee about the core: a router you supply can do anything you write it to
  do.
- **Zero dependencies, offline tests, 100% coverage of `lib/`.**

**Non-goals** — these are out of scope by design, not by oversight: domain
analysis, storage, scheduling, CLIs, LLM calls, built-in routers beyond the
print-only default, and any dependency. Those belong in the caller's pieces.

## Status

**Maintenance, pre-1.0.** retro-core is maintained on a best-effort basis: bug
fixes and security fixes only. No new features are planned. Issues and pull
requests that fix bugs are welcome; feature requests are unlikely to be taken
up. While the major version is `0`, a minor release may change the API; see the
[changelog](https://github.com/Kromatic-Innovation/retro-core/blob/develop/CHANGELOG.md).
Report security issues privately, as described in
[`SECURITY.md`](https://github.com/Kromatic-Innovation/retro-core/blob/develop/SECURITY.md).

## Install

```sh
npm install retro-core
```

Requires Node.js **>= 22.8.0**. The package has no dependencies and needs no
build step.

retro-core is an **ES module** and is used with `import`. `require()` works only
on Node versions that support `require(esm)` (Node 22.12 and later).

## Usage

This snippet is self-contained: save it as `retro.mjs` and run `node retro.mjs`.

```js
import { runRetro } from 'retro-core';

const { evidence, analysis, proposals, routed } = await runRetro({
  // loader: read the evidence
  load: () => [
    { task: 'ship feature', intended: 'done', outcome: 'done' },
    { task: 'write docs', intended: 'done', outcome: 'skipped' },
  ],
  // analyzer: compare intent against outcome, return proposals
  analyze: (evidence, opts) => ({
    proposals: evidence
      .filter((row) => row.intended !== row.outcome)
      .map((row) => ({ target: row.task, change: `revisit ${row.task} (${opts.team})` })),
  }),
  // router: perform the side effect. This one just prints; a real router might
  // write each proposal to a file for human review.
  route: (proposals, opts) => {
    for (const p of proposals) console.log(`[${opts.team}] ${p.target}: ${p.change}`);
    return { routed: true, count: proposals.length };
  },
  opts: { team: 'platform' },
});

console.log({ evidence, analysis, proposals, routed });
```

Leave out the router for a dry run. Nothing is routed, and the result says so:

```js
import { runRetro } from 'retro-core';

const out = await runRetro({
  load: () => ({ ran: 3, failed: 1 }),
  analyze: (evidence) => ({ proposals: evidence.failed ? [{ change: 'investigate failures' }] : [] }),
});
console.log(out.routed); // { routed: false, proposals: [ { change: 'investigate failures' } ] }
```

## The loader / analyzer / router contract

| Piece        | Signature                             | Responsibility                                                                        |
| ------------ | ------------------------------------- | ------------------------------------------------------------------------------------- |
| **loader**   | `load() => evidence`                  | Read the evidence. Required. May be async.                                             |
| **analyzer** | `analyze(evidence, opts) => analysis` | Compare intent against outcome; return `{ proposals[], ... }`. Required. May be async.  |
| **router**   | `route(proposals, opts) => routed`    | Perform the side effect. Optional — defaults to print-only. May be async.               |

`runRetro` calls them in exactly that order — `load` → `analyze` → `route` —
awaiting each, and passes `opts` through to both the analyzer and the router.
When `opts` is omitted, the same `{}` object is passed to both. The evidence the
loader returns reaches the analyzer verbatim, including `undefined`.

### `runRetro(cfg)`

| Option      | Type       | Default           | Notes                                                                                       |
| ----------- | ---------- | ----------------- | ------------------------------------------------------------------------------------------- |
| `load`      | `function` | — (**required**)  | Rejects with `Error('runRetro: a load() function is required')` if absent.                    |
| `analyze`   | `function` | — (**required**)  | Rejects with `Error('runRetro: an analyze() function is required')` if absent.                |
| `route`     | `function` | `printOnlyRouter` | Used only when it is a function and `printOnly` is falsy. Any other value, such as a non-function truthy one, falls back to the print-only router. |
| `printOnly` | any        | falsy             | Any truthy value forces the print-only router and ignores `route` entirely.                   |
| `opts`      | `object`   | `{}`              | Passed through to `analyze` and `route`.                                                      |

`cfg` itself is optional: `runRetro()` and `runRetro(null)` reject with the
`load` message above.

Returns a Promise resolving to `{ evidence, analysis, proposals, routed }`.
`proposals` is `analysis.proposals` when truthy, otherwise `[]`; it is not
validated as an array and is handed to the router by reference, unmodified.

Anything a piece throws propagates to the caller: `runRetro` rejects rather than
swallowing it.

### `printOnlyRouter(proposals)`

The default router. It performs no side effect and returns
`{ routed: false, proposals: proposals || [] }` — any falsy input becomes `[]`.
The `routed: false` sentinel is how a caller distinguishes a dry run from a run
that actually performed something.

## Repository map

For contributors. Only `lib/retro-core.mjs` ships in the npm tarball, together
with this README, `LICENSE`, and `package.json`.

| Path | What it is |
| --- | --- |
| `lib/retro-core.mjs` | The entire library, under 100 lines. |
| `lib/retro-core.test.mjs` | Unit tests for the library: injected stubs only, no filesystem and no network. |
| `SKILL.md` | The contract in prose: what each piece owes and how an agent-driven process conforms without importing the code. |
| `scripts/check-resolve.mjs` | CI check that every relative import and reference in the repo's JS and shell files resolves inside this repo. |
| `scripts/check-resolve.test.mjs` | Tests for that check; they build fixtures in a temporary directory. |
| `scripts/ci-workflow.test.mjs` | Asserts `.github/workflows/ci.yml` stays merge-queue safe: a `merge_group` trigger, guarded PR-only context, a safe concurrency key. |
| `public-safe-lint.sh` | CI scan that keeps local paths and private references out of public files. |
| `.github/workflows/` | CI, release (npm, tag-triggered), and repository hygiene workflows. |
| `CHANGELOG.md`, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md` | Release history and project policies. |
| `LICENSE`, `package.json` | Apache-2.0 license text and package metadata. |

## Development

```sh
npm test              # all three suites
npm run test:coverage # 100% floor on lib/retro-core.mjs
npm run check:resolve # relative references resolve in-repo
```

See [`CONTRIBUTING.md`](https://github.com/Kromatic-Innovation/retro-core/blob/develop/CONTRIBUTING.md)
for the branch model, the full set of checks CI runs, and the release process.
Participation is governed by the
[Code of Conduct](https://github.com/Kromatic-Innovation/retro-core/blob/develop/CODE_OF_CONDUCT.md).

## License

Apache-2.0 — see
[`LICENSE`](https://github.com/Kromatic-Innovation/retro-core/blob/develop/LICENSE).
