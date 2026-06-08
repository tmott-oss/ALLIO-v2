---
name: MCP servers in production (preinstall + offline launch)
description: How the 7 stdio MCP servers are made to start in the autoscale prod deploy, and the import.meta.url/cjs bundle trap that crashes boot.
---

# MCP servers must launch offline in production

**Problem:** In the published (autoscale) app the MCP servers showed "0 connected,
N failed" because the stdio launchers ran `npx -y <pkg>` / `uvx <spec>`, which
download the package at cold boot and time out. Dev worked because the cache was warm.

**Fix (two parts):**
- Node MCP servers are added as real `dependencies` of api-server so they ship in
  `node_modules`. The launcher resolves the package's own bin via `createRequire`
  and spawns `node <abs dist/index.js>` directly (no network). Falls back to
  `npx -y` only if resolution fails.
- Python MCP servers are pre-installed at build time (`uv tool install` into a
  workspace-relative dir under `.cache/uv-bin` + `.cache/uv-tools`, with
  `UV_PYTHON_PREFERENCE=only-system`). The launcher spawns the warmed console
  script from `.cache/uv-bin/<bin>`. Falls back to `uvx`. The prewarm step runs
  inside the api-server build and is non-fatal.

**Why launchers anchor to the module, not cwd:** prod run is
`node artifacts/api-server/dist/index.cjs` with cwd = workspace root, so paths
must be resolved relative to the bundle/module, never `process.cwd()`.

## The import.meta.url / cjs-bundle boot crash (cost real debugging)

api-server is bundled to **CommonJS** (`dist/index.cjs`) by esbuild for the deploy.
esbuild rewrites `import.meta.url` to `undefined` in cjs output. So
`createRequire(import.meta.url)` throws at module load:
`TypeError [ERR_INVALID_ARG_VALUE]: The argument 'filename' must be a file URL
object, file URL string, or absolute path string. Received undefined` — an
unhandled rejection that fails boot (and the smoke:boot validation).

**Dev did NOT catch it:** the dev workflow runs via `tsx` (real ESM) where
`import.meta.url` is defined. Only the bundled cjs path (smoke:boot / prod) fails.

**Rule:** any api-server source that gets bundled to cjs must not rely on
`import.meta.url`. Anchor on the cjs global instead:
`typeof __filename !== 'undefined' ? __filename : import.meta.url`.

**How to apply:** when touching anything resolved relative to a module in
api-server (createRequire, fileURLToPath, asset paths), verify with the actual
bundle — run `pnpm --filter @workspace/api-server build && ... smoke:boot`, not
just the tsx dev server. Dev-only verification gives false confidence here.
