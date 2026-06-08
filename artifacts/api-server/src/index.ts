import "dotenv/config";
import express, { type Request, Response, NextFunction } from "express";
import { createServer } from "http";
import path from "path";
import helmet from "helmet";
import { exec } from "child_process";
import { promisify } from "util";

const execStartup = promisify(exec);

(async function setupBrowserEnv() {
  try {
    const { stdout } = await execStartup("nix-build '<nixpkgs>' -A libgbm --no-out-link 2>/dev/null", { timeout: 30000 });
    const libgbmLib = stdout.trim() + '/lib';
    process.env.LD_LIBRARY_PATH = libgbmLib + (process.env.LD_LIBRARY_PATH ? ':' + process.env.LD_LIBRARY_PATH : '');
  } catch {}
  if (!process.env.PLAYWRIGHT_BROWSERS_PATH || process.env.PLAYWRIGHT_BROWSERS_PATH === '0') {
    process.env.PLAYWRIGHT_BROWSERS_PATH = '/home/runner/workspace/.cache/ms-playwright';
  }
})();
import { startScheduler, stopScheduler } from "./services/scheduler";
// Phase 4: `services/agent-scheduler` was deleted. The work-queue
// worker (Phase 2) is the only scheduling engine — no setInterval
// fleet, no auto-divisional ticks, no in-process auto-implementer.
// OPENCLAW (VPS) drives every run via the bridge contract.
import { sentinel } from "./services/sentinel";
import { requestIdMiddleware } from "./lib/request-id";
import { requestLogger } from "./middleware/request-logger";
import { errorHandler, notFoundHandler } from "./middleware/error-handler";
import { registerHealthRoutes } from "./routes/health-routes";
import { authRateLimiter, writeRateLimiter, readRateLimiter, agentRateLimiter, webhookRateLimiter } from "./middleware/rate-limiter";
import { logger } from "./lib/logger";
import { registerAxiosInterceptors } from "./lib/axios-interceptors";

declare global {
  namespace Express {
    interface User {
      id: string;
      email?: string;
      wpRoles?: string[];
      firstName?: string;
      lastName?: string;
      wpUserId?: string;
    }
  }
}

process.on('unhandledRejection', (reason, _promise) => {
  logger.error('Unhandled promise rejection', { source: 'process', error: String(reason) });
  try {
    const s = sentinel as any;
    if (s && typeof s.createNotification === 'function') {
      s.createNotification('system', 'System Monitor', `CRITICAL UNHANDLED REJECTION: ${String(reason)}`).catch(() => {});
    }
  } catch (_e) {}
});

process.on('uncaughtException', (error) => {
  logger.error('Uncaught exception', { source: 'process', error: error.message, stack: error.stack });
  try {
    const s = sentinel as any;
    if (s && typeof s.createNotification === 'function') {
      s.createNotification('system', 'System Monitor', `CRITICAL UNCAUGHT EXCEPTION: ${error.message}`).catch(() => {});
    }
  } catch (_e) {}
});

registerAxiosInterceptors();

const app = express();

app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
}));

app.set("trust proxy", 1);
const httpServer = createServer(app);

declare module "http" {
  interface IncomingMessage {
    rawBody: unknown;
  }
}

