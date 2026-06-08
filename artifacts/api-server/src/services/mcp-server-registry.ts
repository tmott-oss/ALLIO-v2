import { nodeMcpLauncher, pythonMcpLauncher } from './mcp-launchers';

export type McpTransportType = 'stdio' | 'sse';

/**
 * Per-server write-safety policy. Every tool a server advertises is run
 * through `isMcpOperationAllowed` before it is offered to an agent AND again
 * at dispatch time (defense in depth).
 *
 *  - `fs-allowlist`     deny-by-default: only the explicit read-only
 *                       filesystem operations in FS_READONLY_ALLOWLIST are
 *                       permitted. Used for the workspace filesystem server,
 *                       the most sensitive surface.
 *  - `block-writes`     allow-by-default but block any tool whose operation
 *                       name begins with a known mutation verb (create/
 *                       update/delete/push/merge/…). Used for read-oriented
 *                       servers that happen to ship some write tools
 *                       (e.g. the GitHub server's create_issue/push_files).
 *  - `sandboxed-write`  allow all tools — the server only writes to its own
 *                       local, sandboxed data store (e.g. the knowledge-graph
 *                       memory server, the arXiv paper cache), never to the
 *                       workspace or an external system. Making these
 *                       read-only would defeat their purpose.
 *
 * Any server without an explicit `safety` is treated as `block-writes`, so a
 * newly-added server is safe by default.
 */
export type McpSafetyPolicy = 'fs-allowlist' | 'block-writes' | 'sandboxed-write';

export interface McpServerConfig {
  id: string;
  name: string;
  description: string;
  transport: McpTransportType;
  enabled: boolean;
  allowedDivisions?: string[];
  safety?: McpSafetyPolicy;
  /**
   * Optional credential/availability gate. When this returns false the server
   * is NOT offered to agents and is NOT connected at boot — so a server that
   * needs an API key degrades gracefully (silently absent) instead of failing
   * a connection every startup. Omit for servers that need no credentials.
   */
  isAvailable?: () => boolean;
  stdio?: {
    command: string;
    args: string[];
    env?: Record<string, string>;
  };
  sse?: {
    url: string;
    headers?: Record<string, string>;
  };
  healthCheckTimeoutMs?: number;
}

function getGitHubToken(): string | undefined {
  try {
    const connections = JSON.parse(process.env.REPLIT_GITHUB_CONNECTIONS || '[]');
    if (connections.length > 0 && connections[0].accessToken) {
      return connections[0].accessToken;
    }
  } catch {}
  return process.env.GITHUB_TOKEN || process.env.GITHUB_PERSONAL_ACCESS_TOKEN;
}

function getBraveApiKey(): string | undefined {
  return process.env.BRAVE_API_KEY || process.env.BRAVE_SEARCH_API_KEY;
}

// Writable, persistent cache locations for the two sandboxed-write servers.
// Kept under the workspace so they survive within an environment but never
// touch project source files.
const MCP_DATA_DIR = '/home/runner/workspace/.cache/mcp';
const MEMORY_FILE_PATH = `${MCP_DATA_DIR}/memory/knowledge-graph.json`;
const ARXIV_STORAGE_PATH = `${MCP_DATA_DIR}/arxiv`;

/**
 * Read-only filesystem operations. The workspace filesystem server ships
 * write tools (write_file, edit_file, move_file, create_directory) that are
 * NEVER offered to agents — only these read operations pass the gate.
 */
export const FS_READONLY_ALLOWLIST = new Set<string>([
  'read_file',
  'read_text_file',
  'read_media_file',
  'read_multiple_files',
  'list_directory',
  'list_directory_with_sizes',
  'directory_tree',
  'search_files',
  'get_file_info',
  'list_allowed_directories',
]);

/**
 * Operation-name prefixes that mutate state. Any `block-writes` server tool
 * whose operation begins with one of these (followed by `_` or end-of-name)
 * is refused. This neutralizes the GitHub server's write surface
 * (create_issue, push_files, merge_pull_request, fork_repository, …) while
 * leaving its read tools (search_*, get_*, list_*) available.
 */
