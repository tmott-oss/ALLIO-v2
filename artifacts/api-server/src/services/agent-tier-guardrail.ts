/**
 * Premium-tier guardrail for cross-division code & knowledge-base routing
 * (Task #376).
 *
 * After ANTIGRAVITY was retired, the auto-implementer pipeline routes
 * every cross-division "classify-and-implement" task to DAEDALUS on
 * Claude Sonnet 4.5. To prevent a future drift (e.g. someone silently
 * downgrading DAEDALUS to an OpenRouter economy model), this guardrail
 * is consulted before any cross-division implementation task is created.
 *
 * Allowed providers/models for cross-division implementation:
 *   - claude  / claude-sonnet-4-5-20250929
 *   - openai  / gpt-4o (and the gpt-4o-* family)
 *
 * Anything else (openrouter, gemini-flash economy, ollama, abacus, etc.)
 * is rejected with a clear error and a Trustee alert.
 */

import { db } from '../db';
import { agentRegistry } from '@shared/schema';
import { sql } from 'drizzle-orm';
import { notifyTrusteeAction } from './agent-trustee-compat';

// Exactly two permitted models per Task #376 — claude-sonnet-4-5-20250929 or
// gpt-4o. No mini/economy variants, no dated snapshots. Add an explicit
// snapshot here only after a deliberate Trustee-approved upgrade.
export const PREMIUM_CROSS_DIVISION_MODELS: ReadonlySet<string> = new Set([
  'claude-sonnet-4-5-20250929',
  'gpt-4o',
]);

export const PREMIUM_CROSS_DIVISION_PROVIDERS: ReadonlySet<string> = new Set([
  'claude',
  'openai',
]);

export class PremiumTierViolation extends Error {
  constructor(
    message: string,
    public readonly agentId: string,
    public readonly provider: string | null,
    public readonly model: string | null,
  ) {
    super(message);
    this.name = 'PremiumTierViolation';
  }
}

/**
 * Throws PremiumTierViolation if the agent isn't on a permitted
 * premium-tier provider/model. Fires a single Trustee alert per violation.
 */
export async function assertPremiumTierForCrossDivision(agentId: string): Promise<void> {
  const rows = await db
    .select()
    .from(agentRegistry)
    .where(sql`upper(${agentRegistry.agentId}) = upper(${agentId})`)
    .limit(1);
  const agent = rows[0];

  if (!agent) {
    const err = new PremiumTierViolation(
      `Cross-division implementation routing requested for unknown agent: ${agentId}`,
      agentId,
      null,
      null,
    );
    fireViolationAlert(err).catch(() => {});
    throw err;
  }

  if (!agent.isActive) {
    const err = new PremiumTierViolation(
      `Cross-division implementation routing requested for inactive agent: ${agentId}`,
      agentId,
      agent.modelProvider ?? null,
      agent.aiModel ?? null,
    );
    fireViolationAlert(err).catch(() => {});
    throw err;
  }

  const provider = (agent.modelProvider ?? '').toLowerCase();
  const model = agent.aiModel ?? '';

  const providerOk = PREMIUM_CROSS_DIVISION_PROVIDERS.has(provider);
  const modelOk = PREMIUM_CROSS_DIVISION_MODELS.has(model);

  if (!providerOk || !modelOk) {
    const err = new PremiumTierViolation(
      `Cross-division implementation cannot route to ${agentId} on ${provider}/${model}. ` +
        `Permitted providers: ${[...PREMIUM_CROSS_DIVISION_PROVIDERS].join(', ')}. ` +
        `Permitted models: ${[...PREMIUM_CROSS_DIVISION_MODELS].join(', ')}.`,
      agentId,
      provider,
      model,
    );
    fireViolationAlert(err).catch(() => {});
    throw err;
  }
}

async function fireViolationAlert(err: PremiumTierViolation): Promise<void> {
  try {
    await notifyTrusteeAction({
      alertType: 'premium_tier_violation',
      title: `Premium-tier guardrail rejected ${err.agentId}`,
      message:
        `Cross-division implementation routing was blocked.\n` +
        `Agent: ${err.agentId}\n` +
        `Current provider/model: ${err.provider ?? '∅'}/${err.model ?? '∅'}\n` +
        `Required tier: Claude Sonnet 4.5 or GPT-4o.\n` +
        `Reason: ${err.message}`,
      severity: 'high',
      fromAgent: 'AGENT_TIER_GUARDRAIL',
      entity: err.agentId,
      fingerprintInput: `premium-tier:${err.agentId}:${err.provider ?? '∅'}:${err.model ?? '∅'}`,
      metadata: {
        agentId: err.agentId,
        provider: err.provider,
        model: err.model,
      },
    });
  } catch {
    // Trustee alert delivery failure must not mask the underlying error.
  }
}
