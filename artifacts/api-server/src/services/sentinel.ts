import { db } from '../db';
import { sentinelNotifications, InsertSentinelNotification, SentinelNotification, memberProfiles } from '@shared/schema';
import { eq, desc, sql } from 'drizzle-orm';

import { agents } from '@shared/agents';
import { notificationService } from './notification-service';

// Define the core division metadata
const DIVISION_METADATA = {
  executive: {
    name: 'Executive',
    lead: 'ATHENA',
    specialty: 'Strategic oversight, priority management, Trustee communication'
  },
  marketing: {
    name: 'Marketing',
    lead: 'MUSE',
    specialty: 'Content creation, video production, campaigns, member engagement'
  },
  science: {
    name: 'Science',
    lead: 'HELIX',
    specialty: 'Blood analysis, protocol development, research, healing modalities'
  },
  legal: {
    name: 'Legal',
    lead: 'JURIS',
    specialty: 'Compliance, document management, PMA protection, privacy'
  },
  financial: {
    name: 'Financial',
    lead: 'ATLAS',
    specialty: 'Payments, crypto, member billing, financial reporting'
  },
  engineering: {
    name: 'Engineering',
    lead: 'FORGE',
    specialty: 'Platform development, integrations, automation, infrastructure'
  },
  support: {
    name: 'Support',
    lead: 'DR-TRIAGE',
    specialty: 'Member support, onboarding, community, doctor network'
  }
} satisfies Record<string, { name: string, lead: string, specialty: string }>;

export type Division = keyof typeof DIVISION_METADATA;

// Dynamically construct AGENT_DIVISIONS from the single source of truth in shared/agents.ts
export const AGENT_DIVISIONS = Object.entries(DIVISION_METADATA).reduce((acc, [key, meta]) => {
  // Find all actual agents assigned to this division in the shared array
  const divisionAgents = agents
    .filter(a => a.division === key)
    .map(a => a.id.toUpperCase());

  // Eliminate exact duplicates in the array (e.g. openclaw)
  const uniqueAgents = Array.from(new Set(divisionAgents));

  acc[key as Division] = {
    ...meta,
    // Safely assign a fallback lead agent if the intended one is missing from the list
    lead: uniqueAgents.includes(meta.lead) ? meta.lead : (uniqueAgents[0] || meta.lead),
    agents: uniqueAgents
  };
  return acc;
}, {} as Record<Division, { name: string, lead: string, agents: string[], specialty: string }>);

export class SentinelService {
  // Active coordination sessions
  private activeCoordinations: Map<string, {
    fromDivision: Division;
    toDivision: Division;
    taskId: string;
    status: 'pending' | 'in_progress' | 'completed';
    createdAt: Date;
  }> = new Map();

  // Broadcast system status to all divisions.
  // Deduped by message text within a 1h window — without this, every API server
  // boot fired a fresh 'SENTINEL Orchestrator online…' row (105/24h on
  // 2026-05-21) because broadcastSystemStatus is called from boot-time paths.
  async broadcastSystemStatus(message: string, priority: 1 | 2 | 3 = 2): Promise<void> {
    console.log(`[SENTINEL] Broadcasting to all divisions: ${message}`);
    try {
      const recent: any = await db.execute(sql`
        SELECT id FROM sentinel_notifications
        WHERE type = 'system_broadcast'
          AND title = 'System-Wide Broadcast'
          AND message = ${message}
          AND created_at > NOW() - INTERVAL '1 hour'
        LIMIT 1
      `);
      const hasRecent = (recent?.rows?.length ?? recent?.length ?? 0) > 0;
      if (hasRecent) {
        console.log('[SENTINEL] Suppressed duplicate broadcast (identical message in last 1h)');
        return;
      }
    } catch (err: any) {
      console.warn('[SENTINEL] Broadcast dedupe check failed, falling through:', err?.message ?? err);
    }
    await this.notify({
      type: 'system_broadcast',
      title: 'System-Wide Broadcast',
      message,
      agentId: 'SENTINEL',
      division: 'executive',
      priority
    });
  }

