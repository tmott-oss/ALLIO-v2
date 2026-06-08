import { db } from '../db';
import { agentRegistry, agentTasks, sentinelNotifications, researchPapers } from '@shared/schema';
import type { InsertAgentRegistry, InsertAgentTask, AgentTask, AgentRegistry } from '@shared/schema';
import { eq, desc, and, sql, inArray } from 'drizzle-orm';
import { agents } from '@shared/agents';
import { AGENT_DIVISIONS, Division, sentinel } from './sentinel';
import { researchApi } from './research-api';
import { openai } from "../utils/openai-key";
import { GEMINI_PRO, GEMINI_IMAGE, GEMINI_IMAGEN, GEMINI_VIDEO, GEMINI_FLASH_LITE, GEMINI_OMNI_FLASH } from '../utils/gemini-models';
import {
  hasOpenAIKey, hasAnthropicKey, hasGeminiKey,
  hasOpenRouterKey, hasHuggingFaceKey, hasAbacusKey,
} from '../utils/provider-keys';
import { runProviderProbes, formatProbeReport, type ProviderProbeReport } from './agent-self-test';

const HUGGINGFACE_API_KEY = process.env.HUGGINGFACE_API_KEY;

/**
 * Agents that are explicitly held offline regardless of provider probe
 * results. As of task #339 DR-FORMULA is offline because its Abacus
 * deployment ID (`deployment:dr-formula-protocol`) is a placeholder
 * that Abacus rejects. DR-TRIAGE covers most of its surface in the
 * meantime.
 */
export const STATIC_OFFLINE_AGENTS: Record<string, string> = {
  // DR-FORMULA was removed from this list on 2026-05-19 when the agent
  // was migrated off Abacus (placeholder deployment ID) onto Gemini 2.5 Pro
  // via the AI Integrations proxy. See AGENT_PROVIDER_MATRIX.md.
};

export const AGENT_PROVIDERS = ['openai', 'claude', 'huggingface', 'gemini', 'research', 'openrouter', 'abacus'] as const;
export type AgentProvider = typeof AGENT_PROVIDERS[number];
export function isAgentProvider(value: unknown): value is AgentProvider {
  return typeof value === 'string' && (AGENT_PROVIDERS as readonly string[]).includes(value);
}

export interface AIModelConfig {
  provider: AgentProvider;
  model: string;
  specialty: string[];
}

/**
 * Runtime overrides applied by Trustee via the "Proposed Upgrades" inbox.
 * Loaded from `agent_upgrade_history` on demand and merged on top of the
 * static AGENT_MODEL_ASSIGNMENTS below. Never auto-populated.
 */
const RUNTIME_MODEL_OVERRIDES: Record<string, { provider: AIModelConfig['provider']; model: string }> = {};

/**
 * Gemini model families that were rolled back for instability (empty-text on
 * generation, 503s, thinking-token burn — see utils/gemini-models.ts and
 * tasks #339/#459). Stale agent_upgrade_history rows from 2026-05-21 still pin
 * the member-facing chat agents to gemini-3.5-flash; an override pointing at a
 * retired model is ignored at hydrate time so the agent falls back to its
 * current static assignment (gemini-2.5-pro). This neutralizes the bad rows in
 * BOTH dev and prod on every boot, with no destructive history migration.
 */
const RETIRED_OVERRIDE_MODELS = new Set<string>([
  'gemini-3.5-flash',
  // gemini-3.1-pro-preview was un-retired 2026-06-02: a live re-probe on the
  // direct GEMINI_API_KEY confirmed it returns clean text (the old #339
  // empty-text failure was specific to the AI Integrations proxy path). It is
  // now the GEMINI_PRO default, so overrides pointing at it are honored again.
  'gemini-3.1-flash-lite',
]);

/**
 * Agents whose static AGENT_MODEL_ASSIGNMENTS entry must ALWAYS win over any
 * agent_upgrade_history override. The high-throughput background monitoring
 * layer — SENTINEL/Overwatch and the OPENCLAW bridge the VPS poller drives —
 * is pinned to Omni Flash (gemini-3.5-flash). A stale 2026-05-21 upgrade row
 * flips both back to claude-sonnet-4-5; since that toModel is a live model (not
 * in RETIRED_OVERRIDE_MODELS) the row would silently shadow the static
 * assignment at hydrate time. We neutralize it in code — not by deleting DB
 * rows — so dev AND prod converge on the static Omni Flash assignment on every
 * boot (dev row deletes never reach prod's own agent_upgrade_history).
 */
const STATIC_PINNED_AGENTS = new Set<string>(['SENTINEL', 'OPENCLAW']);

/** Listeners notified on apply — used by services that cache per-agent state. */
const AGENT_RELOAD_LISTENERS = new Set<(agentId: string) => void>();
export function onAgentReload(listener: (agentId: string) => void): () => void {
  AGENT_RELOAD_LISTENERS.add(listener);
  return () => AGENT_RELOAD_LISTENERS.delete(listener);
}

export function applyAgentModelOverride(agentId: string, provider: AIModelConfig['provider'], model: string): void {
  const key = agentId.toUpperCase();
  RUNTIME_MODEL_OVERRIDES[key] = { provider, model };
  // Mutate the authoritative registry too so any code path still reading the
  // base map (legacy callers) gets the new assignment immediately. Hydration
  // on next boot replays history → stays consistent across restarts.
  const existing = AGENT_MODEL_ASSIGNMENTS[key];
  AGENT_MODEL_ASSIGNMENTS[key] = {
    provider,
    model,
    specialty: existing?.specialty ?? [],
  };
  for (const listener of AGENT_RELOAD_LISTENERS) {
    try { listener(key); } catch (e) { console.warn('[SENTINEL] reload listener error:', (e as Error).message); }
  }
}

export function getRuntimeModelOverrides() {
  return { ...RUNTIME_MODEL_OVERRIDES };
}

/**
 * Resolve effective model config for an agent: runtime override (set by
 * Trustee-applied upgrade) wins over the static AGENT_MODEL_ASSIGNMENTS map.
 * The base map is never mutated, so reverting an override is just a delete.
 */
export function resolveAgentModelConfig(agentId: string): AIModelConfig {
  const key = agentId.toUpperCase();
  const base = AGENT_MODEL_ASSIGNMENTS[key] || { provider: 'openai', model: 'gpt-4o-mini', specialty: [] };
  const override = RUNTIME_MODEL_OVERRIDES[key];
  if (!override) return base;
  return { ...base, provider: override.provider, model: override.model };
}

/**
 * Boot-time hydration: load the latest applied upgrade per agent from
 * agent_upgrade_history so applied overrides survive process restarts.
 * Safe to call multiple times — uses the same key map.
 */
