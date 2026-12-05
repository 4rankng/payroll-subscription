#!/usr/bin/env bash
# Architecture guardrails (see CLAUDE.md non-negotiable rules and
# docs/decisions/ADR-001-ddd-clean-architecture.md).
#
#   1. Domain layer must not import frameworks (Gin, GORM, net/http, Redis).
#   2. Transaction closures must use the transaction context they are handed.
#
# Both rules drifted because nothing enforced them. This script is the
# enforcement point; wire it into `make lint`.
set -euo pipefail

cd "$(dirname "$0")/.."

fail=0

# ---------------------------------------------------------------------------
# 1. Domain layer framework imports
# ---------------------------------------------------------------------------
# Allowlist: files that still name a framework. Each entry is a known, tracked
# ADR-001 violation. Remove an entry only when that file is cleaned up — the
# guard exists to stop NEW violations, not to hide these.
# Empty since the de-GORM pass (domain TX port is opaque; payrate/audit hooks
# moved into the persistence layer). Keep the mechanism for future regressions.
ALLOWLIST=()

FORBIDDEN='^\s*"(github\.com/gin-gonic/gin|gorm\.io/gorm|gorm\.io/driver/[a-z]+|net/http|github\.com/redis/go-redis[a-z0-9/-]*)"'

is_allowlisted() {
  local rel="$1"
  for allowed in ${ALLOWLIST[@]+"${ALLOWLIST[@]}"}; do
    [[ "$rel" == "$allowed" ]] && return 0
  done
  return 1
}

echo "🔍 Checking internal/domain for framework imports..."
while IFS= read -r file; do
  rel="${file#./}"
  if is_allowlisted "$rel"; then
    continue
  fi
  if hits=$(grep -nE "$FORBIDDEN" "$file" || true); [[ -n "$hits" ]]; then
    echo "❌ ADR-001 violation in $rel:"
    echo "$hits" | sed 's/^/     /'
    fail=1
  fi
done < <(find ./internal/domain -name '*.go' -not -name '*_test.go')

# Report allowlisted violations so they stay visible rather than forgotten.
for allowed in ${ALLOWLIST[@]+"${ALLOWLIST[@]}"}; do
  if [[ -f "$allowed" ]]; then
    if hits=$(grep -nE "$FORBIDDEN" "$allowed" || true); [[ -n "$hits" ]]; then
      echo "⚠️  allowlisted (tracked ADR-001 debt): $allowed"
    fi
  fi
done

# ---------------------------------------------------------------------------
# 2. Transaction closures must use txCtx
# ---------------------------------------------------------------------------
# A closure that declares `func(txCtx context.Context)` but forwards the outer
# `ctx` makes every repository fall back to the base connection, silently
# dropping atomicity. That defect shipped in the timesheet service.
echo "🔍 Checking transaction closures use the context they are handed..."
violations="$(python3 ./scripts/check_tx_closures.py internal)"

if [[ -n "$violations" ]]; then
  echo "❌ Transaction closure declares txCtx but never uses it:"
  echo "$violations" | sed 's/^/     /'
  echo "   Fix: pass txCtx (not ctx) to every repository/domain-service call in the closure."
  fail=1
fi

if [[ $fail -ne 0 ]]; then
  echo "❌ Architecture guardrails failed."
  exit 1
fi

echo "✅ Architecture guardrails passed."