  // Route a task to the appropriate division
  async routeTaskToDivision(
    taskType: string,
    taskDetails: string,
    suggestedDivision?: Division
  ): Promise<{ division: Division; lead: string; routed: boolean }> {
    const divisionMapping: Record<string, Division> = {
      'video': 'marketing',
      'content': 'marketing',
      'campaign': 'marketing',
      'blood': 'science',
      'analysis': 'science',
      'protocol': 'science',
      'rife': 'science',
      'legal': 'legal',
      'compliance': 'legal',
      'document': 'legal',
      'payment': 'financial',
      'crypto': 'financial',
      'billing': 'financial',
      'integration': 'engineering',
      'api': 'engineering',
      'platform': 'engineering',
      'support': 'support',
      'member': 'support',
      'onboarding': 'support'
    };

    // Find matching division
    let targetDivision: Division = suggestedDivision || 'executive';
    const taskLower = (taskType + ' ' + taskDetails).toLowerCase();

    for (const [keyword, division] of Object.entries(divisionMapping)) {
      if (taskLower.includes(keyword)) {
        targetDivision = division;
        break;
      }
    }

    const divisionInfo = AGENT_DIVISIONS[targetDivision];
    console.log(`[SENTINEL] Routing "${taskType}" to ${divisionInfo.name} (Lead: ${divisionInfo.lead})`);

    await this.notify({
      type: 'task_routed',
      title: `Task Routed: ${taskType}`,
      message: `Task "${taskDetails}" has been routed to ${divisionInfo.name} division. Lead agent ${divisionInfo.lead} will coordinate.`,
      agentId: divisionInfo.lead,
      division: targetDivision,
      priority: 2
    });

    return {
      division: targetDivision,
      lead: divisionInfo.lead,
      routed: true
    };
  }

  // Coordinate cross-division work
  async coordinateCrossDivision(
    fromDivision: Division,
    toDivision: Division,
    taskId: string,
    requirement: string
  ): Promise<string> {
    const coordId = `coord_${Date.now()}`;
    const fromInfo = AGENT_DIVISIONS[fromDivision];
    const toInfo = AGENT_DIVISIONS[toDivision];

    this.activeCoordinations.set(coordId, {
      fromDivision,
      toDivision,
      taskId,
      status: 'pending',
      createdAt: new Date()
    });

    console.log(`[SENTINEL] Cross-division coordination: ${fromInfo.name} → ${toInfo.name}`);
    console.log(`[SENTINEL] Requirement: ${requirement}`);

    await this.notify({
      type: 'cross_division_coordination',
      title: `${fromInfo.lead} → ${toInfo.lead}: Coordination Request`,
      message: `${fromInfo.name} division requires support from ${toInfo.name}: ${requirement}`,
      agentId: fromInfo.lead,
      division: fromDivision,
      taskId,
      priority: 2
    });

    return coordId;
  }

  // Get division status
  getDivisionInfo(division: Division) {
    return AGENT_DIVISIONS[division];
  }

  // List all agents across divisions
  getAllAgents(): Array<{ agent: string; division: Division; isLead: boolean }> {
    const agents: Array<{ agent: string; division: Division; isLead: boolean }> = [];

    for (const [division, info] of Object.entries(AGENT_DIVISIONS)) {
      for (const agent of info.agents) {
        agents.push({
          agent,
          division: division as Division,
          isLead: agent === info.lead
        });
      }
    }

    return agents;
  }
  async notify(notification: InsertSentinelNotification): Promise<SentinelNotification> {
    if (process.env.SENTINEL_ALERTS_DISABLED === "true") {
      console.log(`[SENTINEL] suppressed (alerts disabled): ${notification.type}: ${notification.title}`);
      return { id: "suppressed", createdAt: new Date(), isRead: true, ...notification } as unknown as SentinelNotification;
    }
    const [created] = await db.insert(sentinelNotifications).values(notification).returning();
    console.log(`[SENTINEL] ${notification.type}: ${notification.title}`);
    return created;
  }