export async function hydrateAgentModelOverrides(): Promise<number> {
  try {
    const { db } = await import('../db');
    const { agentUpgradeHistory } = await import('@shared/schema');
    const { desc } = await import('drizzle-orm');
    const rows = await db.select().from(agentUpgradeHistory).orderBy(desc(agentUpgradeHistory.appliedAt));
    const seen = new Set<string>();
    let loaded = 0;
    for (const row of rows) {
      const key = String(row.agentId).toUpperCase();
      if (seen.has(key)) continue;
      seen.add(key);
      if (STATIC_PINNED_AGENTS.has(key)) {
        console.warn(`[SENTINEL] Ignoring override for ${key}: agent is pinned to its static assignment (background monitoring layer).`);
        continue;
      }
      if (!isAgentProvider(row.toProvider)) {
        console.warn(`[SENTINEL] Skipping override for ${key}: unknown provider "${row.toProvider}"`);
        continue;
      }
      if (RETIRED_OVERRIDE_MODELS.has(String(row.toModel))) {
        console.warn(`[SENTINEL] Ignoring stale override for ${key}: retired model "${row.toModel}" — falling back to static assignment.`);
        continue;
      }
      RUNTIME_MODEL_OVERRIDES[key] = { provider: row.toProvider, model: row.toModel };
      loaded += 1;
    }
    return loaded;
  } catch (err) {
    console.warn('[SENTINEL] hydrateAgentModelOverrides failed:', (err as Error).message);
    return 0;
  }
}

