#!/usr/bin/env bash
# public-safe-lint.sh — a portable, org-agnostic file-shape scanner.
#
# The scanner invoked by the companion public-safe-lint.yml workflow. This script carries ZERO organization-specific strings -- only
# generic SHAPES that any open-source repository would want to catch in its
# own CI, including on pull requests from outside contributors where no
# repository secret is ever injected:
#   - local absolute filesystem paths (a personal username or home directory
#     leaking into a public file)
#   - home-directory-relative paths
#   - bare numeric issue references with no repository qualifier
#   - plus-addressed email aliases (personal test-account leakage)
#   - personal-attribution phrases
#
# This script must never be pointed at, or combined with, any private
# pattern inventory -- doing so would defeat the point of keeping it
# adoptable on fork pull requests, which receive no injected secrets or
# private config of any kind.
#
# Output discipline: this script reports file:line and a rule name only --
# it never prints the matched substring itself. A linter that prints the
# matched text into a public CI log republishes exactly what a leak-detector
# exists to prevent, so this discipline holds even though every pattern
# here is a generic shape rather than a specific secret.
#
# Every run also asserts, before trusting any clean result, that a known-bad
# seed value actually matches at least one rule (see the canary block
# below) -- this guards against a scanner that silently matches nothing
# while still reporting success.
set -uo pipefail

SCRIPT_NAME="$(basename "${BASH_SOURCE[0]}")"

usage() {
  cat <<EOF
usage: $SCRIPT_NAME <path-to-scan>

Scans <path-to-scan> for org-agnostic public-safety shapes (local absolute
paths, bare issue refs, +alias emails, personal-attribution phrases). Prints
file:line and rule name only -- never the matched text. Exits non-zero on
any hit, on a canary failure, or on a usage error.
EOF
}

if [ "${1:-}" = "-h" ] || [ "${1:-}" = "--help" ]; then
  usage
  exit 0
fi

ROOT="${1:?$(usage)}"

if [ ! -d "$ROOT" ]; then
  echo "FAIL: scan path does not exist or is not a directory: $ROOT" >&2
  exit 1
fi

# Directories never scanned: VCS metadata, dependencies, and local tool or
# scratch directories. The same list is used for the file count, the canary
# and the scan, so a local run matches CI.
EXCLUDE_DIRS=(.git node_modules .agents .codex .tmp .zenodotus)
EXCLUDE_FLAGS=()
for d in "${EXCLUDE_DIRS[@]}"; do
  EXCLUDE_FLAGS+=("--exclude-dir=$d")
done

# Rule table: name<TAB>case-mode<TAB>grep-E-pattern
# case-mode is `i` (case-insensitive) or `s` (case-sensitive). The
# personal-attribution rules depend on capitalisation (an initialism, a proper
# name), so they are case-sensitive; matching them case-insensitively would
# flag ordinary lowercase prose.
# Kept as an array of separate entries (never joined with a shell `|` into
# one combined alternation string): a `|` used as both a delimiter and an
# alternation operator inside a pattern can silently abort the expression in
# some tools -- exiting 0 and looking like it ran while matching nothing.
# One pattern per array entry avoids that collision entirely.
RULES=(
  $'local-absolute-path-users\ti\t(^|[^A-Za-z0-9_/])/Users/[A-Za-z0-9._-]+'
  $'local-absolute-path-home\ti\t(^|[^A-Za-z0-9_/])/home/[A-Za-z0-9._-]+'
  $'tilde-rooted-path\ti\t(^|[^A-Za-z0-9_~])~/[A-Za-z0-9._/-]+'
  $'bare-issue-ref\ti\t(^|[^0-9A-Za-z/])#[0-9]{2,5}\\b'
  $'plus-alias-email\ti\t[A-Za-z0-9._%-]+\\+[A-Za-z0-9._%-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}'
  $'personal-attribution-agreed-with\ts\tagreed with [A-Z]{2,4}\\b'
  $'personal-attribution-per-request\ts\tper [A-Z][a-z]+.s (request|call|note)'
)

RULE_COUNT="${#RULES[@]}"

# grep flags for a rule's case-mode.
rule_flags() {
  if [ "$1" = "s" ]; then
    printf "%s" "-rInE"
  else
    printf '%s' "-rIniE"
  fi
}

