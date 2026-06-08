import OpenAI from "openai";

/**
 * Resolves the OpenAI API key from the environment.
 *
 * Order of precedence:
 *   1. REAL_OPENAI_API_KEY  (explicit override for tests / local)
 *   2. OPENAI_API_KEY       (direct OpenAI account key)
 *   3. AI_INTEGRATIONS_OPENAI_API_KEY  (Replit AI Integrations proxy key)
 *
 * Service-account-style keys (sk-svcac...) are intentionally rejected — they
 * cannot be used against the public chat/completions endpoints.
 */
export function getOpenAIKey(): string | undefined {
  const direct = process.env.REAL_OPENAI_API_KEY || process.env.OPENAI_API_KEY;
  if (direct?.startsWith("sk-svcac")) {
    // fall through to integration key
  } else if (direct) {
    return direct;
  }
  const integ = process.env.AI_INTEGRATIONS_OPENAI_API_KEY;
  if (integ) return integ;
  return undefined;
}

/**
 * True iff a usable OpenAI key is configured. Cheap; safe at module load.
 */
export function hasValidOpenAIKey(): boolean {
  return !!getOpenAIKey();
}

/**
 * Resolves the base URL the OpenAI SDK should hit. When the only key we have
 * is the AI_INTEGRATIONS proxy key, we MUST also point the SDK at the proxy
 * base URL — otherwise the proxy key won't authenticate against api.openai.com.
 */
function resolveBaseURL(): string | undefined {
  const direct = process.env.REAL_OPENAI_API_KEY || process.env.OPENAI_API_KEY;
  if (direct && !direct.startsWith("sk-svcac")) return undefined;
  return process.env.AI_INTEGRATIONS_OPENAI_BASE_URL || undefined;
}

let _client: OpenAI | null = null;

/**
 * Lazily constructs (and caches) a real OpenAI client. Throws a descriptive
 * error if no key is configured — but ONLY when actually called, never at
 * module-load time. This is the pattern the whole codebase should use so a
 * missing OpenAI key cannot crash the server at boot.
 */
export function getOpenAI(): OpenAI {
  if (_client) return _client;
  const apiKey = getOpenAIKey();
  if (!apiKey) {
    throw new Error(
      "OpenAI is not configured. Set OPENAI_API_KEY or AI_INTEGRATIONS_OPENAI_API_KEY in the Replit secret store.",
    );
  }
  const baseURL = resolveBaseURL();
  _client = new OpenAI(baseURL ? { apiKey, baseURL } : { apiKey });
  return _client;
}

/** Backwards-compatible factory used by older call sites. */
export function createOpenAIClient(): OpenAI {
  return getOpenAI();
}

/**
 * Drop-in replacement for `const openai = new OpenAI({...})` at module top.
 * It defers construction until the first property access, so importing a
 * service file no longer crashes the process when the key is missing.
 *
 * Usage:  import { openai } from "../utils/openai-key";
 *         await openai.chat.completions.create({ ... });
 */
export const openai: OpenAI = new Proxy({} as OpenAI, {
  get(_target, prop, receiver) {
    const client = getOpenAI();
    const value = Reflect.get(client as object, prop, receiver);
    return typeof value === "function" ? value.bind(client) : value;
  },
}) as OpenAI;