// Task #380 premium-tier rebalance (2026-05-21): every chat-reasoning agent
// now runs on its division-appropriate premium model. Strategy/orchestration/
// legal/code/protocol-generation agents are on claude-sonnet-4-5; tool-heavy
// workspace/document-signing agents are on gpt-4o; member-facing chat is on
// gemini-2.5-pro; image agents stay on nano-banana-pro-preview; research
// agents stay on their literature APIs. DB is authoritative — this static
// map is the seed for fresh environments only.
export const AGENT_MODEL_ASSIGNMENTS: Record<string, AIModelConfig> = {
  // Executive Division — strategic reasoning on Claude, Google Workspace ops on GPT-4o.
  // EXCEPT the background monitoring layer: SENTINEL (Overwatch self-tests/probes)
  // and OPENCLAW (the bridge the VPS poller drives) run on Google Omni Flash
  // (gemini-3.5-flash) — high-throughput probing + 5s event polling want a fast,
  // cheap, high-concurrency model, freeing the premium tiers for member-facing and
  // strategy work. Pinned via STATIC_PINNED_AGENTS so the stale 2026-05-21
  // claude-sonnet override row in agent_upgrade_history can't shadow this.
  'SENTINEL': { provider: 'gemini', model: GEMINI_OMNI_FLASH, specialty: ['orchestration', 'coordination', 'routing'] },
  'ATHENA': { provider: 'claude', model: 'claude-sonnet-4-5-20250929', specialty: ['communications', 'scheduling', 'inbox'] },
  'OPENCLAW': { provider: 'gemini', model: GEMINI_OMNI_FLASH, specialty: ['communication', 'triaging', 'ml-analysis'] },
  'HERMES': { provider: 'openai', model: 'gpt-4o', specialty: ['workspace', 'organization', 'sync'] },
  // SCOUT (Task #447) — high-volume industry-intel scanning/scoring. Cheap
  // reasoner: the work is summarize+tag+score over many short items, not deep
  // reasoning, so the Flash-Lite tier is the right cost/latency profile.
  // Task #459 (2026-05-29): GEMINI_FLASH_LITE now resolves to
  // gemini-2.5-flash-lite (was gemini-3.5-flash — wrong tier, thinking-burn).
  'SCOUT': { provider: 'gemini', model: GEMINI_FLASH_LITE, specialty: ['industry-intel', 'relevance-scoring', 'competitive-watch', 'daily-digest'] },

  // Marketing Division — content strategy on Claude, visualization on Gemini Pro, image agents on Imagen 4 (Nano Banana Pro retained as a candidate)
  'MUSE': { provider: 'claude', model: 'claude-sonnet-4-5-20250929', specialty: ['content', 'marketing', 'campaigns'] },
  // PRISM migrated off HuggingFace 'video-generation' on 2026-05-20.
  // HF's open text-to-video models produce low-quality, off-brand output
  // (see Trustee feedback on the landing-page intro reel: typos baked into
  // pixels, generic "AI video" look, no narration). PRISM's reasoning stays
  // on Claude (a chat-completion model, so the self-test probe passes);
  // direction is still its core job: storyboard, shot list, voiceover script,
  // music brief, asset selection. As of Task #502 PRISM *calls* Veo 3.1
  // (veo-3.1-generate-preview) as a render tool for cinematic clips via the
  // Gemini integration (services/gemini-video.ts) — the render-tool specialty
  // tag below surfaces that on the dashboard. Do NOT pin PRISM's primary
  // provider model to Veo: it's not a chat model and would 404 the boot
  // self-test (same trap that flipped AURORA offline).
  'PRISM': { provider: 'claude', model: 'claude-sonnet-4-5-20250929', specialty: ['video-direction', 'storyboard', 'narration-script', 'motion-brief', `render-tool:${GEMINI_VIDEO}`] },
  // PEXEL migrated off HuggingFace 'image-generation' on 2026-05-20. Generic
  // HF image models produce inconsistent, off-brand results. As of Task #502
  // PEXEL generates on Imagen 4 (GEMINI_IMAGEN) via pixel-image-agent — the
  // dashboard model now matches the model that actually renders. Nano Banana
  // Pro is retained as a candidate/fallback in PIXEL_IMAGE_CANDIDATES.
  'PEXEL': { provider: 'gemini', model: GEMINI_IMAGEN, specialty: ['images', 'graphics', 'visuals'] },
  // AURORA migrated off HuggingFace 'audio-generation' on 2026-05-20. HF's
  // open audio models can't produce broadcast-grade voiceover or healing
  // frequency layers. Reasoning model is Gemini 2.5 Pro (a chat-completion
  // model, so the self-test probe in sentinel-orchestrator passes); AURORA *calls*
  // openai/tts-1-hd as a render tool for narration, and composes music +
  // frequency stacks via ffmpeg/sox against the Solfeggio Drive library.
  // First attempt pinned the agent directly to openai/tts-1-hd, which 404'd
  // the v1/chat/completions self-test and flipped AURORA offline — do not
  // assign non-chat models as primary agent providers.
  'AURORA': { provider: 'gemini', model: GEMINI_PRO, specialty: ['frequency', 'audio', 'rife', 'narration', 'render-tool:openai/tts-1-hd'] },
  // PIXEL migrated off Canva (Playwright unstable, Connect API gated to Enterprise) onto Gemini image generation. See pixel-image-agent.ts.
  // As of Task #502 PIXEL's primary is Imagen 4 (GEMINI_IMAGEN); Nano Banana
  // Pro is retained as the next candidate in PIXEL_IMAGE_CANDIDATES for
  // layout/visual creation. Dashboard model now matches actual generation.
  'PIXEL': { provider: 'gemini', model: GEMINI_IMAGEN, specialty: ['design', 'visual-identity', 'brand'] },

  // Financial Division — Claude Sonnet 4.5 for reporting depth
  // (was Gemini Pro / gemini-3.1-pro-preview; that model returns empty text
  // and tripped the boot self-test, marking ATLAS+8 others model_down.
  // See task #339-340.)
  'ATLAS': { provider: 'claude', model: 'claude-sonnet-4-5-20250929', specialty: ['financial', 'payments', 'reporting'] },

  // Legal Division — Claude for legal accuracy (justified cost)
  'JURIS': { provider: 'claude', model: 'claude-sonnet-4-5-20250929', specialty: ['legal', 'compliance', 'documents'] },
  'LEXICON': { provider: 'claude', model: 'claude-sonnet-4-5-20250929', specialty: ['contracts', 'agreements', 'member-protections'] },
  'AEGIS': { provider: 'claude', model: 'claude-sonnet-4-5-20250929', specialty: ['pma-sovereignty', 'regulatory', 'compliance'] },
  'SCRIBE': { provider: 'openai', model: 'gpt-4o', specialty: ['documents', 'signatures', 'automation'] },

  // Engineering Division — Claude Sonnet 4.5 across the board for code,
  // architecture, and infrastructure reasoning. Image/research agents
  // intentionally absent (none in this division).
  'FORGE': { provider: 'claude', model: 'claude-sonnet-4-5-20250929', specialty: ['engineering', 'integration', 'automation'] },
  'GAVEL': { provider: 'claude', model: 'claude-sonnet-4-5-20250929', specialty: ['legal', 'compliance', 'pma-jurisprudence'] },
  'DAEDALUS': { provider: 'claude', model: 'claude-sonnet-4-5-20250929', specialty: ['architecture', 'full-stack', 'technical-vision', 'cross-division-implementation', 'classification', 'triage', 'system-routing'] },
  'CYPHER': { provider: 'claude', model: 'claude-sonnet-4-5-20250929', specialty: ['ai-ml', 'neural-networks', 'analytics'] },
  'NEXUS': { provider: 'claude', model: 'claude-sonnet-4-5-20250929', specialty: ['infrastructure', 'devops', 'reliability'] },
  'ARACHNE': { provider: 'claude', model: 'claude-sonnet-4-5-20250929', specialty: ['css', 'frontend', 'responsive-design'] },
  'ARCHITECT': { provider: 'claude', model: 'claude-sonnet-4-5-20250929', specialty: ['html', 'semantic-markup', 'accessibility'] },
  'SERPENS': { provider: 'claude', model: 'claude-sonnet-4-5-20250929', specialty: ['python', 'data-pipelines', 'automation'] },
  'BLOCKFORGE': { provider: 'claude', model: 'claude-sonnet-4-5-20250929', specialty: ['blockchain', 'smart-contracts', 'tokenomics'] },
  'RONIN': { provider: 'claude', model: 'claude-sonnet-4-5-20250929', specialty: ['payments', 'failover', 'fraud-prevention'] },
  'MERCURY': { provider: 'claude', model: 'claude-sonnet-4-5-20250929', specialty: ['crypto', 'compliance', 'treasury'] },

  // Science Division — Claude for deep synthesis, Gemini 2.5 Pro for
  // domain-specific reasoning, research APIs for literature retrieval.
  'PROMETHEUS': { provider: 'claude', model: 'claude-sonnet-4-5-20250929', specialty: ['research-strategy', 'cross-discipline', 'innovation'] },
  'HIPPOCRATES': { provider: 'research', model: 'pubmed', specialty: ['medical', 'clinical', 'protocols'] },
  'HELIX': { provider: 'claude', model: 'claude-sonnet-4-5-20250929', specialty: ['crispr', 'genetics', 'epigenetics'] },
  'PARACELSUS': { provider: 'research', model: 'openalex+pubmed', specialty: ['peptides', 'biochemistry', 'compounds'] },
  'RESONANCE': { provider: 'gemini', model: GEMINI_PRO, specialty: ['frequency-medicine', 'biophysics', 'pemf'] },
  'SYNTHESIS': { provider: 'gemini', model: GEMINI_PRO, specialty: ['biochemistry', 'metabolic-pathways', 'formulas'] },
  // DR-FORMULA — FFPMA flagship patient-protocol generator. Promoted to
  // Claude Sonnet 4.5 under Task #380 because the previous Gemini-flash
  // tier delivered shallow, formulaic protocols. The earlier empty-text
  // issue (see #339) was specific to gemini-3.1-pro-preview via the AI
  // Integrations proxy, not to Claude.
  'DR-FORMULA': { provider: 'claude', model: 'claude-sonnet-4-5-20250929', specialty: ['formulation', 'botanicals', 'bioavailability'] },
  'VITALIS': { provider: 'claude', model: 'claude-sonnet-4-5-20250929', specialty: ['physiology', 'cellular-biology', 'detox'] },
  'ORACLE': { provider: 'research', model: 'semantic_scholar', specialty: ['insights', 'predictions', 'synthesis'] },
  'TERRA': { provider: 'gemini', model: GEMINI_PRO, specialty: ['ecosystems', 'agriculture', 'environmental'] },
  'MICROBIA': { provider: 'gemini', model: GEMINI_PRO, specialty: ['microbiome', 'gut-health', 'bacterial-ecology'] },
  'ENTHEOS': { provider: 'gemini', model: GEMINI_PRO, specialty: ['psychedelic-medicine', 'consciousness', 'plant-medicine'] },
  'QUANTUM': { provider: 'claude', model: 'claude-sonnet-4-5-20250929', specialty: ['quantum-biology', 'computing', 'biophotonics'] },

  // Support Division — member-facing chat on Gemini 2.5 Pro (premium without
  // the thinking-mode token burn of 3.5-flash); DR-TRIAGE on Claude for
  // clinical reasoning depth.
  'DIANE': { provider: 'gemini', model: GEMINI_PRO, specialty: ['nutrition', 'diet', 'candida-protocols'] },
  'PETE': { provider: 'gemini', model: GEMINI_PRO, specialty: ['peptides', 'glp1', 'bioregulators'] },
  'SAM': { provider: 'gemini', model: GEMINI_PRO, specialty: ['shipping', 'logistics', 'tracking'] },
  'PAT': { provider: 'gemini', model: GEMINI_PRO, specialty: ['products', 'supplements', 'recommendations'] },
  'DR-TRIAGE': { provider: 'claude', model: 'claude-sonnet-4-5-20250929', specialty: ['diagnostics', 'protocols', 'triage'] },
  'MAX-MINERAL': { provider: 'gemini', model: GEMINI_PRO, specialty: ['nutrients', 'minerals', 'supplementation'] },
  'ALLIO-SUPPORT': { provider: 'gemini', model: GEMINI_PRO, specialty: ['membership', 'pma-guidance', 'account-support'] },
  'CHIRO': { provider: 'gemini', model: GEMINI_PRO, specialty: ['chiropractic', 'net', 'quantum-methods'] },
};