const WRITE_VERB_PATTERN =
  /^(add|append|approve|archive|cancel|clear|close|comment|create|delete|deny|destroy|disable|dispatch|drop|edit|enable|fork|insert|merge|modify|move|patch|post|publish|push|put|remove|rename|reopen|replace|reset|revoke|send|set|star|submit|transfer|trigger|unstar|update|upload|write)(_|$)/i;

/**
 * Single source of truth for whether an MCP tool operation may be exposed and
 * dispatched. Used by the agent tool dispatcher for both advertising (filter)
 * and execution (guard).
 */
export function isMcpOperationAllowed(serverId: string, operationName: string): boolean {
  const cfg = getMcpServerById(serverId);
  const policy: McpSafetyPolicy = cfg?.safety ?? 'block-writes';
  switch (policy) {
    case 'sandboxed-write':
      return true;
    case 'fs-allowlist':
      return FS_READONLY_ALLOWLIST.has(operationName);
    case 'block-writes':
    default:
      return !WRITE_VERB_PATTERN.test(operationName);
  }
}

const mcpServerRegistry: McpServerConfig[] = [
  {
    id: 'github',
    name: 'GitHub MCP Server',
    description: 'Access GitHub repositories, issues, pull requests, and code search via the official GitHub MCP server.',
    transport: 'stdio',
    enabled: true,
    // Read-oriented but the server ships write tools — block-writes keeps only
    // search/get/list operations available.
    safety: 'block-writes',
    allowedDivisions: ['engineering', 'executive', 'science'],
    stdio: {
      ...nodeMcpLauncher('@modelcontextprotocol/server-github'),
      env: {
        ...(getGitHubToken() ? { GITHUB_PERSONAL_ACCESS_TOKEN: getGitHubToken()! } : {}),
      },
    },
    healthCheckTimeoutMs: 15000,
  },
  {
    id: 'fetch',
    name: 'Web Fetch MCP Server',
    description: 'Fetch and extract content from web URLs. Useful for retrieving documentation, web pages, statutes/case-law text, competitor pages, and API responses.',
    transport: 'stdio',
    enabled: true,
    safety: 'block-writes',
    // Broadened (task #478): web fetch is grounding fuel for every division —
    // legal research, marketing/competitor pages, support docs, science refs.
    allowedDivisions: ['engineering', 'science', 'executive', 'legal', 'marketing', 'support'],
    stdio: {
      // The maintained reference fetch server is the official Anthropic Python
      // package `mcp-server-fetch`. Pre-installed as a `uv` tool at build time
      // and launched directly (offline); falls back to `uvx` if not pre-warmed.
      ...pythonMcpLauncher('mcp-server-fetch', 'mcp-server-fetch@2025.4.7'),
    },
    healthCheckTimeoutMs: 30000,
  },
  {
    id: 'filesystem',
    name: 'Filesystem MCP Server',
    description: 'Search and read files from the project workspace for code analysis and knowledge retrieval (read-only).',
    transport: 'stdio',
    enabled: true,
    safety: 'fs-allowlist',
    // Added legal (task #478) for read-only access to PMA document templates /
    // reference files in the workspace.
    allowedDivisions: ['engineering', 'executive', 'legal'],
    stdio: {
      ...nodeMcpLauncher('@modelcontextprotocol/server-filesystem', ['/home/runner/workspace']),
    },
    healthCheckTimeoutMs: 15000,
  },
  {
    id: 'sequential-thinking',
    name: 'Sequential Thinking MCP Server',
    description: 'Structured, step-by-step reasoning scaffold for breaking down complex problems. Pure reasoning tool with no external side effects.',
    transport: 'stdio',
    enabled: true,
    safety: 'block-writes',
    allowedDivisions: ['engineering', 'science', 'executive', 'legal'],
    stdio: {
      ...nodeMcpLauncher('@modelcontextprotocol/server-sequential-thinking'),
    },
    healthCheckTimeoutMs: 15000,
  },
  {
    id: 'time',
    name: 'Time MCP Server',
    description: 'Current time lookup and timezone conversion. Useful for scheduling, campaign timing, SLA windows, and filing deadlines.',
    transport: 'stdio',
    enabled: true,
    safety: 'block-writes',
    allowedDivisions: ['marketing', 'support', 'executive', 'legal'],
    stdio: {
      ...pythonMcpLauncher('mcp-server-time', 'mcp-server-time@2026.1.26'),
    },
    healthCheckTimeoutMs: 30000,
  },
  {
    id: 'memory',
    name: 'Knowledge Graph Memory MCP Server',
    description: 'Persistent knowledge-graph memory (entities, relations, observations) for grounded, continuity-aware support answers. Writes only to a local sandboxed store.',
    transport: 'stdio',
    enabled: true,
    // Its writes target only its own local knowledge-graph file — sandboxed,
    // not destructive to the workspace or any external system.
    safety: 'sandboxed-write',
    allowedDivisions: ['support', 'executive'],
    stdio: {
      ...nodeMcpLauncher('@modelcontextprotocol/server-memory'),
      env: {
        MEMORY_FILE_PATH,
      },
    },
    healthCheckTimeoutMs: 15000,
  },
  {
    id: 'arxiv',
    name: 'arXiv Research MCP Server',
    description: 'Search and read arXiv preprints (physics, quantitative biology, CS). Complements the internal research API for science literature retrieval. Caches downloaded papers to a local sandboxed store.',
    transport: 'stdio',
    enabled: true,
    // download_paper/read_paper write only to a local cache dir — sandboxed.
    safety: 'sandboxed-write',
    allowedDivisions: ['science', 'executive'],
    stdio: {
      ...pythonMcpLauncher('arxiv-mcp-server', 'arxiv-mcp-server@0.5.0', ['--storage-path', ARXIV_STORAGE_PATH]),
    },
    healthCheckTimeoutMs: 30000,
  },
  {
    id: 'brave-search',
    name: 'Brave Search MCP Server',
    description: 'Web and local search via the Brave Search API for trend, competitor, and market research. Requires BRAVE_API_KEY — silently omitted when unset.',
    transport: 'stdio',
    enabled: true,
    safety: 'block-writes',
    allowedDivisions: ['marketing', 'executive'],
    // Credential-gated: not offered or connected unless a Brave key is present.
    isAvailable: () => !!getBraveApiKey(),
    stdio: {
      ...nodeMcpLauncher('@modelcontextprotocol/server-brave-search'),
      env: {
        ...(getBraveApiKey() ? { BRAVE_API_KEY: getBraveApiKey()! } : {}),
      },
    },
    healthCheckTimeoutMs: 15000,
  },
];