# --- Canary: before trusting a clean verdict, prove the scan path itself
# actually catches a known-bad seed for EACH rule. Guards the fail-open shapes
# where a rule silently matches nothing -- a '|'-joined alternation aborting the
# whole expression, a mistyped pattern -- all of which exit 0 and look like
# they ran.
_canary_dir="$(mktemp -d)"
trap 'rm -rf "$_canary_dir"' EXIT
# The known-bad shapes below are assembled from sub-fragments rather than
# written as a single contiguous literal. This script is copied verbatim
# into adopting repos and scanned along with everything else (the run step
# is fixed: `bash public-safe-lint.sh .`) -- a canary seed that appears as
# a matchable literal in this file's own source would make the script flag
# itself on every adopting repo, permanently failing the required check
# even on an otherwise-clean tree. Splitting the fragments keeps the
# *assembled* runtime string a faithful known-bad seed (it still matches
# its rule once written to a seed file) while the source line itself does
# not.
_hash='#'
# Case-statement rather than an associative array: macOS still ships bash 3.2.
seed_for() {
  case "$1" in
    local-absolute-path-users) printf '%s\n' "seed: /Us"'ers/exampleuser/scratch/file.txt' ;;
    local-absolute-path-home) printf '%s\n' "seed: /ho"'me/exampleuser/scratch/file.txt' ;;
    tilde-rooted-path) printf '%s\n' "seed: ~"'/exampledir/file.txt' ;;
    bare-issue-ref) printf '%s\n' "seed: bare ref ${_hash}"'4321 with no qualifier' ;;
    plus-alias-email) printf '%s\n' "seed: tester"'+canary@example.com' ;;
    personal-attribution-agreed-with) printf '%s\n' "seed: agreed wi"'th AB' ;;
    personal-attribution-per-request) printf '%s\n' "seed: per Ali"'ce'"'"'s request' ;;
    *) return 1 ;;
  esac
}

_canary_fail=0
for rule in "${RULES[@]}"; do
  IFS=$'\t' read -r _name _mode _pattern <<<"$rule"
  _seed_file="$_canary_dir/seed-$_name.txt"
  if ! seed_for "$_name" > "$_seed_file"; then
    echo "CANARY FAILED: rule '$_name' has no known-bad seed in $SCRIPT_NAME." >&2
    _canary_fail=1
    continue
  fi
  # shellcheck disable=SC2046 # rule_flags prints one option token
  if ! grep $(rule_flags "$_mode") "$_pattern" "$_seed_file" >/dev/null 2>&1; then
    echo "CANARY FAILED: known-bad seed did not match rule '$_name' in $SCRIPT_NAME." >&2
    _canary_fail=1
  fi
done

if [ "$_canary_fail" -ne 0 ]; then
  echo "The scan path itself is broken -- refusing to trust a clean verdict." >&2
  exit 1
fi
echo "canary: ok (a known-bad seed matched each of the $RULE_COUNT loaded rule(s))"
rm -rf "$_canary_dir"
trap - EXIT

# --- Real scan. file:line + rule name only -- never the matched text.
FAIL=0
_prune=(-name "${EXCLUDE_DIRS[0]}")
for d in "${EXCLUDE_DIRS[@]:1}"; do
  _prune+=(-o -name "$d")
done
FILES_SCANNED="$(find "$ROOT" \( "${_prune[@]}" \) -prune -o -type f -print 2>/dev/null | wc -l | tr -d ' ')"

for rule in "${RULES[@]}"; do
  IFS=$'\t' read -r name mode pattern <<<"$rule"

  # shellcheck disable=SC2046 # rule_flags prints one option token
  if hits=$(grep $(rule_flags "$mode") "$pattern" "$ROOT" "${EXCLUDE_FLAGS[@]}" 2>/dev/null); then
    FAIL=1
    while IFS= read -r hitline; do
      file_part="${hitline%%:*}"
      rest="${hitline#*:}"
      line_part="${rest%%:*}"
      echo "FAIL [$name]: ${file_part}:${line_part}"
    done <<<"$hits"
  fi
done

echo "== public-safe-lint coverage =="
echo "rules evaluated: $RULE_COUNT"
echo "files scanned:   $FILES_SCANNED"
echo "scan target:     $ROOT"

if [ "$FAIL" -ne 0 ]; then
  echo "verdict:         FAIL -- see FAIL lines above (file:line + rule name only)"
  exit 1
fi

echo "verdict:         clean against $RULE_COUNT rule(s) over $FILES_SCANNED file(s)"
exit 0