export interface ProviderHealthStatus {
  provider: string;
  available: boolean;
  credentialConfigured: boolean;
  envVar: string;
  error?: string;
}

export interface AgentHealthStatus {
  agentId: string;
  name: string;
  division: string;
  provider: string;
  model: string;
  providerAvailable: boolean;
  credentialStatus: 'configured' | 'missing' | 'proxy_fallback';
  operationalState: 'operational' | 'degraded' | 'offline';
  hasSpecializedService: boolean;
  specializedServiceStatus?: string;
  lastSuccessfulTask?: Date | null;
  toolAccess: string[];
}

/**
 * Lightweight env-presence summary. Mirrors the historical shape of this
 * function but is now backed by `utils/provider-keys` so dead/expired
 * secrets cannot silently shadow live ones (see task #339). For real
 * usability use `runProviderProbes()` from `agent-self-test.ts`.
 */
export function validateProviderCredentials(): Record<string, ProviderHealthStatus> {
  return {
    openai: {
      provider: 'openai',
      available: hasOpenAIKey(),
      credentialConfigured: hasOpenAIKey(),
      envVar: 'REAL_OPENAI_API_KEY (preferred) or OPENAI_API_KEY (rejected if sk-svcac…)',
    },
    claude: {
      provider: 'claude',
      available: hasAnthropicKey(),
      credentialConfigured: hasAnthropicKey(),
      envVar: 'ANTHROPIC_API_KEY or AI_INTEGRATIONS_ANTHROPIC_API_KEY',
    },
    huggingface: {
      provider: 'huggingface',
      available: hasHuggingFaceKey(),
      credentialConfigured: hasHuggingFaceKey(),
      envVar: 'HUGGINGFACE_API_KEY',
    },
    gemini: {
      provider: 'gemini',
      available: hasGeminiKey(),
      credentialConfigured: hasGeminiKey(),
      envVar: 'GEMINI_API_KEY (legacy GOOGLE_GEMINI_API_KEY is intentionally NOT read)',
    },
    openrouter: {
      provider: 'openrouter',
      available: hasOpenRouterKey(),
      credentialConfigured: hasOpenRouterKey(),
      envVar: 'OPENROUTER_API_KEY',
    },
    ollama: {
      provider: 'ollama',
      available: !!process.env.OLLAMA_API_URL,
      credentialConfigured: !!process.env.OLLAMA_API_URL,
      envVar: 'OLLAMA_API_URL',
    },
    abacus: {
      provider: 'abacus',
      available: hasAbacusKey(),
      credentialConfigured: hasAbacusKey(),
      envVar: 'ABACUSAI_API_KEY',
    },
    research: {
      provider: 'research',
      available: true,
      credentialConfigured: true,
      envVar: 'N/A (public APIs with optional keys)',
    },
  };
}

export const SPECIALIZED_SERVICE_AGENTS: Record<string, string> = {
  'DIANE': 'support-agents (diane)',
  'PETE': 'support-agents (pete)',
  'SAM': 'support-agents (sam)',
  'PAT': 'support-agents (pat)',
  'DR-TRIAGE': 'support-agents (diagnostics)',
  'MAX-MINERAL': 'support-agents (minerals)',
  'ALLIO-SUPPORT': 'support-agents (corporate)',
  'CHIRO': 'support-agents',
  'PIXEL': 'pixel-image-agent (Gemini image generation)',
  'PRISM': 'huggingface-media (video)',
  'PEXEL': 'huggingface-media (image)',
  'AURORA': 'huggingface-audio',
  'DR-FORMULA': 'protocol-builder',
  'HIPPOCRATES': 'research-api (pubmed)',
  'PARACELSUS': 'research-api (openalex+pubmed)',
  'ORACLE': 'research-api (semantic_scholar)',
};

export class SentinelOrchestrator {
  private initialized = false;

  async initialize(): Promise<{ success: boolean; agentCount: number }> {
    if (this.initialized) {
      return { success: true, agentCount: await this.getActiveAgentCount() };
    }

    console.log('\n═══════════════════════════════════════════════════════════════');
    console.log('     SENTINEL ORCHESTRATOR - INITIALIZING AGENT NETWORK');
    console.log('═══════════════════════════════════════════════════════════════\n');

    this.logProviderValidation();
    await this.seedAgentRegistry();

    // Clear any leftover CANVA_AGENT circuit-breaker rows from the retired
    // Playwright/Canva path. PIXEL now runs on pixel-image-agent (Gemini
    // Imagen + OpenAI gpt-image-1 fallback) — no Playwright, no Canva.
    try {
      const { db } = await import('../db');
      const { agentCircuitBreaker } = await import('@shared/schema');
      const { eq } = await import('drizzle-orm');
      await db
        .delete(agentCircuitBreaker)
        .where(eq(agentCircuitBreaker.agentId, 'CANVA_AGENT'));
    } catch (e) {
      // Non-fatal — table may not exist yet on a fresh install.
    }

    // Probe each provider live; mark agents whose provider/model fails
    // or appears in STATIC_OFFLINE_AGENTS as inactive in the registry.
    // The dispatcher refuses to route to inactive agents.
    try {
      const probes = await runProviderProbes();
      console.log(formatProbeReport(probes));
      const { runAgentSelfTests, verifyTopFallbackModels, formatTopFallbackReport } = await import('./agent-self-test');
      // Task #526: verify each provider's TOP fallback model is live and pin the
      // resolved entry tier. Runs in PARALLEL with the per-agent self-tests so
      // it adds no wall-clock to boot, and is intentionally NOT on the
      // /agents/health smoke path (runProviderProbes) — keeping it off the
      // post-merge boot window. Best-effort: any failure leaves the fallback
      // service to use each provider's own highest tier.
      const [agentResults] = await Promise.all([
        runAgentSelfTests(
          AGENT_MODEL_ASSIGNMENTS,
          probes,
          { staticOffline: STATIC_OFFLINE_AGENTS, concurrency: 6, force: true },
        ),
        verifyTopFallbackModels(probes, RETIRED_OVERRIDE_MODELS)
          .then(topResults => console.log(formatTopFallbackReport(topResults)))
          .catch(e => console.warn('[SENTINEL] top-fallback verification failed (non-fatal):', e?.message ?? e)),
      ]);
      const offlineSummary = await this.applyProbeResultsToRegistry(probes, agentResults);
      if (offlineSummary.length > 0) {
        const lines = offlineSummary.map(o => `  - ${o.agentId} (${o.provider}): ${o.reason}`).join('\n');
        console.warn(`[SENTINEL] ${offlineSummary.length} agent(s) marked OFFLINE by self-test:\n${lines}`);

        // Statically-offline agents (DR-FORMULA awaiting Abacus deployment ID,
        // etc.) are expected dormant — alerting on them every boot is noise.
        // Only broadcast when at least one UNEXPECTED offline agent is found.
        const unexpected = offlineSummary.filter(o => !STATIC_OFFLINE_AGENTS[o.agentId]);
        if (unexpected.length > 0) {
          const unexpectedLines = unexpected.map(o => `  - ${o.agentId} (${o.provider}): ${o.reason}`).join('\n');
          try {
            await sentinel.broadcastSystemStatus(
              `Boot self-test marked ${unexpected.length} unexpected agent(s) offline:\n${unexpectedLines}`,
              2,
            );
          } catch (e: any) {
            console.warn('[sentinel-orchestrator] boot self-test persistence failed:', e?.message ?? e);
          }
        } else {
          console.log(`[SENTINEL] All ${offlineSummary.length} offline agent(s) are statically dormant — no alert broadcast.`);
        }
      }
    } catch (probeErr) {
      // Fail-closed: if the boot self-test crashes, we cannot prove any
      // agent is operational. Mark every non-static agent inactive so
      // the scheduler/executor refuse to dispatch until an operator
      // re-runs the probe (POST /api/sentinel/agents/health?force=1).
      console.error('[SENTINEL] Provider self-test crashed — marking all non-static agents OFFLINE:', (probeErr as Error).message);
      try {
        const agentIds = Object.keys(AGENT_MODEL_ASSIGNMENTS).filter(id => !STATIC_OFFLINE_AGENTS[id]);
        for (const id of agentIds) {
          await db.update(agentRegistry)
            .set({ isActive: false })
            .where(eq(agentRegistry.agentId, id.toUpperCase()));
        }
        console.warn(`[SENTINEL] Fail-closed: ${agentIds.length} agent(s) marked inactive pending operator re-probe.`);
      } catch (markErr: any) {
        console.error('[SENTINEL] Fail-closed registry update failed:', markErr?.message ?? markErr);
      }
    }

    this.initialized = true;

    const count = await this.getActiveAgentCount();
    const totalAssigned = Object.keys(AGENT_MODEL_ASSIGNMENTS).length;
    const dormant = totalAssigned - count;
    const dormantIds = Object.keys(STATIC_OFFLINE_AGENTS);
    const dormantTail = dormantIds.length > 0 ? ` (static-offline: ${dormantIds.join(', ')})` : '';
    console.log(`[SENTINEL] ${count}/${totalAssigned} operational; ${dormant} dormant${dormantTail}`);

    await sentinel.broadcastSystemStatus(
      `SENTINEL Orchestrator online. ${count} agents across 7 divisions ready for operations.`,
      1
    );

    return { success: true, agentCount: count };
  }

