import { db } from '../db';
import { agentRegistry } from '@shared/schema';
import { sql, and, eq, notInArray } from 'drizzle-orm';
import { agents } from '@shared/agents';
import { AGENT_MODEL_ASSIGNMENTS } from '../services/sentinel-orchestrator';

const DIVISION_METADATA: Record<string, { name: string; lead: string; specialty: string }> = {
  executive: { name: 'Executive', lead: 'ATHENA', specialty: 'Strategic oversight, priority management, Trustee communication' },
  marketing: { name: 'Marketing', lead: 'MUSE', specialty: 'Content creation, video production, campaigns, member engagement' },
  science: { name: 'Science', lead: 'HELIX', specialty: 'Blood analysis, protocol development, research, healing modalities' },
  legal: { name: 'Legal', lead: 'JURIS', specialty: 'Compliance, document management, PMA protection, privacy' },
  financial: { name: 'Financial', lead: 'ATLAS', specialty: 'Payments, crypto, member billing, financial reporting' },
  engineering: { name: 'Engineering', lead: 'FORGE', specialty: 'Platform development, integrations, automation, infrastructure' },
  support: { name: 'Support', lead: 'DR-TRIAGE', specialty: 'Member support, onboarding, community, doctor network' },
};

// Model assignments are imported from `services/sentinel-orchestrator.ts`
// so the seed and the runtime always agree. Previously this file held a
// stale duplicate (everything assigned to OpenAI) which clobbered the
// real assignments on every boot.

export async function seedAgentRegistry(): Promise<void> {
  let upserted = 0;
  let unchanged = 0;
  const skippedNoDivisionMeta: string[] = [];

  for (const agent of agents) {
    const agentId = agent.id.toUpperCase();
    const division = agent.division;

    if (!DIVISION_METADATA[division]) {
      skippedNoDivisionMeta.push(agentId);
      continue;
    }

    const divMeta = DIVISION_METADATA[division];
    const modelConfig = AGENT_MODEL_ASSIGNMENTS[agentId] || { provider: 'gemini', model: 'gemini-3.1-flash-lite', specialty: [] };
    const dynamicCapabilities = (modelConfig.specialty?.length ?? 0) > 0
      ? modelConfig.specialty
      : (agent.specialty ? agent.specialty.split(',').map((s: string) => s.trim()) : []);

    const values = {
      agentId,
      name: agent.name || agentId,
      title: agent.title || 'AI Agent',
      division: division as any,
      specialty: agent.specialty || divMeta.specialty,
      isActive: true,
      isLead: agentId === divMeta.lead,
      aiModel: modelConfig.model,
      modelProvider: modelConfig.provider,
      capabilities: dynamicCapabilities,
      pendingTasks: 0,
      completedTasks: 0,
    };

    const result = await db.insert(agentRegistry).values(values)
      .onConflictDoUpdate({
        target: agentRegistry.agentId,
        set: {
          name: values.name,
          title: values.title,
          division: values.division,
          specialty: values.specialty,
          isLead: values.isLead,
          aiModel: values.aiModel,
          modelProvider: values.modelProvider,
          capabilities: values.capabilities,
        },
      }).returning({ agentId: agentRegistry.agentId });

    if (result.length > 0) {
      upserted++;
    } else {
      unchanged++;
    }
  }

  // Self-healing: deactivate any registry row that is no longer part of the
  // canonical roster (@shared/agents). The upsert loop never touches isActive,
  // so agents REMOVED from the roster would otherwise linger as active forever
  // (e.g. ANTIGRAVITY persisted in production after being retired). Guarded by
  // keepIds.length so a failed/empty roster import can never mass-deactivate.
  //
  // keepIds intentionally covers the ENTIRE canonical roster — NOT filtered by
  // DIVISION_METADATA. A roster agent whose division metadata is missing is
  // skipped by the upsert loop above, but must never be deactivated here; it
  // simply won't be (re)seeded until its DIVISION_METADATA entry is added.
  const keepIds = agents.map((a) => a.id.toUpperCase());

  if (skippedNoDivisionMeta.length > 0) {
    console.warn(
      `[agent-registry-seed] ${skippedNoDivisionMeta.length} roster agent(s) skipped (missing DIVISION_METADATA), not seeded: ${skippedNoDivisionMeta.join(', ')} — add their division metadata to enable seeding.`,
    );
  }

  let deactivated = 0;
  if (keepIds.length > 0) {
    const removed = await db
      .update(agentRegistry)
      .set({ isActive: false, updatedAt: new Date() })
      .where(and(notInArray(agentRegistry.agentId, keepIds), eq(agentRegistry.isActive, true)))
      .returning({ agentId: agentRegistry.agentId });
    deactivated = removed.length;
    if (deactivated > 0) {
      console.log(
        `[agent-registry-seed] Deactivated ${deactivated} stale agent(s) no longer in roster: ${removed
          .map((r) => r.agentId)
          .join(', ')}`,
      );
    }
  }

  console.log(`[agent-registry-seed] Upserted ${upserted} agents (${unchanged} unchanged)`);
}