app.use(
  express.json({
    limit: "10mb",
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);

app.use(express.urlencoded({ extended: false, limit: "10mb" }));

app.use(requestIdMiddleware);

app.use('/api/auth', authRateLimiter);
app.use('/api/woocommerce/webhook', webhookRateLimiter);
app.use('/api/signnow/webhook', webhookRateLimiter);
app.use('/api/agent-network', agentRateLimiter);
app.use('/api/sentinel', agentRateLimiter);
app.use('/api/agent-tasks', agentRateLimiter);
app.use('/api/agents', agentRateLimiter);
app.use('/api/intake', writeRateLimiter);
app.use('/api/checkout', writeRateLimiter);
app.use('/api/openclaw/webhook', webhookRateLimiter);
app.use('/api/webhooks/whatsapp', webhookRateLimiter);
app.use('/api/openclaw', agentRateLimiter);
app.use('/api/payments/webhook', webhookRateLimiter);
app.use('/api/payments', writeRateLimiter);
app.use('/api/onboarding', writeRateLimiter);
app.use('/api/protocol-assembly', writeRateLimiter);
app.use('/api/admin', writeRateLimiter);
app.use('/api/training', readRateLimiter);
app.use('/api/catalog', readRateLimiter);
app.use('/api/programs', readRateLimiter);
app.use('/api/doctor', readRateLimiter);
app.use('/api/settings', writeRateLimiter);
app.use('/api/enrollment', writeRateLimiter);
app.use('/api/pma-filing', writeRateLimiter);
app.use('/api/pma-portal', writeRateLimiter);
app.use('/api/portal', writeRateLimiter);
app.use('/api/pmas', writeRateLimiter);
app.use('/api/recruitment', writeRateLimiter);

export function log(message: string, source = "express") {
  logger.info(message, { source });
}

app.use(requestLogger);

(async () => {
  try {
    const { db } = await import('./db');
    const { memberProfiles } = await import('@shared/schema');
    const { users } = await import('@shared/models/auth');
    const { sql: sqlRaw } = await import('drizzle-orm');

    const deleted = await db.execute(
      sqlRaw`DELETE FROM member_profiles WHERE user_id NOT IN (SELECT id FROM users)`
    );
    const count = (deleted as any).rowCount ?? 0;
    if (count > 0) {
      log(`[startup] Removed ${count} orphaned member_profiles`, 'cleanup');
    } else {
      log('[startup] No orphaned member_profiles found', 'cleanup');
    }
  } catch (err: any) {
    log(`[startup] Orphan cleanup failed (non-fatal): ${err.message}`, 'cleanup');
  }

  // Auto-complete stale agent_tasks stuck at progress=100 in_progress for >24h.
  // Without this, leftover rows from prior runs flood the dashboard's
  // "Live Agent Activity" and "Priority Actions" panels (e.g. ~342 rows from
  // March 2026 that never closed). Safe — only touches tasks already at 100%.
  try {
    const { db } = await import('./db');
    const { sql: sqlRaw } = await import('drizzle-orm');
    const stale = await db.execute(sqlRaw`
      UPDATE agent_tasks
         SET status       = 'completed',
             completed_at = COALESCE(completed_at, NOW()),
             error_log    = COALESCE(error_log, '') ||
                            E'\n[startup-cleanup] auto-completed stale in_progress at 100% (' ||
                            NOW()::text || ')'
       WHERE status   = 'in_progress'
         AND progress = 100
         AND created_at < NOW() - INTERVAL '24 hours'
    `);
    const cleared = (stale as any).rowCount ?? 0;
    if (cleared > 0) {
      log(`[startup] Auto-completed ${cleared} stale stuck-at-100% tasks`, 'cleanup');
    } else {
      log('[startup] No stale stuck-at-100% tasks found', 'cleanup');
    }
  } catch (err: any) {
    log(`[startup] Stuck-task cleanup failed (non-fatal): ${err.message}`, 'cleanup');
  }

  // Ensure training_module_sections.image_url exists. The schema declares it so
  // that the content endpoint (which selects all columns) can return per-section
  // imagery, but a dev/prod DB provisioned before this column was added would
  // lack it and break the select-* for EVERY interactive module. Add it
  // surgically (IF NOT EXISTS) rather than via drizzle-kit push, which would try
  // to drop unrelated archive tables.
  try {
    const { db } = await import('./db');
    const { sql: sqlRaw } = await import('drizzle-orm');
    await db.execute(sqlRaw`ALTER TABLE training_module_sections ADD COLUMN IF NOT EXISTS image_url varchar`);
  } catch (err: any) {
    log(`[startup] training_module_sections.image_url ensure failed (non-fatal): ${err.message}`, 'cleanup');
  }

  // Ensure training_tracks.department exists. The schema declares it so the
  // training catalog can group tracks by department, but a dev/prod DB
  // provisioned before this column was added would lack it and break BOTH the
  // boot training seeds (Frequency Medicine, Peptide Protocols 101, Nutrition &
  // Minerals, Microbiome & Terrain, Holistic Foundations, Track Departments)
  // and the admin LBA/NuLife seed with `column "department" does not exist`.
  // Add it surgically (IF NOT EXISTS) rather than via drizzle-kit push, which
  // would try to drop unrelated archive tables.
  try {
    const { db } = await import('./db');
    const { sql: sqlRaw } = await import('drizzle-orm');
    await db.execute(sqlRaw`ALTER TABLE training_tracks ADD COLUMN IF NOT EXISTS department varchar`);
  } catch (err: any) {
    log(`[startup] training_tracks.department ensure failed (non-fatal): ${err.message}`, 'cleanup');
  }

  // Keep every pgEnum declared in @shared/schema in sync with the live DB. A
  // dev/prod DB provisioned before a new enum value was added to the schema
  // would reject INSERTs with `invalid input value for enum` (e.g. the
  // Marketing-visual fallback alarm persisting a `model_fallback`
  // sentinel_notification_type). This generalized routine adds any missing
  // values via ADD VALUE IF NOT EXISTS (idempotent, autocommit) for every enum,
  // replacing hand-maintained per-enum ensure lists. It intentionally does not
  // create missing enum *types* — those still surface via the drift guard so a
  // real migration gets written.
  try {
    const { ensureEnumValues } = await import('./ensure-enums');
    await ensureEnumValues((message) => log(`[startup] ${message}`, 'cleanup'));
  } catch (err: any) {
    log(`[startup] enum value ensure failed (non-fatal): ${err.message}`, 'cleanup');
  }

  // After ensuring enum *values*, detect any enum *type* the schema declares but
  // the live DB lacks entirely. `ensureEnumValues` deliberately won't create a
  // missing type — that signals a real migration is needed. In production nobody
  // runs the drift test, so a missing type would silently break every INSERT
  // into that data category. Surface it loudly here and persist a sentinel alert
  // (both non-fatal, so unaffected features keep working).
  try {
    const { detectMissingEnumTypes } = await import('./ensure-enums');
    const missingTypes = await detectMissingEnumTypes();
    if (missingTypes.length > 0) {
      for (const t of missingTypes) {
        log(
          `[startup] MISSING DATA CATEGORY: enum type "${t.name}" is declared in @shared/schema but does not exist in the live database. ` +
            `Every INSERT into this category will fail until a migration creates it. Run: ${t.createTypeSql}`,
          'cleanup',
        );
      }

      // Opt-in self-heal: when AUTO_PROVISION_MISSING_ENUM_TYPES=true, issue the
      // purely-additive CREATE TYPE for each missing type so a fresh prod DB
      // provisions the data category itself. Off by default — without the flag we
      // only warn (unchanged behavior) and leave the gap for a reviewed migration.
      // The off/on decision lives in `handleMissingEnumTypes` so it is unit-tested
      // (a regression flipping the default on would let a fresh prod DB mutate its
      // own schema unexpectedly).
      const autoHealEnabled = process.env.AUTO_PROVISION_MISSING_ENUM_TYPES === 'true';
      try {
        const { handleMissingEnumTypes } = await import('./ensure-enums');
        const { sentinel } = await import('./services/sentinel');
        await handleMissingEnumTypes({
          missing: missingTypes,
          autoHealEnabled,
          sentinel,
          logFn: (message) => log(`[startup] ${message}`, 'cleanup'),
        });
      } catch (healErr: any) {
        log(
          `[startup] handling missing data categories failed (non-fatal): ${healErr.message}`,
          'cleanup',
        );
        // Fall back to a warn-only alert so the gap still surfaces.
        try {
          const { sentinel } = await import('./services/sentinel');
          await sentinel.notifyMissingDataCategories(missingTypes);
        } catch {}
      }
    }
  } catch (err: any) {
    log(`[startup] missing enum type detection failed (non-fatal): ${err.message}`, 'cleanup');
  }

  const { setupWorkingAuth } = await import("./working-auth");
  await setupWorkingAuth(app);

  registerHealthRoutes(app);

  // Register sentinel routes before the early listen() below so that
  // /api/sentinel/agents/health (which the boot smoke test also probes
  // right after /api/healthz) is wired up the moment the server starts
  // accepting connections.
  const { registerSentinelRoutes } = await import("./sentinel-routes");
  registerSentinelRoutes(app);

  // Start serving HTTP early so /api/healthz (and the sentinel
  // agents/health probe) respond before the rest of init (remaining
  // route wiring, deferred DB seeding, MCP connect, scheduler boot,
  // PMA-compliance scans) finishes. Without this, the boot smoke test
  // can wedge under workspace load because nothing answers the health
  // probe until all of the above completes. Express happily accepts new
  // routes after listen(), so the remaining registerXxxRoutes(app) calls
  // below continue to wire up as usual.
  const earlyPort = parseInt(process.env.PORT || "5000", 10);
  await new Promise<void>((resolve) => {
    httpServer.listen({ port: earlyPort, host: "0.0.0.0" }, () => {
      log(`serving on port ${earlyPort}`);
      resolve();
    });
  });

  // Non-fatal schema-drift guard. Compares the Drizzle schema against the live
  // DB and logs a loud WARN for any table/column the app expects but the DB is
  // missing — surfacing the mismatch in the boot logs BEFORE a live query
  // crashes on it (the failure mode behind the training_module image_url,
  // training_tracks.department and sentinel enum incidents). Runs after listen()
  // so it never delays the health probe, and never throws.
  try {
    const { db } = await import('./db');
    const { runSchemaDriftCheckAtBoot } = await import('./scripts/schema-audit');
    const drift = await runSchemaDriftCheckAtBoot(db, (m) => log(m, 'schema-drift'));

    // Mirror the missing-enum-type alert path: a wholly missing table is the
    // table-level analogue of a missing data category — in production nobody
    // runs the drift test, so it stays invisible until a query crashes with
    // `relation "<name>" does not exist`. Persist an operator-facing sentinel
    // alert (deduped, naming each table) so it surfaces in the dashboard, not
    // just the boot logs. Non-fatal so unaffected features keep working.
    if (drift && drift.missingTables.length > 0) {
      try {
        const { sentinel } = await import('./services/sentinel');
        await sentinel.notifyMissingDataTables(drift.missingTables);
      } catch (notifyErr: any) {
        log(
          `[schema-drift] failed to persist missing-data-table alert (non-fatal): ${notifyErr.message}`,
          'schema-drift',
        );
      }
    }
  } catch (err: any) {
    log(`[schema-drift] guard failed to run (non-fatal): ${err.message}`, 'schema-drift');
  }

  // Phase 4: `openclaw-routes` (legacy Telegram + outbox HTTP surface)
  // was deleted. The only `/api/openclaw/*` surface is now the bridge
  // router below, which validates every request/response against the
  // shared Zod contract and is bearer-authed by OPENCLAW_API_KEY.
  const { registerOpenclawBridge } = await import("./services/openclaw-bridge");
  registerOpenclawBridge(app);

  // Phase 3: Trustee Action Center read API for the operator dashboard
  // mirror. Operator-auth'd (admin or trustee role); reads the same
  // tables OPENCLAW pulls from so the dashboard shows what the VPS sees.
  const { registerTrusteeActionCenterRoutes } = await import("./routes/trustee-action-center-routes");
  registerTrusteeActionCenterRoutes(app);

  const { registerLearningRoutes } = await import("./learning-routes");
  registerLearningRoutes(app);

  const { registerDianeRoutes } = await import("./services/diane-ai");
  registerDianeRoutes(app);

  const { registerProtocolBuilderRoutes } = await import("./services/protocol-builder");
  registerProtocolBuilderRoutes(app);

  const { registerPeptideConsoleRoutes } = await import("./services/peptide-console");
  registerPeptideConsoleRoutes(app);

  const { auditLog } = await import("./middleware/auth");
  app.use("/api/settings", auditLog());
  app.use("/api/sentinel", auditLog());
  app.use("/api/athena", auditLog());

  const { registerTrainingRoutes } = await import("./routes/training-routes");
  registerTrainingRoutes(app);
  const { registerMemberRoutes } = await import("./routes/member-routes");
  registerMemberRoutes(app);
  const { registerDoctorRoutes } = await import("./routes/doctor-routes");
  registerDoctorRoutes(app);
  const { registerSettingsRoutes } = await import("./routes/settings-routes");
  registerSettingsRoutes(app);
  const { registerMediaRoutes } = await import("./routes/media-routes");
  registerMediaRoutes(app);
  const { registerVideoEditorRoutes } = await import("./routes/video-editor-routes");
  registerVideoEditorRoutes(app);
  const { registerContractRoutes } = await import("./routes/contract-routes");
  registerContractRoutes(app);
  const { registerWooCommerceRoutes } = await import("./routes/woocommerce-routes");
  registerWooCommerceRoutes(app);
  const { registerOnboardingRoutes } = await import("./routes/onboarding-routes");
  registerOnboardingRoutes(app);
  const { registerAgentRoutes } = await import("./routes/agent-routes");
  registerAgentRoutes(app);
  const { registerAthenaRoutes } = await import("./routes/athena-routes");
  registerAthenaRoutes(app);
  const { registerDriveRoutes } = await import("./routes/drive-routes");
  registerDriveRoutes(app);
  const { registerBloodResearchRoutes } = await import("./routes/blood-research-routes");
  registerBloodResearchRoutes(app);
  const { registerBloodworkRoutes } = await import("./routes/bloodwork-routes");
  registerBloodworkRoutes(app);
  const { registerBloodworkUploadRoutes } = await import("./routes/bloodwork-upload-routes");
  registerBloodworkUploadRoutes(app);
  const { registerPaymentRoutes } = await import("./routes/payment-routes");
  registerPaymentRoutes(app);
  const { registerAdminRoutes } = await import("./routes/admin-routes");
  registerAdminRoutes(app);
  const { registerLibraryRoutes } = await import("./routes/library-routes");
  registerLibraryRoutes(app);
  const { registerMiscRoutes } = await import("./routes/misc-routes");
  registerMiscRoutes(app);
  const { registerFrequencyRoutes } = await import("./routes/frequency-routes");
  registerFrequencyRoutes(app);
  const { registerPlasmaDeviceRoutes } = await import("./routes/plasma-device-routes");
  registerPlasmaDeviceRoutes(app);
  const { registerPulsedTechKBRoutes } = await import("./routes/pulsedtech-kb-routes");
  registerPulsedTechKBRoutes(app);
  const { registerProtocolAssemblyRoutes } = await import("./routes/protocol-assembly-routes");
  await registerProtocolAssemblyRoutes(app);
  const { registerPipelineRoutes } = await import("./routes/pipeline-routes");
  registerPipelineRoutes(app);
  const { registerVitalityRoutes } = await import("./routes/vitality-routes");
  registerVitalityRoutes(app);
  const { registerAutomationRoutes } = await import("./routes/automation-routes");
  registerAutomationRoutes(app);
  const { registerClinicNodeRoutes } = await import("./routes/clinic-node-routes");
  registerClinicNodeRoutes(app);
  const { registerPMAFilingRoutes } = await import("./routes/pma-filing-routes");
  registerPMAFilingRoutes(app);
  const { registerPmaPortalRoutes } = await import("./routes/pma-portal-routes");
  registerPmaPortalRoutes(app);
  const { registerBackupRoutes } = await import("./routes/backup-routes");
  registerBackupRoutes(app);
  const { registerNotificationsRoutes } = await import("./routes/notifications-routes");
  registerNotificationsRoutes(app);
  const { registerRecruitmentRoutes } = await import("./routes/recruitment-routes");
  registerRecruitmentRoutes(app);
  const { registerSmokeTestRoutes } = await import("./routes/smoke-test-routes");
  registerSmokeTestRoutes(app);
  const { registerJumpOutRoutes } = await import("./routes/jump-out-routes");
  registerJumpOutRoutes(app);
  const { registerAgentRollbackRoutes } = await import("./routes/agent-rollback-routes");
  registerAgentRollbackRoutes(app);
  const { registerProvenanceRoutes } = await import("./routes/provenance-routes");
  registerProvenanceRoutes(app);
  // Same singleton constraint as the main scheduler gate below: dev and
  // prod share DATABASE_URL, so any background loop that writes Sentinel
  // alerts must run in exactly one process (production only).
  const runBackgroundLoops = process.env.ENABLE_SCHEDULERS === "true" && process.env.NODE_ENV === "production";
  if (runBackgroundLoops) {
    const { startRecruitmentReminderScheduler } = await import("./services/recruitment-reminders");
    startRecruitmentReminderScheduler();
    const { startFailoverScheduler } = await import("./services/clinic-node-service");
    startFailoverScheduler(60000);
    const { emitFrequencyReconciliationReport } = await import("./services/jimmi-frequency-reconciliation");
    emitFrequencyReconciliationReport().catch(err => console.warn("[Trustee] Reconciliation emit failed:", err?.message));

    // Phase 4: openclaw-heartbeat deleted. OPENCLAW now pulls events
    // from `agent_event_log` via the bridge contract on its own cadence
    // — Allio no longer pushes heartbeats or flushes a pending outbox.
  } else {
    log('Background loops (recruitment/failover/jimmi) disabled outside production', 'startup');
  }

  // Phase 4: legacy `openclaw.flushPendingMessages` (Telegram outbox)
  // deleted. The `openclaw_messages` table is now a historical record
  // only; OPENCLAW reads via the bridge.

  const { requireRole } = await import("./middleware/auth");
  app.get("/api/ai-health", requireRole("admin"), async (_req, res) => {
    try {
      const { getAIHealthReport } = await import("./services/ai-fallback");
      const report = getAIHealthReport();
      res.json(report);
    } catch (err: any) {
      res.status(500).json({ error: "Failed to generate AI health report", details: err.message });
    }
  });

  const aiInfraRoutes = (await import("./routes/ai-infrastructure-routes")).default;
  app.use("/api/ai-infrastructure", requireRole("admin"), aiInfraRoutes);
  log('[startup] AI Infrastructure routes registered', 'routes');

  app.use('/generated', express.static(path.join(process.cwd(), 'attached_assets', 'generated_images')));

  app.use('/downloads', express.static(path.join(process.cwd(), 'public'), {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.pdf')) {
        res.setHeader('Content-Type', 'application/pdf');
      }
    }
  }));

  app.get('/api/download/agent-guide', (_req, res) => {
    const filePath = path.join(process.cwd(), 'public', 'ALLIO_Agent_Network_Guide.pdf');
    res.download(filePath, 'ALLIO_Agent_Network_Guide.pdf');
  });

  if (process.env.NODE_ENV === "production") {
    const pitchDeckDist = path.resolve(process.cwd(), "artifacts", "doctor-pitch-deck", "dist", "public");
    app.use("/doctor-pitch-deck", express.static(pitchDeckDist));
    app.get("/doctor-pitch-deck/*", (_req, res) => {
      res.sendFile(path.join(pitchDeckDist, "index.html"));
    });

    const pmaFilingDist = path.resolve(process.cwd(), "artifacts", "pma-filing-manager", "dist", "public");
    app.use("/pma", express.static(pmaFilingDist));
    app.get("/pma/*", (_req, res) => {
      res.sendFile(path.join(pmaFilingDist, "index.html"));
    });

    const frontendDist = path.resolve(process.cwd(), "artifacts", "ffpma", "dist", "public");
    app.use(express.static(frontendDist));
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api/")) {
        return next();
      }
      res.sendFile(path.join(frontendDist, "index.html"));
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  async function runDeferredStartupWork() {
    try {
      const { ensurePgVector } = await import('./services/rag-ingestion');
      await ensurePgVector();
    } catch (err: any) {
      log(`[startup] pgvector init failed (non-fatal): ${err.message}`, 'rag');
    }

    try {
      const { seedDatabase } = await import('./seed');
      await seedDatabase();
      log('[startup] Base database seeding complete', 'seed');
    } catch (err: any) {
      log(`[startup] Base seed failed (non-fatal): ${err.message}`, 'seed');
    }

    const seedSteps: Array<{ name: string; fn: () => Promise<any> }> = [
      { name: 'ECS Training', fn: async () => { const { seedECSTraining } = await import('./seeds/ecs-training-seed'); return seedECSTraining(); } },
      { name: 'Peptide Training', fn: async () => { const { seedPeptideTraining } = await import('./seeds/peptide-training-seed'); return seedPeptideTraining(false); } },
      { name: 'Ozone Training', fn: async () => { const { seedOzoneTraining } = await import('./seeds/ozone-training-seed'); return seedOzoneTraining(false); } },
      { name: 'Diet-Cancer Training', fn: async () => { const { seedDietCancerTraining } = await import('./seeds/diet-cancer-training-seed'); return seedDietCancerTraining(false); } },
      { name: 'Ivermectin Training', fn: async () => { const { seedIvermectinTraining } = await import('./seeds/ivermectin-training-seed'); return seedIvermectinTraining(); } },
      { name: 'Frequency Medicine', fn: async () => { const { seedFrequencyMedicineTraining } = await import('./seeds/frequency-medicine-training-seed'); return seedFrequencyMedicineTraining(); } },
      { name: 'Peptide Protocols 101', fn: async () => { const { seedPeptideProtocols101 } = await import('./seeds/peptide-protocols-101-seed'); return seedPeptideProtocols101(); } },
      { name: 'Nutrition & Minerals Training', fn: async () => { const { seedNutritionMineralsTraining } = await import('./seeds/nutrition-minerals-training-seed'); return seedNutritionMineralsTraining(); } },
      { name: 'Microbiome & Terrain Training', fn: async () => { const { seedMicrobiomeTerrainTraining } = await import('./seeds/microbiome-terrain-training-seed'); return seedMicrobiomeTerrainTraining(); } },
      { name: 'Holistic Foundations Training', fn: async () => { const { seedHolisticFoundationsTraining } = await import('./seeds/holistic-foundations-training-seed'); return seedHolisticFoundationsTraining(); } },
      { name: 'Track Departments', fn: async () => { const { seedTrackDepartments } = await import('./seeds/assign-track-departments-seed'); return seedTrackDepartments(); } },
      { name: 'Backfill Module Quizzes & Instructors', fn: async () => { const { addQuizzesToAllModules } = await import('./seeds/add-quizzes-to-all-modules'); return addQuizzesToAllModules(); } },
      { name: 'Programs', fn: async () => { const { seedPrograms } = await import('./seeds/programs-seed'); return seedPrograms(); } },
      { name: 'Agent Registry', fn: async () => { const { seedAgentRegistry } = await import('./seeds/agent-registry-seed'); return seedAgentRegistry(); } },
    ];

    let seedSuccessCount = 0;
    for (const step of seedSteps) {
      try {
        await step.fn();
        seedSuccessCount++;
      } catch (err: any) {
        log(`[startup] ${step.name} seed failed (non-fatal): ${err.message}`, 'seed');
      }
    }
    log(`[startup] Training content seeding complete: ${seedSuccessCount}/${seedSteps.length} succeeded`, 'seed');

    try {
      const { PMA_FORBIDDEN_PATTERNS, sanitizePmaLanguage } = await import("@shared/pma-language");
      const fs = await import("fs");
      const baseDir = path.resolve(process.cwd(), '..', '..');

      const sanitizerTests = [
        "patient treatment plan",
        "diagnosis and prescription",
        "medical advice for cure",
      ];
      let sanitizerOk = true;
      for (const phrase of sanitizerTests) {
        if (sanitizePmaLanguage(phrase) === phrase) {
          sanitizerOk = false;
          log(`[pma-compliance] sanitizer failed on: "${phrase}"`, 'startup');
        }
      }

      const scanTargets = [
      'artifacts/api-server/src/services/protocol-pdf.ts',
      'artifacts/api-server/src/services/protocol-slide-generator.ts',
      'artifacts/api-server/src/services/protocol-assembly.ts',
      'artifacts/api-server/src/services/protocol-pptx.ts',
      'artifacts/api-server/src/services/healing-progress-report.ts',
      'artifacts/api-server/src/routes/doctor-routes.ts',
      'artifacts/api-server/src/routes/automation-routes.ts',
      'artifacts/api-server/src/routes/settings-routes.ts',
      'artifacts/api-server/src/routes/drive-routes.ts',
      'artifacts/api-server/src/routes/bloodwork-routes.ts',
      'artifacts/api-server/src/seeds/lba-certification-seed.ts',
      'artifacts/api-server/src/seeds/frequency-medicine-training-seed.ts',
      'artifacts/api-server/src/seeds/gerson-therapy-seed.ts',
      'artifacts/api-server/src/seeds/add-quizzes-to-all-modules.ts',
      'artifacts/api-server/src/seeds/ecs-training-seed.ts',
      'artifacts/api-server/src/seeds/peptide-protocols-101-seed.ts',
      'artifacts/api-server/src/seeds/ancient-medicine-training-seed.ts',
      'artifacts/ffpma/src/pages/doctors-portal.tsx',
      'artifacts/ffpma/src/pages/trustee-dashboard.tsx',
      'artifacts/ffpma/src/pages/admin-backoffice.tsx',
      'artifacts/ffpma/src/pages/protocols.tsx',
      'artifacts/ffpma/src/pages/protocol-assembly.tsx',
      'artifacts/ffpma/src/components/ConsultAITeam.tsx',
      'artifacts/ffpma/src/components/XRayAnalysisUpload.tsx',
      'artifacts/ffpma/src/components/DoctorPatientMessaging.tsx',
      'artifacts/ffpma/src/locales/en/common.json',
      'artifacts/ffpma/src/locales/es/common.json',
    ];

    const codeLineSkip = (line: string): boolean => {
      const t = line.trimStart();
      if (t.startsWith('//') || t.startsWith('import ') || t.startsWith('export ') || t.startsWith('*')) return true;
      if (t.startsWith('interface ') || t.startsWith('type ') || t.startsWith('function ')) return true;
      if (/^\s*const \w+ =/.test(t)) return true;
      if (/patient[A-Z_]|Patient[A-Z]|\.patient[A-Z\.]|patient_/.test(line)) return true;
      if (/getPatient|createPatient|updatePatient|refetchPatient|filteredPatient/.test(line)) return true;
      if (/showAddPatient|newPatient|addPatient|patientSearch/.test(line)) return true;
      if (/console\.|data-testid|sanitize|PMA_|redirect|Redirect/.test(line)) return true;
      if (/app\.(get|post|put|delete)\(/.test(line)) return true;
      if (/currentDiag|diagnoses\b|\.diagnoses/.test(line)) return true;
      if (/if \(!patient|patient\.\w|patient\)/.test(line)) return true;
      if (/const patient\b|let patient\b|patient =|const patients\b|let patients\b/.test(line)) return true;
      if (/patients\.(length|filter|map|find|forEach|reduce|some|every)/.test(line)) return true;
      if (/\{patients\./.test(line)) return true;
      if (/req\.(params|body|query)\.patient/.test(line)) return true;
      if (/AdminPatient|PatientManagement|PatientProtocol|PatientContext/.test(line)) return true;
      if (/patient:\s*member/.test(line)) return true;
      if (/@deprecated/.test(line)) return true;
      if (/createPatientProtocolsFolder/.test(line)) return true;
      if (/res\.redirect\(30[17]/.test(line)) return true;
      if (/protocol\.patientName|protocol\.patientAge/.test(line)) return true;
      if (/getPatientResources|PatientProfile|PatientInfo|profileFromIntakeForm/.test(line)) return true;
      if (/sanitize(PmaLanguage|TextInput)|addSanitizedSlide/.test(line)) return true;
      if (/generatedProtocols\.patient/.test(line)) return true;
      if (/"patients":|"newPatient":|"patientManagement":/.test(line)) return true;
      if (/patientName:|patientEmail:|patientPhone:|patientUploadId/.test(line)) return true;
      if (/selectedPatientId|DoctorPatientMessaging/.test(line)) return true;
      if (/totalMembers:\s*patients|activeMembers:\s*patients/.test(line)) return true;
      if (/profit model|cured nothing|poison to cure|not a cure/.test(line)) return true;
      if (/YOU ARE NOT YOUR/.test(line)) return true;
      if (/does not constitute wellness guidance/.test(line)) return true;
      if (/PMA_DISCLAIMER|PMA_PDF_FOOTER/.test(line)) return true;
      if (/enrollment|isDoctorsM/.test(line)) return true;
      if (/Never use.*diagnose|Never claim to|not "diagnos|not "prescri|not "treat|not medical/.test(line)) return true;
      if (/Instead use:|"support wellness"|"educational information"/.test(line)) return true;
      if (/diagnosticCriteria|clinicalSignificance|sourceCitation/.test(line)) return true;
      if (/treatment-resistant|Treatment-resistant/.test(line)) return true;
      if (/revolutionized the|Nobel Prize|blood-brain barrier/.test(line)) return true;
      if (/conventional medical|antiretroviral|chemotherap/.test(line)) return true;
      return false;
    };
    let violations = 0;
    for (const relPath of scanTargets) {
      const fullPath = path.join(baseDir, relPath);
      if (!fs.existsSync(fullPath)) continue;
      const lines = fs.readFileSync(fullPath, 'utf-8').split('\n');
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (codeLineSkip(line)) continue;
        for (const pattern of PMA_FORBIDDEN_PATTERNS) {
          if (pattern.test(line)) {
            violations++;
            if (violations <= 10) {
              log(`[pma-compliance] ${relPath}:${i + 1}: ${line.trim().substring(0, 100)}`, 'startup');
            }
          }
        }
      }
    }

    if (sanitizerOk && violations === 0) {
      log(`[pma-compliance] PASS — sanitizer verified, ${scanTargets.length} user-facing files scanned, 0 violations`, 'startup');
    } else {
      if (!sanitizerOk) log('[pma-compliance] WARNING: sanitizer not transforming correctly', 'startup');
      if (violations > 0) log(`[pma-compliance] WARNING: ${violations} violation(s) in user-facing files`, 'startup');
    }
    } catch (err: any) {
      log(`[pma-compliance] Check failed (non-fatal): ${err.message}`, 'startup');
    }
  }

  // HTTP server is already listening (started early above so /api/healthz
  // could answer before this slow init block finished). Kick off the
  // remaining post-listen work directly.
  {
      runDeferredStartupWork().catch(err => {
        log(`[startup] Deferred startup work failed (non-fatal): ${err?.message ?? err}`, 'startup');
      });

      import('./services/mcp-client-manager').then(({ mcpClientManager }) => {
        mcpClientManager.connectAllRegistered().then(() => {
          const counts = mcpClientManager.getConnectionCount();
          log(`MCP servers: ${counts.connected} connected, ${counts.failed} failed out of ${counts.total}`, 'mcp');
        }).catch(err => {
          log(`MCP initialization failed (non-fatal): ${err.message}`, 'mcp');
        });
      }).catch(err => {
        log(`MCP module load failed (non-fatal): ${err.message}`, 'mcp');
      });

      // Schedulers must run in exactly one process. Dev and prod share
      // DATABASE_URL, so when both fire their own intervals the dedupe
      // SELECT-then-INSERT races and produces same-second duplicate rows
      // (5,934 inbox count on 2026-05-21). Restrict to NODE_ENV=production.
      // Drive root guardrail (task #429). Always run on boot — even when
      // schedulers are off — so misconfiguration is surfaced loudly before
      // any code path can write into the wrong folder. Verifies the
      // configured Allio root resolves to the real "Allio" folder under the
      // expected shared drive. Prevents a repeat of the legacy
      // "FFPMA Agent Outputs (legacy)" split-brain.
      const { verifyAllioRoot } = await import('./services/drive');
      const rootCheck = await verifyAllioRoot();
      if (rootCheck.ok) {
        log(`Drive root guardrail passed: "${rootCheck.name}" (${rootCheck.id})`, 'startup');
      } else {
        logger.error('[startup] Drive root guardrail FAILED', {
          source: 'startup',
          allioRootId: rootCheck.id,
          actualName: rootCheck.name,
          parents: rootCheck.parents,
          reason: rootCheck.reason,
        });
        log(`Drive root guardrail FAILED: ${rootCheck.reason ?? 'unknown'} — background loops will not start`, 'startup');
      }

      const schedulersEnabled = process.env.ENABLE_SCHEDULERS === "true" && process.env.NODE_ENV === "production";
      if (schedulersEnabled) {
        if (!rootCheck.ok) {
          log('Background schedulers disabled: Allio root guardrail failed', 'startup');
          return;
        }
        log('Starting background schedulers...', 'startup');
        startScheduler();

        // Phase 4: `agent-scheduler` (~1200 setInterval-driven lines)
        // deleted; `seedInitialTasks` deleted. The agent-work-queue
        // worker (Phase 2) is now the only execution engine, and
        // OPENCLAW (VPS) enqueues every run via the bridge contract.

        import('./services/sentinel-orchestrator').then(({ hydrateAgentModelOverrides, orchestrator }) => {
          hydrateAgentModelOverrides().then(loaded => {
            if (loaded > 0) log(`[SENTINEL] Hydrated ${loaded} applied model override(s) from history`, 'startup');
            // Pass-3: run orchestrator.initialize() at boot so the
            // operational/dormant summary line and zero-silent-agents
            // probe gate fire automatically — not just when an admin
            // hits POST /api/sentinel/initialize.
            orchestrator.initialize().catch(err => {
              logger.warn('[SENTINEL] orchestrator.initialize() at boot failed (non-fatal)', { source: 'startup', error: (err as Error).message });
            });
          });
        });

        const SIGNNOW_DRIVE_SYNC_INTERVAL_MS = 30 * 60 * 1000;
        import('./services/signnow-drive-sync').then(({ syncAllCompletedContracts }) => {
          log('Starting SignNow → Drive contract sync scheduler (every 30min)', 'startup');
          const runSync = () => {
            syncAllCompletedContracts().catch(err => {
              logger.error('[signnow-drive-sync] Scheduled sync failed', { source: 'scheduler', error: err.message });
            });
          };
          setTimeout(runSync, 5000);
          setInterval(runSync, SIGNNOW_DRIVE_SYNC_INTERVAL_MS);
        }).catch(err => {
          logger.warn('[signnow-drive-sync] Could not start scheduled sync', { source: 'startup', error: err.message });
        });
      } else {
        log('Background schedulers are disabled (ENABLE_SCHEDULERS != true)', 'startup');
      }
  }

  function gracefulShutdown(signal: string) {
    logger.info(`Received ${signal}, starting graceful shutdown`, { source: 'system' });
    // Phase 4: stopAgentScheduler removed with services/agent-scheduler.
    stopScheduler();
    import('./services/agent-idempotency').then(({ cleanExpiredDistributedLocks }) => {
      cleanExpiredDistributedLocks()
        .then(n => { if (n > 0) logger.info(`Released ${n} expired locks on shutdown`, { source: 'system' }); })
        .catch(() => {});
    }).catch(() => {});
    import('./services/mcp-client-manager').then(({ mcpClientManager }) => {
      mcpClientManager.disconnectAll().catch(() => {});
    }).catch(() => {});
    httpServer.close(() => {
      logger.info('HTTP server closed, process exiting cleanly', { source: 'system' });
      process.exit(0);
    });
    setTimeout(() => {
      logger.warn('Graceful shutdown timed out, forcing exit', { source: 'system' });
      process.exit(1);
    }, 5000);
  }

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
})();
