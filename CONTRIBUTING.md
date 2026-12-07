# Contributing to retro-core

Thanks for your interest. `retro-core` is a small, zero-dependency ESM module
with a deliberately narrow scope: it wires a **loader**, an **analyzer**, and a
**router** into one run and returns what each produced. The core performs no
side effect of its own.

**The project is in maintenance mode: bug fixes and security fixes only.** A
change that is not a bug or security fix almost certainly does not belong here;
check it against the **North star** and **Non-goals** in
[`README.md`](README.md) first.

Read [`SKILL.md`](SKILL.md) before proposing a change to the contract — it
documents what each of the three pieces owes, and the boundary the core
guarantees. [`README.md`](README.md) is the API surface.

## Ground rules

- **Zero runtime dependencies.** Loaders, analyzers, and routers are *injected*,
  never imported. The package must stay dependency-free.
- **The core never applies a change.** It hands `proposals[]` to the injected
  router and has no path to commit. A change that gives it one is out of scope
  by design, not by oversight.
- **Offline tests only.** The library suite (`lib/retro-core.test.mjs`) injects
  stubs and touches neither the filesystem nor the network, and imports only
  `node:test` and `node:assert/strict`. The resolve-check suite
  (`scripts/check-resolve.test.mjs`) writes fixture trees to a temporary
  directory and never touches the network. The CI-workflow suite
  (`scripts/ci-workflow.test.mjs`) reads `.github/workflows/ci.yml` and asserts
  it stays merge-queue safe.
- **The coverage floor is a lock, not a target.** `lib/retro-core.mjs` is held at
  100% lines, branches, and functions. If it goes red, cover the line — do not
  lower the threshold.
- **Keep scope tight.** Domain-specific analysis and routing belong in the
  caller's pieces, not in the core.

## Development

```bash
git clone https://github.com/Kromatic-Innovation/retro-core.git
cd retro-core
npm test              # node --test — all three suites
npm run test:coverage # the 100% floor on lib/retro-core.mjs
npm run check:resolve # every relative import/reference in JS and shell files resolves in-repo
bash public-safe-lint.sh .   # the public-safety scan CI also runs
```

Requires Node.js **>= 22.8.0**. There is no install step and there are no
dependencies: the suites import only Node built-ins.

### What CI runs

[`ci.yml`](.github/workflows/ci.yml) has three quality jobs — `Test` (on Node
22.8.0 and the latest 22.x), `Coverage`, and `Resolve check` — which a fourth
job, `CI Required`, aggregates into a single check. That check is what the
`develop` → `main` promotion gate reads, so it covers `ci.yml` only. These
workflows run alongside it and are separate checks:

- `public-safe-lint.yml` — `bash public-safe-lint.sh .`
- `secret-scan.yml` — TruffleHog over the PR diff, and weekly over history
- `dependency-review.yml` — flags vulnerable or disallowed dependencies on PRs
- `scorecard.yml` — OpenSSF Scorecard, on a weekly schedule and on pushes

## Pull requests

**Branch model:** `develop` is the default branch and the integration target for
all contributions; `main` is the release ref that `develop` is promoted to (see
[`promote-main.yml`](.github/workflows/promote-main.yml)). Branch from `develop`
and open your PR against `develop`.

1. Branch from `develop`.
2. Add or update offline tests for any behavior change.
3. Keep the public API stable (`runRetro`, `printOnlyRouter`). This is a pre-1.0
   library; a breaking change needs a clear rationale and a semver bump.
4. Ensure `npm test`, `npm run test:coverage`, `npm run check:resolve`, and
   `bash public-safe-lint.sh .` are green, and that `npm pack --dry-run` lists
   only `LICENSE`, `README.md`, `lib/retro-core.mjs`, and `package.json`.
5. Open the PR against `develop`, describe the change, and link any issue.

## Releasing (maintainers)

`retro-core` follows [Semantic Versioning](https://semver.org/) and is **pre-1.0
(0.x)** — while the major version is `0`, a **minor** bump may include breaking
changes and a **patch** bump is backward-compatible fixes only.

Publishing is driven by [`release.yml`](.github/workflows/release.yml), which
runs when a `vX.Y.Z` tag is pushed. It has three jobs:

1. **`test`** — checks that the tag matches `package.json#version` and that the
   tagged commit is on `main`, then runs `npm ci`, the build and test scripts
   where present, and `npm pack`.
2. **`publish`** — runs in the `release` GitHub environment and publishes that
   tarball with `npm publish --provenance`. It authenticates through OIDC
   (npm Trusted Publishing); no npm token is stored anywhere. The npm package
   must be configured with a Trusted Publisher: provider GitHub Actions,
   repository `Kromatic-Innovation/retro-core`, workflow `release.yml`,
   environment `release`.
3. **`gh-release`** — after a successful publish, creates the GitHub Release
   automatically, using the body of the matching `CHANGELOG.md` section (or
   generated notes if none matches).

To cut a release:

1. Add a `## [X.Y.Z] - YYYY-MM-DD` section to [`CHANGELOG.md`](CHANGELOG.md).
   The heading format is load-bearing: the release workflow uses the section
   whose heading starts with exactly `## [X.Y.Z]` as the GitHub Release body.
2. Bump `version` in `package.json`, and refresh the lockfile with
   `npm install --package-lock-only`, in a PR against `develop`.
3. Merge, and promote `develop` to `main`.
4. Create an **annotated** tag on the promoted commit and push it — **this
   publishes**:
   `git tag -a vX.Y.Z -m "retro-core vX.Y.Z" <sha-on-main> && git push origin vX.Y.Z`.

**Rolling back a bad release.** npm never allows a version number to be reused
after it has been unpublished, and unrestricted unpublish is only available
within 72 hours of publishing. **Prefer deprecation:**
`npm deprecate retro-core@<version> "<reason>"` warns installers without
breaking existing pins; then cut a fixed version. Reserve `npm unpublish` for a
genuinely broken or leaked publish inside that window.

## Reporting bugs and security issues

Open an [issue](https://github.com/Kromatic-Innovation/retro-core/issues) for a
bug. Because the project is in maintenance mode, feature requests are unlikely
to be taken up. Do not report security vulnerabilities in a public issue; follow
[`SECURITY.md`](SECURITY.md) instead.

By contributing you agree that your contributions are licensed under the
project's [Apache-2.0](LICENSE) license.
