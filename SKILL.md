---
name: retro-core
description: Retrospective orchestrator — read evidence, compare intent vs outcome, propose, route. A retro process supplies a loader, an analyzer, and a router; retro-core calls them in order and guarantees the core never applies a change itself. Consumed either as a library or as a contract an agent-driven process conforms to.
user-invocable: false
---

# retro-core

A retrospective orchestrator. Every retrospective walks the same conceptual
flow: **read evidence -> compare intent vs outcome -> propose -> route**. A retro
process plugs three pieces into the core, and the core calls them in order:

```
LOADER    load()                  -> evidence                     (read)
ANALYZER  analyze(evidence, opts) -> { proposals[], ...summary }  (compare, propose)
ROUTER    route(proposals, opts)  -> routed                       (route)
```

The flow has four conceptual steps and the code has three calls: the analyzer
covers both "compare" and "propose".

The core performs no side effect of its own. Every side effect belongs to the
injected router.

> `README.md` documents the API surface — options, return shape, and errors.
> This file documents the *contract*: what each piece is responsible for, the
> boundary the core guarantees, and what it means for a process to conform to
> the flow without importing the code.

## The contract (`lib/retro-core.mjs`)

```js
import { runRetro } from 'retro-core';

const { evidence, analysis, proposals, routed } = await runRetro({
  load,            // REQUIRED () => evidence            — read the evidence
  analyze,         // REQUIRED (evidence, opts) => { proposals[], ... } — intent vs outcome
  route,           // optional (proposals, opts) => routed — perform the side effect
  printOnly,       // optional: any truthy value forces the print-only router (ignores `route`)
  opts,            // optional: passed through to analyze() AND route()
});
```

- **LOADER** reads the evidence for the run (a run record, a ledger slice, a set
  of retro entries). It returns whatever shape the analyzer expects.
- **ANALYZER** compares where the run was *meant* to go against where it *landed*
  and returns structured `proposals[]` (plus any summary fields). It should only
  derive proposals, not act on them.
- **ROUTER** performs the side effect for the proposals. The default is
  `printOnlyRouter`, which performs no side effect, routes nothing, and returns
  `{ routed: false, proposals }` with the proposals unmodified, so a retro is
  offline-testable until a real router is wired. A typical router writes each
  proposal out somewhere a human reviews it.

`opts` flows to both the analyzer and the router so a process can thread topic,
session context, output directory, and a print-only flag through one channel.

## Hard boundary — the core never applies a change

The core NEVER edits or commits a file. It only hands `proposals[]` to the
injected router. The intended shape for a router is the soft path: write the
proposals out for review, so that the change which eventually lands is a human's
visible decision. A process that wires retro-core inherits that boundary for the
core's part: the core gives it no path to commit. What a router itself does is
the process's responsibility.

## How a process wires it

A retro process supplies its own three pieces:

1. a **loader** for its evidence,
2. an **analyzer** that derives its domain proposals (carrying any domain
   boundary notes verbatim — e.g. a constraint that a given retro may propose
   only process changes, never content changes), and
3. a **router** (default: print-only; typically one that writes the proposals
   out for review).

A CLI flag like `--print-only` maps to `printOnly: true`, which forces
`printOnlyRouter` and writes nothing.

## Two kinds of consumer

retro-core is a contract first and a `lib/` second. Consumers come in two shapes,
both bound by the same flow (read -> compare -> propose -> route) and the same
boundary:

1. **Code process** — a module that imports `runRetro` and supplies real
   `load` / `analyze` / `route` functions. Use this when the evidence is
   structured and the analysis is deterministic.
2. **Agent-driven retro** — a process whose loader, analyzer, and router are
   *procedures an agent performs* (a query, a diff of the trail left behind,
   reading prior retro entries, a plus/minus/delta judgement), not a JS engine.
   It does not import `lib/` — it **conforms to** this contract: it names its
   situational LOADER, ANALYZER, and ROUTER, follows read -> compare -> propose
   -> route in that order, and keeps the never-apply boundary. This file is the
   single statement of the flow; the process supplies only its situational
   pieces and its approval gate.

A process that adopts retro-core should keep its own routing and approval gate
and its existing output destinations: retro-core standardizes the flow, it does
not change where a retro's proposals land or who approves them.

## Tests

```
npm test
```

Runs both suites. The library suite (`lib/retro-core.test.mjs`) uses injected
loader/analyzer/router stubs, with no filesystem and no network access; it covers
the load -> analyze -> route order, `opts` pass-through, proposals reaching the
router unmodified, the print-only path, error propagation, and the
required-function guard. The resolve-check suite (`scripts/check-resolve.test.mjs`)
builds fixture trees in a temporary directory.
