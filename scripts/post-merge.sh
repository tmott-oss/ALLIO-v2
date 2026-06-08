#!/bin/bash
set -e

echo "=== Post-Merge Setup ==="

echo "[0/4] Scanning .replit for leaked secret names in [userenv.shared]..."
# Denylist of secret names that must NEVER appear as plaintext in .replit's
# [userenv.shared] block. These belong in the Replit secret store only.
# If a task agent re-introduces one (e.g. by reading process.env and
# round-tripping it through setEnvVars), this guard will fail the merge.
SECRET_DENYLIST_REGEX='^[[:space:]]*(WP_SSO_SECRET1?|WP_APPLICATION_PASSWORD|SIGNNOW_CLIENT_SECRET|SIGNNOW_API_KEY|SIGNNOW_PASSWORD|SIGNNOW_BASIC_TOKEN|SIGNNOW_REFRESH_TOKEN|SIGNNOW_ACCESS_TOKEN|SIGNNOW_BAT_TOKEN|RUPA_PASSWORD|OPENAI_API_KEY|ANTHROPIC_API_KEY|HUGGINGFACE_API_KEY|STRIPE_SECRET_KEY|STRIPE_WEBHOOK_SECRET|SESSION_SECRET|JWT_SECRET|TELEGRAM_BOT_TOKEN|DATABASE_URL|PGPASSWORD|GOOGLE_CLIENT_SECRET|GITHUB_CLIENT_SECRET|PREVIEW_TOKEN_SECRET|CORE_API_KEY|OPENCLAW_API_KEY|PUBMED_API_KEY|VITE_ALLIO_API_KEY|WC_CONSUMER_KEY|WC_CONSUMER_SECRET|VPS_PASSWORD)[[:space:]]*='
if [ -f .replit ]; then
  # Extract just the [userenv.shared] block, stop at next [section].
  USERENV_BLOCK=$(awk '
    /^[[:space:]]*\[userenv\.shared\][[:space:]]*$/ { in_block=1; next }
    /^[[:space:]]*\[/ { if (in_block) in_block=0 }
    in_block { print }
  ' .replit)
  if echo "$USERENV_BLOCK" | grep -E "$SECRET_DENYLIST_REGEX" >/dev/null 2>&1; then
    echo "  [FAIL] .replit [userenv.shared] contains plaintext secret(s):"
    echo "$USERENV_BLOCK" | grep -E "$SECRET_DENYLIST_REGEX" | sed 's/=.*/= <REDACTED>/' | sed 's/^/    /'
    echo "  These names belong in the Replit secret store only. Remove them"
    echo "  from .replit via the environment-secrets tool (deleteEnvVars)."
    exit 1
  fi
  echo "  [PASS] No leaked secret names found in [userenv.shared]."
fi

echo "[0a/4] Scanning api-server for module-top eager AI client construction..."
# Any pattern like `^const NAME = new (OpenAI|Anthropic|GoogleGenAI)(...)` at
# the top level of an api-server service or route file means a missing API
# key would crash the entire server at boot time (the SDK constructors throw
# synchronously on missing credentials). Every AI client MUST go through the
# lazy shims in `artifacts/api-server/src/utils/openai-key.ts` (the `openai`
# proxy) or `artifacts/api-server/src/utils/ai-clients.ts` (the `anthropic`
# and `gemini` proxies) so importing a service file can never crash boot.
# CLI scripts under `artifacts/api-server/src/scripts/` are exempt — they
# run on demand, not at server start.
# Match any top-level (no leading whitespace) declaration that constructs an
# AI client eagerly: `const`, `let`, `var`, optionally prefixed by `export`,
# with optional type annotation, e.g.
#   const x = new OpenAI(...)
#   export const x: OpenAI = new OpenAI(...)
#   let y = new Anthropic(...)
EAGER_AI_REGEX='^(export[[:space:]]+)?(const|let|var)[[:space:]]+[A-Za-z_][A-Za-z0-9_]*([[:space:]]*:[[:space:]]*[A-Za-z_][A-Za-z0-9_<>,. \t]*)?[[:space:]]*=[[:space:]]*new[[:space:]]+(OpenAI|Anthropic|GoogleGenAI)[[:space:]]*\('
EAGER_HITS=$(grep -RnE "$EAGER_AI_REGEX" \
  artifacts/api-server/src/services \
  artifacts/api-server/src/routes 2>/dev/null || true)
if [ -n "$EAGER_HITS" ]; then
  echo "  [FAIL] Module-top eager AI client construction detected:"
  echo "$EAGER_HITS" | sed 's/^/    /'
  echo ""
  echo "  These will crash the API server at boot if the corresponding API"
  echo "  key is missing. Replace with the lazy shim:"
  echo "    import { openai }    from \"../utils/openai-key\";   // OpenAI"
  echo "    import { anthropic } from \"../utils/ai-clients\";   // Anthropic"
  echo "    import { gemini }    from \"../utils/ai-clients\";   // Gemini"
  exit 1
fi
echo "  [PASS] No module-top eager AI client construction."

echo "[1/4] Installing dependencies..."
pnpm install --no-frozen-lockfile

# Ensure Playwright browser binaries are installed for headless-browser agents
# (PIXEL testing subagent, e2e tests, browser-use, etc.). Replit's NixOS
# container ships without them by default and validation requires sudo, so
# we skip host validation and rely on libgbm at launch time (see docs/playwright-browsers.md).
if [ -d node_modules/playwright-core ] || compgen -G "node_modules/.pnpm/playwright-core@*" >/dev/null; then
  if [ ! -d "$HOME/.cache/ms-playwright" ] && [ ! -d "$PWD/.cache/ms-playwright" ]; then
    echo "  Installing Playwright browsers (chromium, firefox, webkit)..."
    PW_LOG=$(mktemp)
    if PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1 npx playwright install chromium firefox webkit >"$PW_LOG" 2>&1; then
      tail -n 5 "$PW_LOG"
      echo "  [PASS] Playwright browsers installed."
    else
      PW_EXIT=$?
      tail -n 20 "$PW_LOG"
      echo "  [WARN] Playwright browser install failed (exit $PW_EXIT) — PIXEL/e2e tests may not run. See docs/playwright-browsers.md"
    fi
    rm -f "$PW_LOG"
  else
    echo "  Playwright browsers already installed."
  fi

  # Always re-run setup_env.sh to (a) refresh the LD_LIBRARY_PATH cache file
  # used by agents and (b) idempotently patch the WebKit MiniBrowser wrapper
  # to preserve the parent LD_LIBRARY_PATH. The patch survives re-downloads
  # because the wrapper is small and the marker comment prevents double-patching.
  # shellcheck disable=SC1091
  source .agents/skills/browser-use/scripts/setup_env.sh >/dev/null 2>&1 || true
fi

echo "[2/4] Syncing database schema..."
pnpm --filter @workspace/api-server run db:push 2>&1 || {
  echo "[WARN] db:push failed — may need manual review. Run: pnpm --filter @workspace/api-server run db:push"
  echo "[WARN] Do NOT auto-confirm destructive changes without reviewing the diff."
}

echo "[3/4] Running completion verification checks..."

ERRORS=0

echo "  Checking TypeScript..."
if ! pnpm run typecheck 2>&1; then
  echo "  [FAIL] TypeScript errors detected"
  ERRORS=$((ERRORS + 1))
fi

echo "[4/4] Running API endpoint verification..."

API_RUNNING=false
if curl -sf http://localhost:5000/api/health > /dev/null 2>&1; then
  API_RUNNING=true
  echo "  [PASS] API is running"
else
  echo "  [SKIP] API is not running — endpoint verification skipped"
  echo "         To run manually: PORT=5000 pnpm --filter @workspace/api-server run dev &"
fi

if [ "$API_RUNNING" = true ]; then
  API_ERRORS=0
  
  check_endpoint() {
    local path=$1
    local expected=$2
    local status
    status=$(curl -s -o /dev/null -w "%{http_code}" "http://localhost:5000${path}" 2>/dev/null)
    if [ "$status" = "$expected" ]; then
      echo "    [PASS] ${path}: ${status}"
    else
      echo "    [FAIL] ${path}: ${status} (expected ${expected})"
      API_ERRORS=$((API_ERRORS + 1))
    fi
  }

  check_endpoint "/api/health" "200"
  check_endpoint "/api/health/details" "401"
  # /api/catalog and /api/frequencies were locked behind requireAuth by
  # Task #243 ("stop the silent 401 bug across the API"). Expecting 200 here
  # was the stale spec that flagged false-positive failures on every merge
  # since (most recently Task #348). Updated 2026-05-20.
  check_endpoint "/api/catalog" "401"
  check_endpoint "/api/products" "200"
  check_endpoint "/api/categories" "200"
  check_endpoint "/api/programs" "200"
  check_endpoint "/api/training/modules" "200"
  check_endpoint "/api/frequencies" "401"
  check_endpoint "/api/orders" "401"
  check_endpoint "/api/admin/members" "401"
  check_endpoint "/api/admin/contracts" "401"
  check_endpoint "/api/chat/rooms" "401"
  check_endpoint "/api/library" "401"

  if [ "$API_ERRORS" -gt 0 ]; then
    echo "  [FAIL] $API_ERRORS endpoint(s) returned unexpected status codes"
    ERRORS=$((ERRORS + API_ERRORS))
  else
    echo "  [PASS] All critical endpoints responding correctly"
  fi
fi

echo "[5/5] Running the full deploy build + api-server cold-start smoke test..."
# This step runs the EXACT same command the Replit deploy pipeline runs
# (`pnpm run build`, which is `pnpm run typecheck && pnpm --filter ffpma
# --filter doctor-pitch-deck --filter api-server run build`). That catches
# three categories of regression that the [0a] eager-AI-client guard does
# NOT catch:
#   - TypeScript errors anywhere in the typechecked artifacts (e.g. a
#     dangling `Anthropic.MessageParam` type reference left behind after
#     a runtime import was migrated to a lazy shim).
#   - Bundler/esbuild errors in any deployed artifact.
#   - Missing-asset or build-script errors in api-server's `build.ts`.
#
# After the build succeeds we still run `smoke:boot` to verify the bundled
# `dist/index.cjs` actually starts up and `/api/healthz` responds. Together
# these mean: if this step is green, the next `Publish` click WILL get past
# the build phase.
BUILD_LOG=$(mktemp)
if pnpm run build >"$BUILD_LOG" 2>&1; then
  echo "  [PASS] Full deploy build succeeded."
  if pnpm --filter @workspace/api-server smoke:boot >>"$BUILD_LOG" 2>&1; then
    echo "  [PASS] api-server smoke-boot succeeded."
  else
    SMOKE_EXIT=$?
    echo "  [FAIL] api-server smoke-boot failed (exit $SMOKE_EXIT). Last 40 lines:"
    tail -n 40 "$BUILD_LOG" | sed 's/^/    /'
    ERRORS=$((ERRORS + 1))
  fi
else
  BUILD_EXIT=$?
  echo "  [FAIL] Deploy build failed (exit $BUILD_EXIT). This is what the"
  echo "         Replit deploy pipeline would also see. Last 50 lines:"
  tail -n 50 "$BUILD_LOG" | sed 's/^/    /'
  ERRORS=$((ERRORS + 1))
fi
rm -f "$BUILD_LOG"

if [ "$ERRORS" -gt 0 ]; then
  echo ""
  echo "=== Post-Merge Setup COMPLETED WITH WARNINGS ==="
  echo "  $ERRORS verification check(s) failed. Review before marking any task complete."
  echo "  See: .agents/rules/completion-verification.md"
  exit 1
else
  echo ""
  echo "=== Post-Merge Setup Complete ==="
fi
