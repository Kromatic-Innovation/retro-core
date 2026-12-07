# Changelog

All notable changes to this package. Versioning policy: see
[`CONTRIBUTING.md`](CONTRIBUTING.md#releasing-maintainers).

## [Unreleased]

### Changed

- CI: the `CI Required` workflow now also runs on GitHub merge-queue batches
  (`merge_group`), so `develop` can require a merge queue. A new suite,
  `scripts/ci-workflow.test.mjs`, asserts the trigger, the guard on PR-only
  context, and a merge-queue-safe concurrency key.

## [0.1.1] - 2026-11-29

### Fixed

- `runRetro()` and `runRetro(null)` now reject with the documented
  `runRetro: a load() function is required` error instead of a raw `TypeError`.

### Changed

- README rewritten: self-contained runnable examples, a north star and
  non-goals, accurate option and return semantics (including how a non-function
  `route` and a truthy `printOnly` behave), an ES-module-only note, and a
  repository map. JSDoc and header comments corrected to match.
- The published file's header comments no longer carry pre-release internal
  references.
- `package.json`: the description now calls the package a retrospective
  orchestrator, and the `agent` and `pipeline` keywords are dropped. All other
  metadata, including `engines`, is unchanged from the published 0.1.0.

### Added

- `SECURITY.md` with a private vulnerability-reporting policy.

### Release process

- First release published through the tag-triggered, OIDC Trusted Publishing
  workflow, with npm provenance. GitHub Releases are now created automatically
  from the matching changelog section.

## [0.1.0] - 2026-08-16

- Initial release: `runRetro` wires a loader, an analyzer, and a router into one
  run and returns the evidence, the analysis, the proposals, and the router's
  result.
- `printOnlyRouter`, the default router: performs no side effect and returns
  `{ routed: false, proposals }`.