  // Raise an operator alert when a Marketing visual pipeline (PIXEL image /
  // Veo video) renders on a model that is NOT the expected primary — i.e. a
  // *runtime* fallback to an older candidate (e.g. Nano Banana / gemini-3-pro-
  // image) or an env override (GEMINI_IMAGEN_MODEL / GEMINI_VIDEO_MODEL) pinned
  // to an unexpected slug. CI tests catch a reverted constant; this catches the
  // silent runtime drift operators would otherwise never see.
  //
  // Deduped by (pipeline, actual model) within a 1h window so a degraded
  // primary doesn't fire one alert per generation.
  async notifyMarketingModelFallback(params: {
    pipeline: string;            // human label e.g. 'PIXEL image generation'
    agentId: string;             // 'PIXEL' | 'PRISM'
    expectedModel: string;       // the configured primary slug
    actualModel: string;         // the slug that actually rendered
    envOverride?: string | null; // e.g. 'GEMINI_IMAGEN_MODEL=nano-banana-pro-preview'
  }): Promise<void> {
    const title = `Marketing visual fell back to an unexpected model: ${params.agentId}`;
    const overrideLine = params.envOverride
      ? ` Env override in effect: ${params.envOverride}.`
      : ' No env override set — this is a runtime candidate fallback.';
    const message =
      `${params.pipeline} rendered on "${params.actualModel}" but the expected ` +
      `primary is "${params.expectedModel}".${overrideLine} ` +
      `Operators should verify the intended model and clear any stale override.`;

    // Dedup: identical title+message within the last hour is suppressed so a
    // persistently degraded primary doesn't spam the alert feed.
    try {
      const recent: any = await db.execute(sql`
        SELECT id FROM sentinel_notifications
        WHERE type = 'model_fallback'
          AND title = ${title}
          AND message = ${message}
          AND created_at > NOW() - INTERVAL '1 hour'
        LIMIT 1
      `);
      const hasRecent = (recent?.rows?.length ?? recent?.length ?? 0) > 0;
      if (hasRecent) {
        console.log('[SENTINEL] Suppressed duplicate model-fallback alert (identical in last 1h)');
        return;
      }
    } catch (err: any) {
      console.warn('[SENTINEL] Model-fallback dedupe check failed, falling through:', err?.message ?? err);
    }

    await this.notify({
      type: 'model_fallback',
      title,
      message,
      agentId: params.agentId,
      division: 'marketing',
      priority: 1,
    });
  }

  // Raise an operator alert when the live database is missing one or more enum
  // *types* that the app schema declares — i.e. an entire data category the DB
  // cannot store. The boot-time enum sync (`ensureEnumValues`) only adds missing
  // values to existing types; a wholly missing type signals a real migration is
  // required and would otherwise stay invisible until an INSERT crashes in
  // production with `type "<name>" does not exist`.
  //
  // Deduped by message body within a 6h window so repeated boots (and the dual
  // api-server instances) don't spam the alert feed while the gap persists.
  async notifyMissingDataCategories(
    missing: { name: string; createTypeSql: string }[],
  ): Promise<void> {
    if (missing.length === 0) return;

    const count = missing.length;
    const noun = count === 1 ? 'category' : 'categories';
    const title = `Database missing ${count} data ${noun} (enum type${count === 1 ? '' : 's'})`;
    const body = missing
      .map((t) => `• ${t.name}\n  Run: ${t.createTypeSql}`)
      .join('\n');
    const message =
      `The live database is missing the following enum type${count === 1 ? '' : 's'} declared in the app schema. ` +
      `Inserts into the affected data ${noun} will fail until a migration creates ${count === 1 ? 'it' : 'them'}:\n\n${body}`;

    try {
      const recent: any = await db.execute(sql`
        SELECT id FROM sentinel_notifications
        WHERE type = 'system_alert'
          AND title = ${title}
          AND message = ${message}
          AND created_at > NOW() - INTERVAL '6 hours'
        LIMIT 1
      `);
      const hasRecent = (recent?.rows?.length ?? recent?.length ?? 0) > 0;
      if (hasRecent) {
        console.log('[SENTINEL] Suppressed duplicate missing-data-category alert (identical in last 6h)');
        return;
      }
    } catch (err: any) {
      console.warn('[SENTINEL] Missing-data-category dedupe check failed, falling through:', err?.message ?? err);
    }

    await this.notify({
      type: 'system_alert',
      title,
      message,
      agentId: 'SENTINEL',
      division: 'engineering',
      priority: 3,
    });
  }

