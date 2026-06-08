/**
 * Lazy AI client shims.
 *
 * Every AI provider client in this codebase MUST be imported through this
 * module (or `./openai-key`). The shims defer construction until the first
 * property access, so importing a service file can never crash the server
 * boot when an API key happens to be missing — the failure is scoped to the
 * one feature that actually tries to call the provider.
 *
 * Pattern at call sites:
 *   import { anthropic } from "../utils/ai-clients";
 *   await anthropic.messages.create({ ... });
 *
 * Direct `const anthropic = new Anthropic({ ... })` at module top is
 * forbidden in `artifacts/api-server/src/services/` and `routes/` and is
 * enforced by `scripts/post-merge.sh` (step [0a]).
 */
import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenAI } from "@google/genai";

// ---------- Anthropic ----------

let _anthropic: Anthropic | null = null;
export function getAnthropic(): Anthropic {
  if (_anthropic) return _anthropic;
  const apiKey =
    process.env.ANTHROPIC_API_KEY ||
    process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error(
      "Anthropic is not configured. Set ANTHROPIC_API_KEY or AI_INTEGRATIONS_ANTHROPIC_API_KEY in the Replit secret store.",
    );
  }
  const baseURL =
    !process.env.ANTHROPIC_API_KEY &&
    process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL
      ? process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL
      : undefined;
  _anthropic = new Anthropic(baseURL ? { apiKey, baseURL } : { apiKey });
  return _anthropic;
}

export const anthropic: Anthropic = new Proxy({} as Anthropic, {
  get(_t, prop, recv) {
    const c = getAnthropic();
    const v = Reflect.get(c as object, prop, recv);
    return typeof v === "function" ? v.bind(c) : v;
  },
}) as Anthropic;

// ---------- Google Gemini ----------
// NOTE: GOOGLE_GEMINI_API_KEY is intentionally NOT consulted. It was the
// legacy/expired secret name; reading it caused silent half-broken behavior
// where the dead key shadowed the working GEMINI_API_KEY. See task #339.

let _gemini: GoogleGenAI | null = null;
export function getGemini(): GoogleGenAI {
  if (_gemini) return _gemini;
  const apiKey =
    process.env.GEMINI_API_KEY ||
    process.env.AI_INTEGRATIONS_GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "Gemini is not configured. Set GEMINI_API_KEY or AI_INTEGRATIONS_GEMINI_API_KEY in the Replit secret store.",
    );
  }
  const useProxy =
    !process.env.GEMINI_API_KEY &&
    !!process.env.AI_INTEGRATIONS_GEMINI_BASE_URL;
  _gemini = new GoogleGenAI(
    useProxy
      ? {
          apiKey,
          httpOptions: {
            apiVersion: "",
            baseUrl: process.env.AI_INTEGRATIONS_GEMINI_BASE_URL!,
          },
        }
      : { apiKey },
  );
  return _gemini;
}

export const gemini: GoogleGenAI = new Proxy({} as GoogleGenAI, {
  get(_t, prop, recv) {
    const c = getGemini();
    const v = Reflect.get(c as object, prop, recv);
    return typeof v === "function" ? v.bind(c) : v;
  },
}) as GoogleGenAI;
