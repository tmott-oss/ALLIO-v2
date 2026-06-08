import path from "path";
import { fileURLToPath } from "url";
import { build as esbuild } from "esbuild";
import { rm, readFile, mkdir, cp } from "fs/promises";
import { existsSync } from "fs";
import { spawnSync } from "child_process";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Workspace-local install location for the Python MCP servers (must match
// MCP_UV_BIN_DIR in src/services/mcp-launchers.ts). Kept under the workspace so
// the warmed install ships inside the deployed autoscale image.
const MCP_UV_TOOLS_DIR = "/home/runner/workspace/.cache/uv-tools";
const MCP_UV_BIN_DIR = "/home/runner/workspace/.cache/uv-bin";

// Python MCP servers, pre-installed as `uv` tools at build time so they launch
// instantly and offline at runtime instead of being downloaded by `uvx` on a
// cold boot (the cause of "MCP servers: 0 connected" in the published app).
const PYTHON_MCP_TOOL_SPECS = [
  "mcp-server-fetch==2025.4.7",
  "mcp-server-time==2026.1.26",
  "arxiv-mcp-server==0.5.0",
];

/**
 * Pre-install the Python MCP servers via `uv tool install`. Non-fatal: if uv is
 * unavailable or an install fails, the build still succeeds and the runtime
 * launcher falls back to `uvx` (which downloads on demand).
 */
function prewarmPythonMcpServers() {
  // Fast path: if every console script is already present in the workspace cache
  // (the common case — `.cache` persists across builds in the same container),
  // skip the `uv tool install` invocations entirely. Each `uv tool install` does
  // a resolution pass even when "already installed", and three of them on every
  // build add up enough to push the 240s post-merge budget over the edge.
  const binNames = ["mcp-server-fetch", "mcp-server-time", "arxiv-mcp-server"];
  if (binNames.every((b) => existsSync(path.join(MCP_UV_BIN_DIR, b)))) {
    console.log(
      "Python MCP servers already warmed (all bins present) — skipping uv tool install.",
    );
    return;
  }
  console.log("pre-warming Python MCP servers (uv tool install)...");
  const env = {
    ...process.env,
    UV_TOOL_DIR: MCP_UV_TOOLS_DIR,
    UV_TOOL_BIN_DIR: MCP_UV_BIN_DIR,
    // Use the system (nix) Python 3.11 so the installed venvs reference a stable
    // interpreter path that exists in the deployed image — never a uv-managed
    // Python downloaded under $HOME (which may not persist).
    UV_PYTHON_PREFERENCE: "only-system",
  };
  for (const spec of PYTHON_MCP_TOOL_SPECS) {
    const result = spawnSync(
      "uv",
      ["tool", "install", "--python", "3.11", spec],
      { env, stdio: "inherit" },
    );
    if (result.error || result.status !== 0) {
      console.warn(
        `  [warn] uv tool install ${spec} failed (status ${result.status}); ` +
          `runtime will fall back to uvx. ${result.error?.message ?? ""}`,
      );
    }
  }
}

// server deps to bundle to reduce openat(2) syscalls
// which helps cold start times without risking some
// packages that are not bundle compatible
const allowlist = [
  "@google/generative-ai",
  "axios",
  "connect-pg-simple",
  "cors",
  "date-fns",
  "drizzle-orm",
  "drizzle-zod",
  "express",
  "express-rate-limit",
  "express-session",
  "jsonwebtoken",
  "memorystore",
  "multer",
  "nanoid",
  "nodemailer",
  "openai",
  "passport",
  "passport-local",
  "pg",
  "stripe",
  "uuid",
  "ws",
  "xlsx",
  "zod",
  "zod-validation-error",
];

async function buildAll() {
  const distDir = path.resolve(__dirname, "dist");
  await rm(distDir, { recursive: true, force: true });

  console.log("building server...");
  const pkgPath = path.resolve(__dirname, "package.json");
  const pkg = JSON.parse(await readFile(pkgPath, "utf-8"));
  const allDeps = [
    ...Object.keys(pkg.dependencies || {}),
    ...Object.keys(pkg.devDependencies || {}),
  ];
  const externals = allDeps.filter(
    (dep) =>
      !allowlist.includes(dep) &&
      !(pkg.dependencies?.[dep]?.startsWith("workspace:")),
  );

  await esbuild({
    entryPoints: [path.resolve(__dirname, "src/index.ts")],
    platform: "node",
    bundle: true,
    format: "cjs",
    outfile: path.resolve(distDir, "index.cjs"),
    define: {
      "process.env.NODE_ENV": '"production"',
    },
    minify: true,
    external: externals,
    logLevel: "info",
  });

  const dataSrc = path.resolve(__dirname, "src", "data");
  if (existsSync(dataSrc)) {
    const dataDest = path.resolve(distDir, "data");
    await mkdir(dataDest, { recursive: true });
    await cp(dataSrc, dataDest, { recursive: true });
    console.log(`copied data assets: ${dataSrc} -> ${dataDest}`);
  }

  prewarmPythonMcpServers();
}

buildAll().catch((err) => {
  console.error(err);
  process.exit(1);
});