  // Record a distinct operator alert when the guarded self-heal routine
  // auto-provisions (CREATE TYPE) one or more missing enum *types* — i.e. the
  // database closed the data-category gap itself instead of just warning.
  // Unlike `notifyMissingDataCategories` (which says "a migration is still
  // required"), this confirms exactly which categories were created and the SQL
  // that ran, so operators can see what self-healed at boot.
  //
  // Deduped by message body within a 6h window so repeated boots (and the dual
  // api-server instances) don't spam the feed once the gap is already closed.
  async notifyProvisionedDataCategories(
    provisioned: { name: string; createTypeSql: string }[],
  ): Promise<void> {
    if (provisioned.length === 0) return;

    const count = provisioned.length;
    const noun = count === 1 ? 'category' : 'categories';
    const title = `Database auto-provisioned ${count} data ${noun} (enum type${count === 1 ? '' : 's'})`;
    const body = provisioned
      .map((t) => `• ${t.name}\n  Ran: ${t.createTypeSql}`)
      .join('\n');
    const message =
      `The self-heal routine automatically created the following additive enum type${count === 1 ? '' : 's'} ` +
      `that the live database was missing. Inserts into the affected data ${noun} now succeed without a manual migration:\n\n${body}`;

    try {
      const recent: any = await db.execute(sql`
        SELECT id FROM sentinel_notifications
        WHERE type = 'system_alert'
          AND title = ${title}
          AND message = ${message}
          AND created_at > NOW() - INTERVAL '6 hours'
        LIMIT 1
      `);
      const hasRecent = (recent?.rows?.length ?? recent?.length ?? 0) > 0;
      if (hasRecent) {
        console.log('[SENTINEL] Suppressed duplicate auto-provisioned-data-category alert (identical in last 6h)');
        return;
      }
    } catch (err: any) {
      console.warn('[SENTINEL] Auto-provisioned-data-category dedupe check failed, falling through:', err?.message ?? err);
    }

    await this.notify({
      type: 'system_alert',
      title,
      message,
      agentId: 'SENTINEL',
      division: 'engineering',
      priority: 2,
    });
  }

  // Raise an operator alert when the live database is missing one or more whole
  // *tables* that the app schema declares — i.e. an entire data store the DB
  // cannot read or write. The boot-time schema-drift guard logs these table
  // gaps loudly, but (unlike the missing-enum-type path) did not persist an
  // operator-facing alert. In production nobody runs the drift test, so a
  // wholly missing table stays invisible until a SELECT/INSERT crashes with
  // `relation "<name>" does not exist`. Surface it here as a durable alert.
  //
  // Deduped by message body within a 6h window so repeated boots (and the dual
  // api-server instances) don't spam the alert feed while the gap persists.
  async notifyMissingDataTables(missingTables: string[]): Promise<void> {
    if (missingTables.length === 0) return;

    const count = missingTables.length;
    const noun = count === 1 ? 'table' : 'tables';
    const title = `Database missing ${count} data ${noun}`;
    const body = missingTables.map((t) => `• ${t}`).join('\n');
    const message =
      `The live database is missing the following ${noun} declared in the app schema. ` +
      `Every query or insert into ${count === 1 ? 'this table' : 'these tables'} will fail with ` +
      `\`relation "<name>" does not exist\` until a migration creates ${count === 1 ? 'it' : 'them'} ` +
      `(\`db:push\` or a surgical \`CREATE TABLE IF NOT EXISTS\`):\n\n${body}`;

    try {
      const recent: any = await db.execute(sql`
        SELECT id FROM sentinel_notifications
        WHERE type = 'system_alert'
          AND title = ${title}
          AND message = ${message}
          AND created_at > NOW() - INTERVAL '6 hours'
        LIMIT 1
      `);
      const hasRecent = (recent?.rows?.length ?? recent?.length ?? 0) > 0;
      if (hasRecent) {
        console.log('[SENTINEL] Suppressed duplicate missing-data-table alert (identical in last 6h)');
        return;
      }
    } catch (err: any) {
      console.warn('[SENTINEL] Missing-data-table dedupe check failed, falling through:', err?.message ?? err);
    }

    await this.notify({
      type: 'system_alert',
      title,
      message,
      agentId: 'SENTINEL',
      division: 'engineering',
      priority: 3,
    });
  }