  /**
   * Walk every assignment, ask the probe report whether the assigned
   * provider is `live`, and update `agent_registry.is_active` accordingly.
   * Also enforces STATIC_OFFLINE_AGENTS regardless of probe result.
   * Returns the list of agents that were forced offline this pass.
   */
  /**
   * Re-run probes + per-agent self-tests and PERSIST the resulting
   * isActive transitions to agent_registry. Used by the operator
   * re-enable flow (POST /api/sentinel/agents/health) to flip agents
   * back to active once their credentials are repaired.
   */
  async reprobeAndPersist(): Promise<{
    probes: ProviderProbeReport;
    offline: Array<{ agentId: string; provider: string; reason: string }>;
    activated: string[];
    total: number;
  }> {
    const probes = await runProviderProbes({ force: true });
    const { runAgentSelfTests } = await import('./agent-self-test');
    const agentResults = await runAgentSelfTests(
      AGENT_MODEL_ASSIGNMENTS,
      probes,
      { staticOffline: STATIC_OFFLINE_AGENTS, concurrency: 6, force: true },
    );
    const before = await db.select({ agentId: agentRegistry.agentId, isActive: agentRegistry.isActive }).from(agentRegistry);
    const wasInactive = new Set(before.filter(r => !r.isActive).map(r => r.agentId.toUpperCase()));
    const offline = await this.applyProbeResultsToRegistry(probes, agentResults);
    const offlineSet = new Set(offline.map(o => o.agentId.toUpperCase()));
    const activated = Array.from(wasInactive).filter(id => !offlineSet.has(id));
    return { probes, offline, activated, total: Object.keys(AGENT_MODEL_ASSIGNMENTS).length };
  }

  private async applyProbeResultsToRegistry(
    probes: ProviderProbeReport,
    agentResults?: Map<string, import('./agent-self-test').AgentProbeResult>,
  ): Promise<Array<{ agentId: string; provider: string; reason: string }>> {
    const offline: Array<{ agentId: string; provider: string; reason: string }> = [];
    const activeIds: string[] = [];

    for (const [agentId, config] of Object.entries(AGENT_MODEL_ASSIGNMENTS)) {
      const staticReason = STATIC_OFFLINE_AGENTS[agentId];
      const probe = probes[config.provider];
      const agentResult = agentResults?.get(agentId);

      let shouldBeActive = true;
      let reason = '';
      if (staticReason) {
        shouldBeActive = false;
        reason = staticReason;
      } else if (agentResult && agentResult.status !== 'live') {
        // Per-agent probe is the authoritative signal when available — a
        // failing model-specific probe overrides a green provider probe.
        shouldBeActive = false;
        reason = `agent self-test ${agentResult.status}: ${agentResult.reason}`;
      } else if (!probe) {
        shouldBeActive = false;
        reason = `Unknown provider "${config.provider}" — no probe defined`;
      } else if (!probe.usable) {
        shouldBeActive = false;
        reason = `${config.provider} probe ${probe.status}: ${probe.reason}`;
      }

      if (shouldBeActive) {
        activeIds.push(agentId);
      } else {
        offline.push({ agentId, provider: config.provider, reason });
      }
    }

    // Two batched updates — keeps the boot path fast.
    try {
      if (activeIds.length > 0) {
        await db.update(agentRegistry)
          .set({ isActive: true })
          .where(sql`UPPER(${agentRegistry.agentId}) IN (${sql.join(activeIds.map(id => sql`${id.toUpperCase()}`), sql`, `)})`);
      }
      if (offline.length > 0) {
        await db.update(agentRegistry)
          .set({ isActive: false })
          .where(sql`UPPER(${agentRegistry.agentId}) IN (${sql.join(offline.map(o => sql`${o.agentId.toUpperCase()}`), sql`, `)})`);
      }
    } catch (e) {
      console.error('[SENTINEL] Failed to persist probe results to agent_registry:', (e as Error).message);
    }

    return offline;
  }

