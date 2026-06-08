import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';

/**
 * MCP launcher resolution.
 *
 * The MCP servers used by the agent network are NOT imported by application
 * code — they are spawned as child processes over stdio. In development they
 * were fetched on demand via `npx`/`uvx`, which downloads the package on a cold
 * boot. In the published (autoscale) deployment this means every server times
 * out on the first request ("MCP servers: 0 connected, 7 failed"), because the
 * cold-start download exceeds the connection timeout.
 *
 * To make the servers start instantly and offline in production we:
 *   - Install the Node servers as real dependencies and launch their resolved
 *     local bin directly with `node <bin>` (see nodeMcpLauncher).
 *   - Pre-install the Python servers as `uv` tools at build time and launch the
 *     installed console script directly (see pythonMcpLauncher).
 *
 * Both helpers degrade gracefully: if the local install is missing (e.g. a dev
 * environment that has not run the build) they fall back to the original
 * `npx`/`uvx` invocation, which still works against a warm cache or the network.
 */

// Anchor module resolution to THIS file. In the production deploy this code is
// bundled to CommonJS (dist/index.cjs), where esbuild rewrites `import.meta.url`
// to `undefined` — so prefer the CJS `__filename` global when present and only
// fall back to `import.meta.url` in the ESM dev runtime (tsx). Using the wrong
// one throws "filename must be a file URL ... Received undefined" at boot.
const moduleAnchor: string =
  typeof __filename !== 'undefined' ? __filename : import.meta.url;
const requireFromHere = createRequire(moduleAnchor);

/**
 * Directory where `uv tool install` exposes the Python MCP console scripts.
 * Kept under the workspace so the warmed install is included in the deployed
 * autoscale image. Overridable for tests / alternate layouts.
 */
export const MCP_UV_BIN_DIR =
  process.env.MCP_UV_BIN_DIR || '/home/runner/workspace/.cache/uv-bin';

export interface StdioLauncher {
  command: string;
  args: string[];
}

/**
 * Emit a loud, one-time warning whenever a launcher cannot find its
 * pre-installed local bin and degrades to `npx`/`uvx`. In the autoscale
 * deployment this fallback means the server will try to download at cold boot
 * and almost certainly time out — exactly the "0 connected, N failed" failure
 * this module exists to prevent. Surfacing it makes a silent prod regression
 * visible in the logs instead of looking like a transient connection failure.
 */
const warnedFallbacks = new Set<string>();
function warnFallback(kind: 'npx' | 'uvx', target: string): void {
  if (warnedFallbacks.has(target)) return;
  warnedFallbacks.add(target);
  console.warn(
    `[MCP Launcher] ${target}: pre-installed local bin not found — falling back to ` +
      `\`${kind}\`. This downloads at runtime and will likely time out in the ` +
      `autoscale deployment. Ensure the build step ran (Node deps installed / ` +
      `\`uv tool install\` prewarm) so this server starts offline.`,
  );
}

/**
 * Resolve the absolute path to a Node package's bin script. Resolution is
 * anchored to THIS module (not process.cwd()), so it works whether the server
 * is started from the repo root (production: `node dist/index.cjs`) or the
 * package dir (development). Returns null if the package isn't installed.
 */
function resolveNodeBin(pkg: string): string | null {
  try {
    const pkgJsonPath = requireFromHere.resolve(`${pkg}/package.json`);
    const pkgDir = path.dirname(pkgJsonPath);
    const pj = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf-8')) as {
      bin?: string | Record<string, string>;
      name?: string;
    };

    let binRel: string | undefined;
    if (typeof pj.bin === 'string') {
      binRel = pj.bin;
    } else if (pj.bin && typeof pj.bin === 'object') {
      const basename = pkg.split('/').pop()!;
      binRel = pj.bin[basename] ?? Object.values(pj.bin)[0];
    }
    if (!binRel) return null;

    const binAbs = path.join(pkgDir, binRel);
    return fs.existsSync(binAbs) ? binAbs : null;
  } catch {
    return null;
  }
}

/**
 * Build the stdio launcher for a Node-based MCP server. Prefers the locally
 * installed bin (offline, instant). Falls back to `npx -y <pkg>` if the package
 * isn't resolvable locally.
 */
export function nodeMcpLauncher(pkg: string, extraArgs: string[] = []): StdioLauncher {
  const binAbs = resolveNodeBin(pkg);
  if (binAbs) {
    return { command: process.execPath, args: [binAbs, ...extraArgs] };
  }
  warnFallback('npx', pkg);
  return { command: 'npx', args: ['-y', pkg, ...extraArgs] };
}

/**
 * Build the stdio launcher for a Python-based MCP server. Prefers the console
 * script installed by `uv tool install` at build time (offline, instant). Falls
 * back to `uvx <spec>` if the pre-installed script isn't present.
 *
 * @param binName  console-script name created by `uv tool install`
 * @param uvxSpec  versioned spec for the `uvx` fallback (e.g. `mcp-server-time@2026.1.26`)
 */
export function pythonMcpLauncher(
  binName: string,
  uvxSpec: string,
  extraArgs: string[] = [],
): StdioLauncher {
  const binAbs = path.join(MCP_UV_BIN_DIR, binName);
  if (fs.existsSync(binAbs)) {
    return { command: binAbs, args: [...extraArgs] };
  }
  warnFallback('uvx', binName);
  return { command: 'uvx', args: [uvxSpec, ...extraArgs] };
}

/** Package specs the Python MCP servers are pre-installed from at build time. */
export const PYTHON_MCP_TOOL_SPECS = [
  'mcp-server-fetch==2025.4.7',
  'mcp-server-time==2026.1.26',
  'arxiv-mcp-server==0.5.0',
] as const;
