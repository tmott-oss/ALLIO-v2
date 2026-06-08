# MCP Servers — Curated Registry & Division Assignments

This is the operator reference for the Model Context Protocol (MCP) servers the
ALLIO agent network connects to. Each agent's MCP tool access is governed by its
**division** (not per-agent). Servers are connected once at API-server boot and
their tools are offered to agents whose division is listed in the server's
`allowedDivisions`.

Source of truth: `src/services/mcp-server-registry.ts`. Division enable flags:
`src/services/agent-tool-dispatcher.ts` (`DIVISION_TOOL_CONFIG.includeMCP`).

## Safety model

Every MCP tool an agent could call is screened by `isMcpOperationAllowed()`
**twice** — once when tools are advertised to the model, and again at dispatch
time (defense in depth). Each server declares a `safety` policy:

| Policy | Behavior |
| --- | --- |
| `fs-allowlist` | Deny-by-default. Only the explicit read-only operations in `FS_READONLY_ALLOWLIST` are permitted. Used for the workspace filesystem server (most sensitive surface). |
| `block-writes` | Allow-by-default, but any operation whose name starts with a mutation verb (`create_`, `update_`, `delete_`, `push_`, `merge_`, `fork_`, `add_`, …) is blocked. Used for read-oriented servers that ship some write tools (e.g. GitHub). |
| `sandboxed-write` | Allow all tools — the server writes only to its own local, sandboxed data store, never to the workspace or an external system (e.g. the memory knowledge graph, the arXiv paper cache). |

Any server without an explicit `safety` defaults to `block-writes`, so a newly
added server is safe by default.

## Graceful degradation

A server with an `isAvailable()` gate that returns `false` (e.g. its API key is
not configured) is **not** offered to agents and **not** connected at boot — it
is silently absent rather than failing a connection every startup. Servers that
fail to start for any other reason are caught by `Promise.allSettled` in
`connectAllRegistered()` and simply contribute no tools; the API server always
boots.

## Curated servers

| Server (`id`) | Package (pinned) | Transport | Safety | Divisions | Why | Credentials |
| --- | --- | --- | --- | --- | --- | --- |
| `github` | `@modelcontextprotocol/server-github` | stdio (npx) | block-writes | engineering, executive, science | Official GitHub server: repo/issue/PR/code search for engineering oversight. Write tools (create/push/merge) are blocked. | GitHub token via `REPLIT_GITHUB_CONNECTIONS` (preferred) or `GITHUB_TOKEN` / `GITHUB_PERSONAL_ACCESS_TOKEN`. Optional — read endpoints work unauthenticated but rate-limited. |
| `fetch` | `mcp-server-fetch@2025.4.7` | stdio (uvx) | block-writes | engineering, science, executive, legal, marketing, support | Official Anthropic web-fetch server. Universal grounding: docs, statutes/case-law text, competitor pages, support references. | None |
| `filesystem` | `@modelcontextprotocol/server-filesystem` | stdio (npx) | fs-allowlist | engineering, executive, legal | Read-only access to workspace files (code analysis, PMA document templates/reference). Write ops never exposed. | None |
| `sequential-thinking` | `@modelcontextprotocol/server-sequential-thinking@2025.12.18` | stdio (npx) | block-writes | engineering, science, executive, legal | Official structured step-by-step reasoning scaffold. Pure tool, no side effects. | None |
| `time` | `mcp-server-time@2026.1.26` | stdio (uvx) | block-writes | marketing, support, executive, legal | Official time/timezone server: campaign timing, SLA windows, filing deadlines. | None |
| `memory` | `@modelcontextprotocol/server-memory@2026.1.26` | stdio (npx) | sandboxed-write | support, executive | Official knowledge-graph memory for grounded, continuity-aware support answers. Writes only to a local sandboxed JSON store (`MEMORY_FILE_PATH`). | None |
| `arxiv` | `arxiv-mcp-server@0.5.0` | stdio (uvx) | sandboxed-write | science, executive | Search/read arXiv preprints (physics, quant-bio, CS) to complement the internal research API. Caches papers to a local sandboxed dir (`--storage-path`). | None |
| `brave-search` | `@modelcontextprotocol/server-brave-search@0.6.2` | stdio (npx) | block-writes | marketing, executive | Web/local search for trend, competitor, and market research. | **Requires** `BRAVE_API_KEY` (or `BRAVE_SEARCH_API_KEY`). Omitted entirely when unset. |

## Division summary

- **Engineering** — github, fetch, filesystem, sequential-thinking
- **Science** — github, fetch, sequential-thinking, arxiv *(plus the internal `research_search` tool)*
- **Legal** — fetch, filesystem (read-only), sequential-thinking, time
- **Marketing** — fetch, time *(+ brave-search when `BRAVE_API_KEY` is set)*
- **Support** — fetch, time, memory
- **Executive** — github, fetch, filesystem, sequential-thinking, time, memory, arxiv *(+ brave-search when keyed)*
- **Financial** — MCP not enabled (uses NotebookLM + documents)

## Adding / changing a server

1. Add (or edit) the entry in `mcp-server-registry.ts`: set `id` (no underscores
   — use hyphens), `name`, `description`, `transport`, `safety`,
   `allowedDivisions`, pinned `stdio.args`, and an `isAvailable()` gate if it
   needs a credential.
2. If a division needs MCP turned on, set `includeMCP: true` for it in
   `DIVISION_TOOL_CONFIG` (`agent-tool-dispatcher.ts`).
3. Pull any secret through the environment (never hardcode); follow the
   `getGitHubToken` / `getBraveApiKey` pattern.
4. Prefer official / widely-used, read-only servers. If a server has write
   tools, leave it on `block-writes` (or restrict via `fs-allowlist`) — only use
   `sandboxed-write` when its writes are confined to its own local store.