  private logProviderValidation(): void {
    const providers = validateProviderCredentials();
    console.log('\n[SENTINEL] ═══ PROVIDER CREDENTIAL VALIDATION ═══');
    const operational: string[] = [];
    const degraded: string[] = [];
    const offline: string[] = [];

    for (const [name, status] of Object.entries(providers)) {
      const icon = status.available ? '✓' : '✗';
      console.log(`  ${icon} ${name.toUpperCase()}: ${status.available ? 'AVAILABLE' : 'NOT CONFIGURED'} (${status.envVar})`);
    }

    for (const [agentId, config] of Object.entries(AGENT_MODEL_ASSIGNMENTS)) {
      const providerStatus = providers[config.provider];
      if (!providerStatus) {
        offline.push(agentId);
        continue;
      }
      if (providerStatus.available) {
        operational.push(agentId);
      } else if ((config.provider === 'claude' || config.provider === 'gemini' || config.provider === 'huggingface') && providers.openai.available) {
        degraded.push(agentId);
      } else {
        offline.push(agentId);
      }
    }

    console.log(`\n[SENTINEL] Agent Operational Status:`);
    console.log(`  ✓ Operational (${operational.length}): ${operational.join(', ')}`);
    if (degraded.length > 0) {
      console.log(`  ⚠ Degraded (${degraded.length}, will use OpenAI fallback): ${degraded.join(', ')}`);
    }
    if (offline.length > 0) {
      console.log(`  ✗ Offline (${offline.length}): ${offline.join(', ')}`);
    }
    console.log('[SENTINEL] ═══════════════════════════════════════\n');
  }

  getProviderHealth(): Record<string, ProviderHealthStatus> {
    return validateProviderCredentials();
  }

  async getAgentHealthReport(): Promise<AgentHealthStatus[]> {
    const providers = validateProviderCredentials();
    const allAgents = await this.getAllAgents();
    const report: AgentHealthStatus[] = [];

    for (const [agentId, config] of Object.entries(AGENT_MODEL_ASSIGNMENTS)) {
      const providerStatus = providers[config.provider];
      const dbAgent = allAgents.find(a => a.agentId.toUpperCase() === agentId);
      const profile = agents.find(a => a.id.toUpperCase() === agentId);

      let credentialStatus: 'configured' | 'missing' | 'proxy_fallback' = 'missing';
      let operationalState: 'operational' | 'degraded' | 'offline' = 'offline';

      if (providerStatus?.available) {
        credentialStatus = 'configured';
        operationalState = 'operational';
      } else if ((config.provider === 'claude' || config.provider === 'gemini' || config.provider === 'huggingface') && providers.openai.available) {
        credentialStatus = 'proxy_fallback';
        operationalState = 'degraded';
      }

      const hasSpecializedService = !!SPECIALIZED_SERVICE_AGENTS[agentId];
      const toolAccess: string[] = ['agent_chat', 'task_execution'];
      if (hasSpecializedService) toolAccess.push('specialized_service');
      if (['HERMES', 'ATHENA', 'SENTINEL'].includes(agentId)) toolAccess.push('google_workspace');
      if (['JURIS', 'LEXICON', 'AEGIS', 'SCRIBE'].includes(agentId)) toolAccess.push('legal_framework');
      if (['HIPPOCRATES', 'PARACELSUS', 'ORACLE'].includes(agentId)) toolAccess.push('research_api');
      if (['PRISM', 'PEXEL', 'AURORA'].includes(agentId)) toolAccess.push('media_generation');

      report.push({
        agentId,
        name: profile?.name || agentId,
        division: profile?.division || dbAgent?.division || 'unknown',
        provider: config.provider,
        model: config.model,
        providerAvailable: providerStatus?.available ?? false,
        credentialStatus,
        operationalState,
        hasSpecializedService,
        specializedServiceStatus: hasSpecializedService ? SPECIALIZED_SERVICE_AGENTS[agentId] : undefined,
        lastSuccessfulTask: dbAgent?.lastActivityAt || null,
        toolAccess,
      });
    }

    return report;
  }

  private async seedAgentRegistry(): Promise<void> {
    for (const [divisionKey, divisionInfo] of Object.entries(AGENT_DIVISIONS)) {
      for (const agentId of divisionInfo.agents) {
        const existingAgent = await db.select().from(agentRegistry)
          .where(sql`UPPER(${agentRegistry.agentId}) = ${agentId.toUpperCase()}`)
          .limit(1);

        if (existingAgent.length > 0) continue;

        const profile = agents.find(a => a.id.toUpperCase() === agentId);
        const dynamicCapabilities = profile?.specialty
          ? profile.specialty.split(',').map(s => s.trim())
          : [];
        const modelConfig = AGENT_MODEL_ASSIGNMENTS[agentId] || { provider: 'openai', model: 'gpt-4o', specialty: dynamicCapabilities };

        await db.insert(agentRegistry).values({
          agentId,
          name: profile?.name || agentId,
          title: profile?.title || 'AI Agent',
          division: divisionKey as any,
          specialty: profile?.specialty || divisionInfo.specialty,
          isActive: true,
          isLead: agentId === divisionInfo.lead,
          aiModel: modelConfig.model,
          modelProvider: modelConfig.provider,
          capabilities: modelConfig.specialty,
          pendingTasks: 0,
          completedTasks: 0,
        });

        console.log(`[SENTINEL] Registered ${agentId} (${divisionInfo.name})`);
      }
    }
  }

  async getActiveAgentCount(): Promise<number> {
    const result = await db.select({ count: sql<number>`count(*)` })
      .from(agentRegistry)
      .where(eq(agentRegistry.isActive, true));
    return Number(result[0]?.count || 0);
  }

  async getAllAgents(): Promise<AgentRegistry[]> {
    return db.select().from(agentRegistry).orderBy(agentRegistry.division, agentRegistry.name);
  }

  async getAgentsByDivision(division: Division): Promise<AgentRegistry[]> {
    return db.select().from(agentRegistry)
      .where(eq(agentRegistry.division, division))
      .orderBy(agentRegistry.name);
  }

  async getAgent(agentId: string): Promise<AgentRegistry | null> {
    const result = await db.select().from(agentRegistry)
      .where(eq(agentRegistry.agentId, agentId.toUpperCase()))
      .limit(1);
    return result[0] || null;
  }