  async notifyTaskCompleted(agentId: string, division: string, taskTitle: string, outputUrl: string, taskId: string): Promise<void> {
    await this.notify({
      type: 'task_completed',
      title: `${agentId} completed: ${taskTitle}`,
      message: `The ${agentId} agent in ${division} division has completed their task. Output is available in Google Drive.`,
      agentId,
      division,
      taskId,
      outputUrl,
      priority: 1,
    });
  }

  async notifyResearchUpdate(agentId: string, title: string, message: string, outputUrl?: string): Promise<void> {
    await this.notify({
      type: 'research_update',
      title,
      message,
      agentId,
      division: 'science',
      outputUrl,
      priority: 2,
    });
    try {
      const admins = await db.select({ userId: memberProfiles.userId }).from(memberProfiles).where(eq(memberProfiles.role, 'admin'));
      await Promise.all(admins.map((a: { userId: string }) => notificationService.createForUser(a.userId, 'research_update', title, message, outputUrl ? { url: outputUrl, agentId } : { agentId }).catch(() => {})));
    } catch {}
  }

  async notifyModuleUpdate(moduleName: string, updateType: string): Promise<void> {
    await this.notify({
      type: 'module_update',
      title: `Module Update: ${moduleName}`,
      message: `${updateType} has been applied to the ${moduleName} module.`,
      priority: 1,
    });
  }

  async notifyTrainingUpdate(trackName: string, description: string): Promise<void> {
    await this.notify({
      type: 'training_update',
      title: `Training Update: ${trackName}`,
      message: description,
      priority: 1,
    });
  }

  async notifyRifeUpdate(frequencySet: string, description: string): Promise<void> {
    await this.notify({
      type: 'rife_update',
      title: `Rife Frequency Update: ${frequencySet}`,
      message: description,
      division: 'science',
      priority: 2,
    });
  }

  async notifyBloodAnalysis(patientId: string, analysisResult: string, outputUrl?: string): Promise<void> {
    await this.notify({
      type: 'blood_analysis',
      title: `Blood Analysis Complete`,
      message: analysisResult,
      division: 'science',
      outputUrl,
      priority: 2,
    });
  }

  async notifyProductUpdate(productName: string, updateType: string): Promise<void> {
    await this.notify({
      type: 'product_update',
      title: `Product Update: ${productName}`,
      message: `${updateType} for ${productName}.`,
      priority: 1,
    });
  }

  async notifyCrossDivisionRequest(fromAgent: string, fromDivision: string, toAgent: string, toDivision: string, request: string): Promise<void> {
    await this.notify({
      type: 'cross_division_request',
      title: `${fromAgent} → ${toAgent}: Asset Request`,
      message: `${fromAgent} (${fromDivision}) has requested ${request} from ${toAgent} (${toDivision}).`,
      agentId: fromAgent,
      division: fromDivision,
      priority: 2,
    });
  }

  async getNotifications(limit: number = 50): Promise<SentinelNotification[]> {
    return db.select().from(sentinelNotifications)
      .orderBy(desc(sentinelNotifications.createdAt))
      .limit(limit);
  }

  async getUnreadNotifications(): Promise<SentinelNotification[]> {
    return db.select().from(sentinelNotifications)
      .where(eq(sentinelNotifications.isRead, false))
      .orderBy(desc(sentinelNotifications.createdAt));
  }

  async markAsRead(id: string): Promise<void> {
    await db.update(sentinelNotifications).set({ isRead: true }).where(eq(sentinelNotifications.id, id));
  }

  async markAllAsRead(): Promise<void> {
    await db.update(sentinelNotifications).set({ isRead: true }).where(eq(sentinelNotifications.isRead, false));
  }

  async getUnreadCount(): Promise<number> {
    const unread = await this.getUnreadNotifications();
    return unread.length;
  }
}

export const sentinel = new SentinelService();