/** A server is active when enabled AND its credential gate (if any) passes. */
function isServerActive(s: McpServerConfig): boolean {
  if (!s.enabled) return false;
  if (s.isAvailable && !s.isAvailable()) return false;
  return true;
}

export function getMcpServerRegistry(): McpServerConfig[] {
  return mcpServerRegistry.filter(isServerActive);
}

export function getMcpServerById(id: string): McpServerConfig | undefined {
  return mcpServerRegistry.find(s => s.id === id);
}

export function getMcpServersForDivision(division: string): McpServerConfig[] {
  return mcpServerRegistry.filter(s => {
    if (!isServerActive(s)) return false;
    if (!s.allowedDivisions) return true;
    return s.allowedDivisions.includes(division.toLowerCase());
  });
}

export function registerMcpServer(config: McpServerConfig): void {
  const existing = mcpServerRegistry.findIndex(s => s.id === config.id);
  if (existing >= 0) {
    mcpServerRegistry[existing] = config;
  } else {
    mcpServerRegistry.push(config);
  }
  console.log(`[MCP Registry] Registered server: ${config.id} (${config.name})`);
}

export function deregisterMcpServer(id: string): boolean {
  const index = mcpServerRegistry.findIndex(s => s.id === id);
  if (index >= 0) {
    mcpServerRegistry.splice(index, 1);
    console.log(`[MCP Registry] Deregistered server: ${id}`);
    return true;
  }
  return false;
}