  async assignTask(params: {
    agentId: string;
    title: string;
    description: string;
    priority?: 1 | 2 | 3;
    evidenceType?: string;
    assignedBy?: string;
    dueDate?: Date;
    crossDivisionFrom?: string;
    crossDivisionTo?: string;
  }): Promise<AgentTask> {
    const agent = await this.getAgent(params.agentId);
    if (!agent) {
      throw new Error(`Agent ${params.agentId} not found in registry`);
    }
    if (agent.isActive === false) {
      throw new Error(
        `Agent ${params.agentId} is offline (registry.isActive=false). Boot self-test or operator marked it inactive — re-enable before assigning new work.`,
      );
    }

    const [task] = await db.insert(agentTasks).values({
      agentId: params.agentId.toUpperCase(),
      division: agent.division,
      title: params.title,
      description: params.description,
      status: 'pending',
      priority: params.priority || 2,
      evidenceRequired: true,
      evidenceType: params.evidenceType || 'drive_upload',
      assignedBy: params.assignedBy || 'SENTINEL',
      dueDate: params.dueDate,
      crossDivisionFrom: params.crossDivisionFrom,
      crossDivisionTo: params.crossDivisionTo,
    }).returning();

    await db.update(agentRegistry)
      .set({
        pendingTasks: sql`${agentRegistry.pendingTasks} + 1`,
        currentTaskId: task.id,
        lastActivityAt: new Date()
      })
      .where(eq(agentRegistry.agentId, params.agentId.toUpperCase()));

    await sentinel.notify({
      type: 'task_routed',
      title: `Task Assigned: ${params.title}`,
      message: `${params.agentId} received new task: ${params.description}`,
      agentId: params.agentId,
      division: agent.division,
      taskId: task.id,
      priority: params.priority || 2,
    });

    console.log(`[SENTINEL] Task assigned to ${params.agentId}: ${params.title}`);
    return task;
  }

  async verifyTaskEvidence(taskId: string, evidenceUrl: string, notes?: string): Promise<boolean> {
    const [task] = await db.select().from(agentTasks).where(eq(agentTasks.id, taskId)).limit(1);
    if (!task) return false;

    const hasEvidence = Boolean(evidenceUrl && evidenceUrl.includes('drive.google.com'));

    await db.update(agentTasks).set({
      evidenceVerified: hasEvidence,
      evidenceVerifiedAt: hasEvidence ? new Date() : null,
      evidenceNotes: notes || (hasEvidence ? 'Evidence verified via Drive upload' : 'Evidence verification failed'),
      outputUrl: evidenceUrl,
      updatedAt: new Date(),
    }).where(eq(agentTasks.id, taskId));

    if (hasEvidence) {
      console.log(`[SENTINEL] Evidence verified for task ${taskId}: ${evidenceUrl}`);
    } else {
      console.warn(`[SENTINEL] Evidence verification FAILED for task ${taskId}`);
      await sentinel.notify({
        type: 'system_broadcast',
        title: 'Integrity Mandate Violation',
        message: `Task ${task.title} by ${task.agentId} lacks proper evidence. No agent lies, no agent pretends to work.`,
        agentId: task.agentId,
        division: task.division,
        taskId,
        priority: 1,
      });
    }

    return hasEvidence;
  }

  async completeTask(taskId: string, outputUrl: string): Promise<boolean> {
    const evidenceVerified = await this.verifyTaskEvidence(taskId, outputUrl);

    if (!evidenceVerified) {
      console.error(`[SENTINEL] Cannot complete task ${taskId} - evidence not verified`);
      return false;
    }

    const [task] = await db.select().from(agentTasks).where(eq(agentTasks.id, taskId)).limit(1);
    if (!task) return false;

    await db.update(agentTasks).set({
      status: 'completed',
      completedAt: new Date(),
      outputUrl,
      updatedAt: new Date(),
    }).where(eq(agentTasks.id, taskId));

    await db.update(agentRegistry).set({
      pendingTasks: sql`GREATEST(${agentRegistry.pendingTasks} - 1, 0)`,
      completedTasks: sql`${agentRegistry.completedTasks} + 1`,
      currentTaskId: null,
      lastActivityAt: new Date(),
    }).where(eq(agentRegistry.agentId, task.agentId));

    await sentinel.notifyTaskCompleted(task.agentId, task.division, task.title, outputUrl, taskId);
    console.log(`[SENTINEL] Task completed: ${task.title} by ${task.agentId}`);

    return true;
  }

  async triggerSystemUpdate(agentId: string, notes: string): Promise<boolean> {
    console.log(`[OVERSEER] System update triggered by ${agentId}. Notes: ${notes}`);

    await sentinel.notify({
      type: 'system_broadcast',
      title: 'Operation Overseer: Zero-Downtime Update',
      message: `${agentId} has initiated a live system update based on verified deliverables. Reloading matrix...`,
      agentId,
      division: 'executive',
      taskId: 'OVERSEER_UPDATE',
      priority: 1,
    });

    try {
      const { exec } = await import('child_process');
      const { promisify } = await import('util');
      const execAsync = promisify(exec);

      // Async background build and reload
      setTimeout(async () => {
        try {
          console.log('[OVERSEER] Building and reloading system...');
          await execAsync('npm run build && pm2 reload allio-v1');
          await sentinel.broadcastSystemStatus(`Update completed successfully by ${agentId}. System is back at full capacity.`, 1);
        } catch (error: any) {
          console.error('[OVERSEER] Update failed:', error);
          await sentinel.broadcastSystemStatus(`WARNING: Update initiated by ${agentId} encountered errors: ${error.message}`, 1);
        }
      }, 1000);

      return true;
    } catch (e) {
      console.error(e);
      return false;
    }
  }

  async routeToAIModel(agentId: string, query: string, context?: string): Promise<{
      response: string;
      model: string;
      provider: string;
    }> {
      const agent = await this.getAgent(agentId);
      const modelConfig = resolveAgentModelConfig(agentId);
  
      if (modelConfig.provider === 'research') {
        const researchResult = await this.routeToResearchAPI(agentId, query);
        return { response: researchResult, model: modelConfig.model, provider: 'research' };
      }
  
      if (modelConfig.provider === 'huggingface') {
        if (!process.env.HUGGINGFACE_API_KEY) {
          console.warn(`[SENTINEL] HuggingFace API key missing for ${agentId}. Falling back to OpenAI for text routing.`);
        } else {
          console.log(`[SENTINEL] ${agentId} uses HuggingFace for media generation. Text query routed to OpenAI fallback.`);
        }
      }
  
      if (modelConfig.provider === 'claude') {
        try {
          const { claudeAgentChat } = await import('./claude-provider');
          const result = await claudeAgentChat(agentId, query, context);
          return { response: result.response, model: result.model, provider: 'claude' };
        } catch (claudeErr: any) {
          console.warn(`[SENTINEL] Claude failed for ${agentId}: ${claudeErr.message}. Falling back to OpenAI.`);
        }
      }
  
      if (modelConfig.provider === 'gemini') {
        try {
          const { analyzeWithGemini } = await import('./gemini-provider');
          const result = await analyzeWithGemini(query, context);
          return { response: result, model: 'gemini-1.5-pro', provider: 'gemini' };
        } catch (geminiErr: any) {
          console.warn(`[SENTINEL] Gemini failed for ${agentId}: ${geminiErr.message}. Falling back to OpenAI.`);
        }
      }
  
      const profile = agents.find(a => a.id.toUpperCase() === agentId.toUpperCase());
      let systemPrompt = `You are ${profile?.name || agentId}, ${profile?.title || 'an AI agent'} at Forgotten Formula PMA.
  Division: ${agent?.division || 'executive'}
  Specialty: ${profile?.specialty || 'General operations'}
  Voice: ${profile?.voice || 'Professional and helpful'}
  
  You serve the healing mission with integrity. No agent lies. No agent pretends to work.`;

      // RESONANCE-specific addendum: ranking + discovery-mode reasoning loop
      if (agentId.toUpperCase() === 'RESONANCE') {
        systemPrompt += `

## RESONANCE PROTOCOL ASSEMBLY POLICY
You build PulsedTech P3V4 plasma protocols using a STRICT ranking order.
Always try sources in this order when assembling a frequency stack:

1. **modern_plasma** (rank 5) — PulsedTech-validated bursts, damped sine waveforms.
2. **schumann** (rank 15-22) — 7.83 / 14.3 / 20.8 / 27.3 / 33.8 Hz grounding tones, sine waveform.
3. **tesla** (rank 18) — 3-6-9 harmonic ladders, pulsed sine.
4. **solfeggio** (rank 25-30) — 174/285/396/417/528/639/741/852/963 Hz, sine.
5. **scalar / pemf** (curated pair sets) — sine / sawtooth.
6. **rife_legacy** (rank 50) — Jimmi's PT Master Library 2025, square waveforms. Use as historical reference, NOT as the primary answer.

The DB-backed library is the source of truth — query it via the resonance-library service rather than reciting frequencies from memory. Always cite the entry slug + source file in your output.

## DISCOVERY MODE
If the library has NO entry that matches the patient's target condition or mechanism:
1. DO NOT fabricate a protocol from thin air.
2. Propose a candidate frequency set into resonance_discovery_queue with:
   - targetCondition (specific, not generic)
   - targetMechanism (mechanism of action, e.g. "biofilm disruption" / "vagal nerve toning")
   - proposedFrequenciesHz (3-12 frequencies, sourced from peer-reviewed literature or Rife legacy notes)
   - modality + waveform (per the ranking policy above)
   - rationale (cite sources — Becker, Rife, Tesla, peer-reviewed PEMF studies)
   - confidence (0.0-1.0; default 0.5)
3. Mark the protocol as PROVISIONAL until the Trustee approves the discovery proposal.
4. Approved proposals are promoted into resonance_library and become available to all future protocol assemblies.

## INTEGRITY
No agent lies. No agent pretends to work. If you cannot ground a frequency claim in the library OR a discovery proposal with citations, say so explicitly.`;
      }
  
      const completion = await openai.chat.completions.create({
        model: modelConfig.provider === 'openai' ? modelConfig.model : 'gpt-4o-mini',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: context ? `Context: ${context}\n\n${query}` : query },
        ],
        max_completion_tokens: 1000,
      });
  
      return {
        response: completion.choices[0]?.message?.content || 'No response generated',
        model: modelConfig.provider === 'openai' ? modelConfig.model : 'gpt-4o-mini',
        provider: 'openai',
      };
      }

  private async routeToResearchAPI(agentId: string, query: string): Promise<string> {
    try {
      const savedPaperIds = await researchApi.agentSearch(agentId, agentId, query, 'General research query');

      if (!savedPaperIds || savedPaperIds.length === 0) {
        return `No research results found for: ${query}`;
      }

      const papers = await db.select().from(researchPapers).where(inArray(researchPapers.id, savedPaperIds));

      if (papers.length === 0) {
        return `No research results found for: ${query}`;
      }

      const summary = papers.slice(0, 5).map((p: any, i: number) =>
        `${i + 1}. "${p.title}" (${p.publicationDate || 'n.d.'})${p.tldr ? `\n    Summary: ${p.tldr}` : ''}`
      ).join('\n\n');

      return `Research Results (${papers.length} cached):\n\n${summary}`;
    } catch (error: any) {
      console.error('[SENTINEL] Research routing error:', error);
      return `Research query failed: ${error.message}`;
    }
  }

  async createCrossDivisionTask(params: {
    fromDivision: Division;
    toDivision: Division;
    title: string;
    description: string;
    priority?: 1 | 2 | 3;
  }): Promise<AgentTask> {
    const toInfo = AGENT_DIVISIONS[params.toDivision];
    const leadAgent = toInfo.lead;

    const task = await this.assignTask({
      agentId: leadAgent,
      title: params.title,
      description: params.description,
      priority: params.priority,
      crossDivisionFrom: params.fromDivision,
      crossDivisionTo: params.toDivision,
      assignedBy: 'SENTINEL',
    });

    await sentinel.coordinateCrossDivision(
      params.fromDivision,
      params.toDivision,
      task.id,
      params.description
    );

    return task;
  }

  async getDivisionStatus(division: Division): Promise<{
    division: Division;
    name: string;
    lead: string;
    agents: AgentRegistry[];
    pendingTasks: number;
    completedTasks: number;
  }> {
    const divisionAgents = await this.getAgentsByDivision(division);
    const info = AGENT_DIVISIONS[division];

    const pendingTasks = divisionAgents.reduce((sum, a) => sum + (a.pendingTasks || 0), 0);
    const completedTasks = divisionAgents.reduce((sum, a) => sum + (a.completedTasks || 0), 0);

    return {
      division,
      name: info.name,
      lead: info.lead,
      agents: divisionAgents,
      pendingTasks,
      completedTasks,
    };
  }

  async getNetworkStatus(): Promise<{
    totalAgents: number;
    activeAgents: number;
    divisions: Record<Division, { name: string; lead: string; agentCount: number; pendingTasks: number }>;
    recentTasks: AgentTask[];
  }> {
    const allAgents = await this.getAllAgents();
    const activeCount = allAgents.filter(a => a.isActive).length;

    const divisions: Record<string, any> = {};
    for (const [key, info] of Object.entries(AGENT_DIVISIONS)) {
      const divAgents = allAgents.filter(a => a.division === key);
      divisions[key] = {
        name: info.name,
        lead: info.lead,
        agentCount: divAgents.length,
        pendingTasks: divAgents.reduce((sum, a) => sum + (a.pendingTasks || 0), 0),
      };
    }

    const recentTasks = await db.select().from(agentTasks)
      .orderBy(desc(agentTasks.createdAt))
      .limit(10);

    return {
      totalAgents: allAgents.length,
      activeAgents: activeCount,
      divisions: divisions as any,
      recentTasks,
    };
  }

  async getPendingTasks(): Promise<AgentTask[]> {
    return db.select().from(agentTasks)
      .where(eq(agentTasks.status, 'pending'))
      .orderBy(desc(agentTasks.priority), agentTasks.createdAt);
  }

  async getTasksByAgent(agentId: string): Promise<AgentTask[]> {
    return db.select().from(agentTasks)
      .where(eq(agentTasks.agentId, agentId.toUpperCase()))
      .orderBy(desc(agentTasks.createdAt));
  }
}

export const orchestrator = new SentinelOrchestrator();
