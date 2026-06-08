import type { Express, Request, Response } from "express";
import { requireAuth, requireRole, getUserId } from "../working-auth";
import { storage } from "../storage";
import { db } from "../db";
import { eq, and, inArray, desc, isNull, gt, sql } from "drizzle-orm";
import { agentAlertSnoozeEvents, agentCircuitBreaker, agentCircuitBreakerEvents, agentTasks, agentUpgradeProposals, agentUpgradeHistory, sentinelNotifications, syncJobs, databaseBackups, wpRoleDefinitions, wpRoleMappings } from "@shared/schema";
import {
  computeCrossDivisionHealth,
  getLatestCrossDivisionHealth,
  persistCrossDivisionHealth,
} from "../services/cross-division-metrics";
import { listProposals, runNightlyModelEvaluation } from "../services/model-evaluator";
import { applyAgentModelOverride, AGENT_MODEL_ASSIGNMENTS, isAgentProvider } from "../services/sentinel-orchestrator";
import { wooCommerceService } from "../services/woocommerce";
import { signNowService } from "../services/signnow";
import { validatePreviewMode } from "../lib/preview-mode";
import { seedECSTraining } from "../seeds/ecs-training-seed";
import { seedGersonTherapy } from "../seeds/gerson-therapy-seed";
import { seedPMALawTraining } from "../seeds/pma-law-training-seed";
import { seedPeptideTraining } from "../seeds/peptide-training-seed";
import { seedDianeCandidaCookbook } from "../seeds/diane-candida-cookbook-seed";
import { seedOzoneTraining } from "../seeds/ozone-training-seed";
import { indexAllMarketingAssets, searchAssets, checkExistingAsset, getAssetStats } from "../services/asset-catalog";
import { connectSourceMaterials, autoConnectByKeywordMatch } from "../seeds/connect-source-materials-seed";
import { generateInteractiveContent, generateSingleModuleContent } from "../seeds/batch-interactive-content-seed";
import { seedDietCancerTraining, dietCancerContent } from "../seeds/diet-cancer-training-seed";
import { seedIvermectinTraining } from "../seeds/ivermectin-training-seed";
import { seedRemainingModules } from "../seeds/complete-remaining-modules-seed";
import { enhanceModulesWithMedia, getAvailableMediaAssets } from "../seeds/enhance-modules-with-media";
import { seedAchievements } from "../seeds/achievements-seed";
import { seedLBABloodSamples } from "../seeds/lba-blood-samples-seed";
import { seedLBACertification } from "../seeds/lba-certification-seed";
import { seedLBACertificationExam } from "../seeds/lba-certification-exam-seed";
import { seedNuLifeBloodSamples } from "../seeds/nulife-blood-samples-seed";
import { seedNuLifeTraining } from "../seeds/nulife-lba-training-seed";
import { seedNuLifeCertificationExams } from "../seeds/nulife-certification-exam-seed";
import { seedNutritionMineralsTraining } from "../seeds/nutrition-minerals-training-seed";
import { seedMicrobiomeTerrainTraining } from "../seeds/microbiome-terrain-training-seed";
import { seedHolisticFoundationsTraining } from "../seeds/holistic-foundations-training-seed";
import { seedTrackDepartments } from "../seeds/assign-track-departments-seed";
import { getAllIntegrationStatuses, testIntegration } from "../services/integration-registry";
import { mcpClientManager } from "../services/mcp-client-manager";
import { getMcpServerRegistry } from "../services/mcp-server-registry";

export function registerAdminRoutes(app: Express): void {
  let publicStatsCache: { data: any; timestamp: number } | null = null;
  const PUBLIC_STATS_CACHE_TTL = 300000;

  app.get("/api/public/stats", async (_req: Request, res: Response) => {
    try {
      const now = Date.now();
      if (publicStatsCache && (now - publicStatsCache.timestamp) < PUBLIC_STATS_CACHE_TTL) {
        return res.json(publicStatsCache.data);
      }

      const [members, clinics, programs] = await Promise.all([
        storage.getAllMembers(),
        storage.getAllClinics(),
        storage.getPrograms(),
      ]);

      const doctorCount = members.filter((m: any) => m.role === 'doctor').length;

      let productCount = 0;
      try {
        const result = await wooCommerceService.getProducts(1, 1);
        productCount = result.total || 0;
      } catch {
        productCount = 0;
      }

      const responseData = {
        memberCount: members.length,
        clinicCount: doctorCount,
        productCount,
        programCount: programs.length,
        lastUpdated: new Date().toISOString(),
      };

      publicStatsCache = { data: responseData, timestamp: now };
      res.json(responseData);
    } catch (error: any) {
      console.error("Public stats error:", error);
      res.status(500).json({ error: "Failed to fetch stats" });
    }
  });

  let adminStatsCache: { data: any; timestamp: number } | null = null;
  const ADMIN_STATS_CACHE_TTL = 60000;

  app.get("/api/admin/stats", requireRole("admin", "trustee"), async (req: Request, res: Response) => {
    try {
      const now = Date.now();
      if (adminStatsCache && (now - adminStatsCache.timestamp) < ADMIN_STATS_CACHE_TTL) {
        return res.json(adminStatsCache.data);
      }

      const localMembers = await storage.getAllMembers();
      const localContracts = await storage.getAllContracts();
      const clinics = await storage.getAllClinics();

      const totalMembers = localMembers.length;
      const totalDoctors = localMembers.filter((m: any) => m.role === 'doctor').length;
      const totalClinics = clinics.length;

      const oneWeekAgo = new Date();
      oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);
      const recentSignups = localMembers.filter((m: any) => m.createdAt && new Date(m.createdAt) > oneWeekAgo).length;

      let signNowStats = { total: 0, pending: 0, signed: 0 };
      try {
        const signNowPromise = signNowService.getDocumentStats();
        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error('SignNow timeout')), 5000)
        );
        signNowStats = await Promise.race([signNowPromise, timeoutPromise]) as any;
      } catch (e) {
        console.log('[admin/stats] SignNow stats unavailable, using local');
      }

      const responseData = {
        totalMembers,
        totalDoctors,
        totalClinics,
        recentSignups,
        totalContracts: signNowStats.total > 0 ? signNowStats.total : localContracts.length,
        pendingContracts: signNowStats.pending > 0 ? signNowStats.pending : localContracts.filter((c: any) => c.status === 'pending').length,
        signedContracts: signNowStats.signed > 0 ? signNowStats.signed : localContracts.filter((c: any) => c.status === 'signed').length,
        dataSource: {
          wordpress: totalMembers > 0,
          signNow: signNowStats.total > 0,
          local: true
        },
        lastUpdated: new Date().toISOString()
      };

      adminStatsCache = { data: responseData, timestamp: now };
      res.json(responseData);
    } catch (error: any) {
      console.error("Admin stats error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/admin/recent-members", requireRole("admin", "trustee"), async (req: Request, res: Response) => {
    try {
      const members = await storage.getAllMembersWithUsers();
      const recentMembers = members
        .sort((a, b) => (new Date(b.createdAt || 0).getTime()) - (new Date(a.createdAt || 0).getTime()))
        .slice(0, 20);
      res.json(recentMembers);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Latest backup status — powers the trustee dashboard "Data Backups" panel.
  app.get("/api/admin/backup-status", requireRole("admin", "trustee"), async (_req: Request, res: Response) => {
    try {
      const [latest] = await db
        .select()
        .from(databaseBackups)
        .orderBy(desc(databaseBackups.startedAt))
        .limit(1);
      res.json({
        lastBackupAt: latest?.completedAt ?? latest?.startedAt ?? null,
        status: latest?.status ?? "unknown",
        type: latest?.backupType ?? null,
        label: latest?.label ?? null,
        sizeBytes: latest?.fileSizeBytes ?? 0,
        driveWebViewLink: latest?.driveWebViewLink ?? null,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Recent sync jobs — powers /admin/sync job history.
  app.get("/api/admin/sync-jobs", requireRole("admin", "trustee"), async (req: Request, res: Response) => {
    try {
      const limit = Math.min(parseInt(req.query.limit as string) || 50, 200);
      const rows = await db
        .select()
        .from(syncJobs)
        .orderBy(desc(syncJobs.createdAt))
        .limit(limit);
      res.json(rows);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // WP role definitions catalog — powers /admin/sync role mapping editor.
  app.get("/api/admin/role-definitions", requireRole("admin", "trustee"), async (_req: Request, res: Response) => {
    try {
      const rows = await db
        .select()
        .from(wpRoleDefinitions)
        .orderBy(desc(wpRoleDefinitions.isActive), wpRoleDefinitions.displayName);
      res.json(rows);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // WP role -> app role mappings.
  app.get("/api/admin/role-mappings", requireRole("admin", "trustee"), async (_req: Request, res: Response) => {
    try {
      const rows = await db
        .select()
        .from(wpRoleMappings)
        .orderBy(desc(wpRoleMappings.priority));
      res.json(rows);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Distinct WP role slugs observed across users (used by the role mapping
  // dropdown when authoring new mappings). Falls back to active role
  // definitions if no users have wpRoles populated yet.
  app.get("/api/admin/wp-roles", requireRole("admin", "trustee"), async (_req: Request, res: Response) => {
    try {
      const definitions = await db
        .select()
        .from(wpRoleDefinitions)
        .where(eq(wpRoleDefinitions.isActive, true));
      const seen = new Set<string>(definitions.map((d) => d.wpRoleSlug));
      // Aggregate distinct role slugs from users.wp_roles, which can be a
      // JSON array string or a comma-separated string. Parse defensively.
      const userRows: any = await db
        .execute(sql`SELECT DISTINCT wp_roles FROM users WHERE wp_roles IS NOT NULL AND wp_roles <> ''`)
        .catch(() => ({ rows: [] as any[] }));
      for (const row of (userRows.rows ?? userRows ?? []) as any[]) {
        const raw: string = row.wp_roles ?? "";
        let parsed: string[] = [];
        try {
          const j = JSON.parse(raw);
          if (Array.isArray(j)) parsed = j;
        } catch {
          parsed = raw.split(",").map((s) => s.trim()).filter(Boolean);
        }
        for (const slug of parsed) seen.add(slug);
      }
      const merged = Array.from(seen).sort().map((slug) => {
        const def = definitions.find((d) => d.wpRoleSlug === slug);
        return {
          slug,
          displayName: def?.displayName ?? slug.replace(/_/g, " "),
          source: def ? def.source : "user_observed",
        };
      });
      res.json(merged);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/admin/sync-wordpress", requireRole("admin"), async (req: Request, res: Response) => {
    try {
      import("../services/wordpress-sync").then(({ syncFromWordPress }) => {
        console.log("[WP Sync] Starting background WordPress sync (products, categories, library)...");
        syncFromWordPress()
          .then(result => console.log("[WP Sync] Background sync completed successfully:", result))
          .catch(err => console.error("[WP Sync] Background sync error:", err));
      }).catch(err => console.error("[WP Sync] Failed to load wordpress-sync module:", err));

      res.status(202).json({
        success: true,
        message: "WordPress full sync started in the background. This process may take several minutes.",
        counts: { products: 0, categories: 0, libraryItems: 0 }
      });
    } catch (error: any) {
      console.error("WordPress sync initial error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/admin/sync-users", requireRole("admin"), async (req: Request, res: Response) => {
    try {
      import("../services/wordpress-sync").then(({ syncUsers }) => {
        console.log("[WP Sync] Starting background User sync...");
        syncUsers()
          .then(result => console.log(`[WP Sync] Background user sync finished. Imported: ${result.imported}, Updated: ${result.updated}`))
          .catch(err => console.error("[WP Sync] Background user sync error:", err));
      }).catch(err => console.error("[WP Sync] Failed to load wordpress-sync module:", err));

      res.status(202).json({
        success: true,
        message: "User synchronization started in the background. This process may take several minutes.",
        imported: 0,
        updated: 0,
        skipped: 0
      });
    } catch (error: any) {
      console.error("User sync initial error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/admin/sync-wordpress-urls", requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const { syncWordPressUrls } = await import("../services/wordpress-url-sync");
      const userId = getUserId(req) || "admin";
      const pushToWordPress = req.body?.pushToWordPress === true;
      const report = await syncWordPressUrls({
        apply: true,
        pushToWordPress,
        triggeredBy: String(userId),
      });
      res.json(report);
    } catch (error: any) {
      console.error("[WP URL Sync] Error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/admin/wordpress-url-drift", requireRole("admin", "trustee"), async (_req: Request, res: Response) => {
    try {
      const { inventoryWordPressUrlDrift } = await import("../services/wordpress-url-sync");
      const report = await inventoryWordPressUrlDrift();
      res.json(report);
    } catch (error: any) {
      console.error("[WP URL Drift] Error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/clinics", requireRole("admin", "trustee"), async (req: Request, res: Response) => {
    try {
      const clinics = await storage.getAllClinics();
      res.json(clinics);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.patch("/api/clinics/:id/signnow-links", requireRole("admin", "trustee"), async (req: Request, res: Response) => {
    try {
      const userId = getUserId(req);
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }

      const { id } = req.params;
      const { signNowDoctorLink, signNowMemberLink } = req.body;

      if (signNowDoctorLink !== undefined && signNowDoctorLink !== null && typeof signNowDoctorLink !== 'string') {
        return res.status(400).json({ error: "signNowDoctorLink must be a string or null" });
      }
      if (signNowMemberLink !== undefined && signNowMemberLink !== null && typeof signNowMemberLink !== 'string') {
        return res.status(400).json({ error: "signNowMemberLink must be a string or null" });
      }

      const clinic = await storage.getClinic(id);
      if (!clinic) {
        return res.status(404).json({ error: "Clinic not found" });
      }

      await storage.updateClinic(id, {
        signNowDoctorLink: signNowDoctorLink !== undefined ? signNowDoctorLink : clinic.signNowDoctorLink,
        signNowMemberLink: signNowMemberLink !== undefined ? signNowMemberLink : clinic.signNowMemberLink,
      });

      const updatedClinic = await storage.getClinic(id);
      res.json(updatedClinic);
    } catch (error: any) {
      console.error("Error updating clinic SignNow links:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.patch("/api/clinics/wp/:wpClinicId/signnow-links", requireRole("admin", "trustee"), async (req: Request, res: Response) => {
    try {
      const userId = getUserId(req);
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }

      const { wpClinicId } = req.params;
      const { signNowDoctorLink, signNowMemberLink } = req.body;

      if (signNowDoctorLink !== undefined && signNowDoctorLink !== null && typeof signNowDoctorLink !== 'string') {
        return res.status(400).json({ error: "signNowDoctorLink must be a string or null" });
      }
      if (signNowMemberLink !== undefined && signNowMemberLink !== null && typeof signNowMemberLink !== 'string') {
        return res.status(400).json({ error: "signNowMemberLink must be a string or null" });
      }

      const clinic = await storage.getClinicByWpId(parseInt(wpClinicId));
      if (!clinic) {
        return res.status(404).json({ error: "Clinic not found with WP ID: " + wpClinicId });
      }

      await storage.updateClinic(clinic.id, {
        signNowDoctorLink: signNowDoctorLink !== undefined ? signNowDoctorLink : clinic.signNowDoctorLink,
        signNowMemberLink: signNowMemberLink !== undefined ? signNowMemberLink : clinic.signNowMemberLink,
      });

      const updatedClinic = await storage.getClinic(clinic.id);
      res.json(updatedClinic);
    } catch (error: any) {
      console.error("Error updating clinic SignNow links:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/admin/import-clinics", requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const clinicsData = req.body.clinics || [];
      const results = { imported: 0, updated: 0, errors: [] as string[] };

      for (const clinic of clinicsData) {
        try {
          const existing = clinic.wpClinicId ? await storage.getClinicByWpId(clinic.wpClinicId) : null;
          await storage.upsertClinic({
            wpClinicId: clinic.wpClinicId || null,
            name: clinic.name,
            address: clinic.address || null,
            phone: clinic.phone || null,
            email: clinic.email || null,
            signupUrl: clinic.signupUrl || null,
            signNowTemplateId: clinic.signNowTemplateId || null,
            practiceType: clinic.practiceType || null,
            onboardedBy: clinic.onboardedBy || null,
            onMap: clinic.onMap || false,
          });
          if (existing) results.updated++;
          else results.imported++;
        } catch (err: any) {
          results.errors.push(`${clinic.name}: ${err.message}`);
        }
      }

      res.json(results);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/integrations/status", requireRole("admin", "trustee"), async (req: Request, res: Response) => {
    try {
      const statuses = await getAllIntegrationStatuses();
      res.json({ integrations: statuses });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/integrations/test/:serviceName", requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const result = await testIntegration(req.params.serviceName);
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/mcp/status", requireRole("admin", "trustee"), async (_req: Request, res: Response) => {
    try {
      const registry = getMcpServerRegistry();
      const health = mcpClientManager.getServerHealth();
      const counts = mcpClientManager.getConnectionCount();
      const allTools = mcpClientManager.getAllTools();

      res.json({
        summary: {
          totalServers: counts.total,
          connected: counts.connected,
          failed: counts.failed,
          totalTools: allTools.length,
        },
        servers: health.map(h => {
          const config = registry.find(r => r.id === h.serverId);
          return {
            ...h,
            description: config?.description || '',
            transport: config?.transport || 'unknown',
            allowedDivisions: config?.allowedDivisions || 'all',
          };
        }),
        tools: allTools.map(t => ({
          serverId: t.serverId,
          name: t.name,
          description: t.description,
        })),
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/mcp/reconnect/:serverId", requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const { serverId } = req.params;
      const config = getMcpServerRegistry().find(s => s.id === serverId);
      if (!config) {
        return res.status(404).json({ error: `MCP server '${serverId}' not found in registry` });
      }
      await mcpClientManager.disconnectServer(serverId);
      const conn = await mcpClientManager.connectServer(config);
      res.json({
        success: !!conn && conn.status === 'connected',
        status: conn?.status || 'failed',
        toolCount: conn?.tools.length || 0,
        lastError: conn?.lastError || null,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/sync/full", requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const { syncUsers, syncProducts, syncCategories, syncLibraryContent, syncClinics } = await import("../services/wordpress-sync");
      const { products, categories, memberProfiles } = await import("@shared/schema");

      const results = {
        users: { imported: 0, updated: 0, skipped: 0, errors: [] as string[] },
        products: 0,
        categories: 0,
        library: 0,
        clinics: { synced: 0, updated: 0, created: 0, errors: [] as string[] },
        timestamp: new Date().toISOString(),
      };

      try {
        await syncCategories();
        const cats = await db.select().from(categories);
        results.categories = cats.length;
      } catch (err: any) {
        results.users.errors.push(`Categories: ${err.message}`);
      }

      try {
        await syncProducts();
        const prods = await db.select().from(products);
        results.products = prods.length;
      } catch (err: any) {
        results.users.errors.push(`Products: ${err.message}`);
      }

      try {
        const userResult = await syncUsers();
        results.users = userResult;
      } catch (err: any) {
        results.users.errors.push(`Users: ${err.message}`);
      }

      try {
        results.library = await syncLibraryContent();
      } catch (err: any) {
        results.users.errors.push(`Library: ${err.message}`);
      }

      try {
        results.clinics = await syncClinics();
      } catch (err: any) {
        results.clinics.errors.push(`Clinics: ${err.message}`);
      }

      res.json(results);
    } catch (error: any) {
      console.error("Full sync error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/sync/clinics", requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const { syncClinics } = await import("../services/wordpress-sync");
      const result = await syncClinics();
      res.json(result);
    } catch (error: any) {
      console.error("Clinic sync error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/clinics/:id", requireRole("admin", "trustee"), async (req: Request, res: Response) => {
    try {
      const clinic = await storage.getClinic(req.params.id);
      if (!clinic) {
        return res.status(404).json({ error: "Clinic not found" });
      }
      res.json(clinic);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/sync/status", requireRole("admin", "trustee"), async (req: Request, res: Response) => {
    try {
      const { products, categories, memberProfiles } = await import("@shared/schema");
      const productCount = await db.select().from(products);
      const memberCount = await db.select().from(memberProfiles);
      const categoryCount = await db.select().from(categories);

      res.json({
        products: productCount.length,
        members: memberCount.length,
        categories: categoryCount.length,
        lastSynced: new Date().toISOString(),
        woocommerce: await wooCommerceService.getConnectionStatus(),
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/deadline", async (req: Request, res: Response) => {
    const deadline = new Date("2026-03-01T00:00:00Z");
    const now = new Date();
    const diff = deadline.getTime() - now.getTime();

    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    const seconds = Math.floor((diff % (1000 * 60)) / 1000);

    res.json({
      deadline: deadline.toISOString(),
      daysRemaining: days,
      hoursRemaining: hours,
      minutesRemaining: minutes,
      secondsRemaining: seconds,
      totalMilliseconds: diff,
      formatted: `${days}d ${hours}h ${minutes}m`,
    });
  });

  app.post("/api/admin/seed-training-content", requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const isPreviewMode = validatePreviewMode(req);
      const userId = req.user?.id as string;
      if (!userId && !isPreviewMode) {
        return res.status(401).json({ error: "Admin authentication required" });
      }

      console.log("[Admin] Seeding comprehensive training content...");
      const { seedTrainingContent } = await import("../seed-training-content");
      await seedTrainingContent();

      res.json({
        success: true,
        message: "Training content seeded successfully",
        categories: ["ECS Foundations", "Peptides", "Diagnostics", "IV Therapy", "Nutrition", "Protocols"]
      });
    } catch (error: any) {
      console.error("[Admin] Error seeding training content:", error);
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post("/api/admin/seed/lba-certification", requireRole("admin", "trustee"), async (req: Request, res: Response) => {
    try {
      const isPreviewMode = validatePreviewMode(req);
      const userId = req.user?.id as string;
      if (!userId && !isPreviewMode) {
        return res.status(401).json({ error: "Admin authentication required" });
      }

      console.log("[Admin] Seeding LBA Certification Course...");
      await seedLBABloodSamples();
      await seedLBACertification();
      await seedLBACertificationExam();

      console.log("[Admin] Seeding NuLife Sciences content...");
      const nulifeBloodResult = await seedNuLifeBloodSamples();
      const nulifeTrainingResult = await seedNuLifeTraining();
      const nulifeExamResult = await seedNuLifeCertificationExams();

      res.json({
        success: true,
        message: "LBA Certification Course seeded successfully (including NuLife Sciences content)",
        details: {
          track: "Live Blood Analysis Practitioner Certification",
          modules: 17,
          moduleQuizzes: 17,
          certificationExam: "100 questions",
          bloodSamples: "14 pleomorphic/terrain entries",
          achievements: 9,
          nulife: {
            bloodSamples: nulifeBloodResult,
            training: nulifeTrainingResult,
            certificationExams: nulifeExamResult,
          },
        },
      });
    } catch (error: any) {
      console.error("[Admin] Error seeding LBA certification:", error);
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post("/api/admin/seed/college-tracks", requireRole("admin", "trustee"), async (req: Request, res: Response) => {
    try {
      const isPreviewMode = validatePreviewMode(req);
      const userId = req.user?.id as string;
      if (!userId && !isPreviewMode) {
        return res.status(401).json({ error: "Admin authentication required" });
      }

      console.log("[Admin] Seeding college tracks (Nutrition & Minerals, Microbiome & Terrain, Holistic Foundations)...");
      await seedNutritionMineralsTraining();
      await seedMicrobiomeTerrainTraining();
      await seedHolisticFoundationsTraining();

      console.log("[Admin] Assigning departments to training tracks...");
      await seedTrackDepartments();

      res.json({
        success: true,
        message: "College tracks seeded and departments assigned successfully",
        details: {
          tracks: [
            "Nutrition & Minerals Mastery",
            "Microbiome & Terrain Mastery",
            "Holistic Foundations",
          ],
          modulesPerTrack: 4,
          quizzesPerTrack: 4,
        },
      });
    } catch (error: any) {
      console.error("[Admin] Error seeding college tracks:", error);
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get("/api/gmail/inbox", requireRole("admin", "trustee"), async (req: Request, res: Response) => {
    try {
      const { getInbox } = await import("../services/gmail");
      const result = await getInbox(20);
      if (result.success) {
        res.json({ connected: true, messages: result.messages || [] });
      } else {
        res.json({ connected: false, messages: [], error: result.error || "Gmail not connected" });
      }
    } catch (error: any) {
      res.json({ connected: false, messages: [], error: error.message });
    }
  });

  app.get("/api/network-doctors", async (req: Request, res: Response) => {
    try {
      const { networkDoctors } = await import("@shared/schema");
      const doctors = await db.select().from(networkDoctors).limit(1000);
      res.json(doctors);
    } catch (error: any) {
      console.error("[Network Doctors] Error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/network-doctors/import", requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const isPreviewMode = validatePreviewMode(req);
      if (!isPreviewMode) {
        return res.status(401).json({ error: "Trustee access required" });
      }

      const { doctors } = req.body;
      if (!Array.isArray(doctors)) {
        return res.status(400).json({ error: "doctors array is required" });
      }

      const { networkDoctors } = await import("@shared/schema");

      let imported = 0;
      for (const doc of doctors) {
        if (!doc.drName) continue;
        await db.insert(networkDoctors).values({
          drName: doc.drName,
          clinicName: doc.clinicName,
          phoneNumber: doc.phoneNumber,
          onboardingDate: doc.onboardingDate,
          onboardedBy: doc.onboardedBy,
          practiceType: doc.practiceType,
          address: doc.address,
          city: doc.city,
          state: doc.state,
          zipCode: doc.zipCode,
          onMap: doc.onMap === true || doc.onMap === 'Yes',
          email: doc.email,
          signupLink: doc.signupLink,
        }).onConflictDoNothing();
        imported++;
      }

      res.json({ success: true, imported });
    } catch (error: any) {
      console.error("[Network Doctors Import] Error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/admin/push-user-to-wordpress/:userId", requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const { pushUserToWordPress } = await import("../services/wordpress-sync");
      const result = await pushUserToWordPress(req.params.userId);
      res.json(result);
    } catch (error: any) {
      console.error("Push user error:", error);
      res.status(500).json({ success: false, message: error.message });
    }
  });

  app.post("/api/admin/push-all-users-to-wordpress", requireRole("admin"), async (req: Request, res: Response) => {
    try {
      import("../services/wordpress-sync").then(({ pushAllUsersToWordPress: pushAll }) => {
        console.log("[WP Push] Starting background push of all users to WordPress...");
        pushAll()
          .then(result => console.log(`[WP Push] Push complete: ${result.success} success, ${result.failed} failed, ${result.skipped} skipped`))
          .catch(err => console.error("[WP Push] Push error:", err));
      });

      res.status(202).json({
        success: true,
        message: "Push all users to WordPress started in the background.",
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  app.post("/api/admin/push-product-to-wordpress/:productId", requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const { pushProductToWordPress } = await import("../services/wordpress-sync");
      const result = await pushProductToWordPress(req.params.productId);
      res.json(result);
    } catch (error: any) {
      console.error("Push product error:", error);
      res.status(500).json({ success: false, message: error.message });
    }
  });

  app.post("/api/admin/push-all-products-to-wordpress", requireRole("admin"), async (req: Request, res: Response) => {
    try {
      import("../services/wordpress-sync").then(({ pushAllProductsToWordPress }) => {
        console.log("[WP Push] Starting background push of all products to WooCommerce...");
        pushAllProductsToWordPress()
          .then(result => console.log(`[WP Push] Product push complete: ${result.success} success, ${result.failed} failed, ${result.skipped} skipped`))
          .catch(err => console.error("[WP Push] Product push error:", err));
      });

      res.status(202).json({
        success: true,
        message: "Push all products to WooCommerce started in the background.",
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  app.post("/api/admin/push-clinic-to-wordpress/:clinicId", requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const { pushClinicToWordPress } = await import("../services/wordpress-sync");
      const result = await pushClinicToWordPress(req.params.clinicId);
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  app.post("/api/admin/push-all-clinics-to-wordpress", requireRole("admin"), async (req: Request, res: Response) => {
    try {
      import("../services/wordpress-sync").then(({ pushAllClinicsToWordPress }) => {
        console.log("[WP Push] Starting background push of all clinics to WordPress...");
        pushAllClinicsToWordPress()
          .then(result => console.log(`[WP Push] Clinic push complete: ${result.success} success, ${result.failed} failed, ${result.skipped} skipped`))
          .catch(err => console.error("[WP Push] Clinic push error:", err));
      });

      res.status(202).json({
        success: true,
        message: "Push all clinics to WordPress started in the background.",
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  app.post("/api/admin/push-content-to-wordpress", requireRole("admin"), async (req: Request, res: Response): Promise<any> => {
    try {
      const { title, content, wpPostId } = req.body;
      if (!title || !content) {
        return res.status(400).json({ success: false, message: "Title and content are required" });
      }
      const { pushContentToWordPress } = await import("../services/wordpress-sync");
      const result = await pushContentToWordPress(title, content, wpPostId);
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  app.get("/api/admin/sync-tracking", requireRole("admin", "trustee"), async (req: Request, res: Response) => {
    try {
      const { getSyncTrackingSummary } = await import("../services/wordpress-sync");
      const summary = await getSyncTrackingSummary();
      res.json(summary);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/integrations/:id/test", requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const status = await testIntegration(req.params.id);
      if (!status) {
        return res.status(404).json({ error: "Integration not found" });
      }
      res.json(status);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Trustee-visible WordPress sync warnings (replaces silent
  // retail*0.6/0.8 fallbacks for missing per-role prices). The
  // dashboard reads from here so the right person can fix the
  // pricing in WordPress; resolved rows are filtered by default.
  app.get("/api/admin/wp-sync-warnings", requireRole("admin", "trustee"), async (req: Request, res: Response) => {
    try {
      const { wpSyncWarnings } = await import("@shared/schema");
      const { desc, eq } = await import("drizzle-orm");
      const includeResolved = String(req.query.includeResolved ?? "false") === "true";
      const limit = Math.max(1, Math.min(500, parseInt(String(req.query.limit ?? "200")) || 200));
      const rows = await db
        .select()
        .from(wpSyncWarnings)
        .where(includeResolved ? undefined : eq(wpSyncWarnings.resolved, false))
        .orderBy(desc(wpSyncWarnings.createdAt))
        .limit(limit);
      res.json({ warnings: rows, count: rows.length });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/admin/wp-sync-warnings/:id/resolve", requireRole("admin", "trustee"), async (req: Request, res: Response) => {
    try {
      const { wpSyncWarnings } = await import("@shared/schema");
      const { eq } = await import("drizzle-orm");
      await db.update(wpSyncWarnings).set({ resolved: true }).where(eq(wpSyncWarnings.id, req.params.id));
      res.json({ ok: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/admin/sync-conflicts", requireRole("admin", "trustee"), async (req: Request, res: Response) => {
    try {
      const { getSyncConflicts } = await import("../services/wordpress-sync");
      const conflicts = await getSyncConflicts();
      res.json(conflicts);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/admin/sync-conflicts/:id/resolve", requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const userId = getUserId(req) || "admin";
      const { resolveConflict } = await import("../services/wordpress-sync");
      const result = await resolveConflict(req.params.id, userId);
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/admin/wp-mirror-stats", requireRole("admin", "trustee"), async (req: Request, res: Response) => {
    try {
      const { products, categories, memberProfiles, clinics } = await import("@shared/schema");
      const { wordPressAuthService } = await import("../services/wordpress-auth");

      const [localProducts, localCategories, localMembers, localClinics] = await Promise.all([
        db.select().from(products),
        db.select().from(categories),
        db.select().from(memberProfiles),
        db.select().from(clinics),
      ]);

      let wpUserCounts = { total: 0, doctors: 0, clinics: 0, members: 0, admins: 0 };
      try {
        const wpResult = await wordPressAuthService.getAllUsers();
        wpUserCounts = wpResult.counts;
      } catch (e) {
        console.log("[Mirror Stats] WordPress user fetch failed, using cached data");
      }

      let wcProductCount = 0;
      let wcOrderCount = 0;
      try {
        const wcStatus = await wooCommerceService.getConnectionStatus();
        if (wcStatus.connected) {
          const prodResult = await wooCommerceService.getProducts(1, 1);
          wcProductCount = prodResult.total || 0;
          const orderStats = await wooCommerceService.getOrderStats();
          wcOrderCount = orderStats.totalOrders || 0;
        }
      } catch (e) {
        console.log("[Mirror Stats] WooCommerce fetch failed");
      }

      let syncSummary = null;
      try {
        const { getSyncTrackingSummary } = await import("../services/wordpress-sync");
        syncSummary = await getSyncTrackingSummary();
      } catch (e) {
        console.log("[Mirror Stats] Sync tracking fetch failed");
      }

      res.json({
        local: {
          users: localMembers.length,
          products: localProducts.length,
          categories: localCategories.length,
          clinics: localClinics.length,
        },
        wordpress: {
          users: wpUserCounts,
          products: wcProductCount,
          orders: wcOrderCount,
        },
        syncStatus: syncSummary,
        lastChecked: new Date().toISOString(),
      });
    } catch (error: any) {
      console.error("Mirror stats error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // ============================================================
  // Automation Health (browser-automation agents: Rupa Health)
  // ============================================================
  const AUTOMATION_AGENTS: Array<{
    id: string;
    label: string;
    description: string;
    taskAgentIds: string[];
  }> = [
    {
      id: "RUPA_HEALTH_AGENT",
      label: "Rupa Health",
      description: "Browser automation for Rupa Health lab orders",
      taskAgentIds: ["RUPA_HEALTH_AGENT", "RUPA"],
    },
  ];

  type AgentCircuitBreakerRow = typeof agentCircuitBreaker.$inferSelect;

  function classifyCircuitState(row: AgentCircuitBreakerRow | null): "operational" | "cooling-down" | "offline" {
    if (!row) return "operational";
    const now = new Date();
    if (row.state === "open") {
      if (row.pausedUntil && row.pausedUntil > now) return "cooling-down";
      return "offline";
    }
    return "operational";
  }

  app.get("/api/admin/automation-health", requireRole("admin", "trustee"), async (_req: Request, res: Response) => {
    try {
      const agentIds = AUTOMATION_AGENTS.map((a) => a.id);
      const allTaskAgentIds = AUTOMATION_AGENTS.flatMap((a) => a.taskAgentIds);

      // Fetch the last 10 events PER AGENT independently. A global LIMIT would
      // risk dropping a quiet agent's history if a noisier sibling churns hard,
      // and the agent set is small so N small queries are cheap and correct.
      const eventQueries = agentIds.map((id) =>
        db
          .select()
          .from(agentCircuitBreakerEvents)
          .where(eq(agentCircuitBreakerEvents.agentId, id))
          .orderBy(desc(agentCircuitBreakerEvents.createdAt))
          .limit(10),
      );

      // Fetch the last 5 snooze actions PER AGENT for the audit trail. Same
      // reasoning as recent events: a global LIMIT could starve a quiet agent
      // and the agent set is small.
      const snoozeHistoryQueries = agentIds.map((id) =>
        db
          .select()
          .from(agentAlertSnoozeEvents)
          .where(eq(agentAlertSnoozeEvents.agentId, id))
          .orderBy(desc(agentAlertSnoozeEvents.snoozedAt))
          .limit(5),
      );

      const [breakerRows, stuckRows, allEventsAndSnoozes] = await Promise.all([
        db.select().from(agentCircuitBreaker).where(inArray(agentCircuitBreaker.agentId, agentIds)),
        db
          .select()
          .from(agentTasks)
          .where(
            and(
              inArray(agentTasks.agentId, allTaskAgentIds),
              inArray(agentTasks.status, ["needs_retry", "failed"]),
            ),
          )
          .orderBy(desc(agentTasks.updatedAt)),
        Promise.all([...eventQueries, ...snoozeHistoryQueries]),
      ]);
      const perAgentEvents = allEventsAndSnoozes.slice(0, agentIds.length) as Awaited<typeof eventQueries[number]>[];
      const perAgentSnoozeHistory = allEventsAndSnoozes.slice(agentIds.length) as Awaited<typeof snoozeHistoryQueries[number]>[];

      const breakersById = new Map<string, AgentCircuitBreakerRow>(breakerRows.map((r) => [r.agentId, r]));
      const tasksByAgent = new Map<string, typeof stuckRows>();
      for (const t of stuckRows) {
        const owner = AUTOMATION_AGENTS.find((a) => a.taskAgentIds.includes(t.agentId));
        if (!owner) continue;
        const list = tasksByAgent.get(owner.id) ?? [];
        list.push(t);
        tasksByAgent.set(owner.id, list);
      }

      const eventsByAgent = new Map<string, typeof perAgentEvents[number]>();
      const snoozeHistoryByAgent = new Map<string, typeof perAgentSnoozeHistory[number]>();
      agentIds.forEach((id, idx) => {
        eventsByAgent.set(id, perAgentEvents[idx] ?? []);
        snoozeHistoryByAgent.set(id, perAgentSnoozeHistory[idx] ?? []);
      });

      const nowTs = new Date();
      const agents = AUTOMATION_AGENTS.map((meta) => {
        const breaker = breakersById.get(meta.id) ?? null;
        const status = classifyCircuitState(breaker);
        const tasks = (tasksByAgent.get(meta.id) ?? []).map((t) => ({
          id: t.id,
          title: t.title,
          status: t.status,
          retryCount: t.retryCount ?? 0,
          lastErrorAt: t.lastErrorAt ? t.lastErrorAt.toISOString() : null,
          updatedAt: t.updatedAt ? t.updatedAt.toISOString() : null,
          errorLog: t.errorLog ? t.errorLog.slice(-500) : null,
        }));
        const snoozeActive =
          breaker?.snoozedUntil instanceof Date && breaker.snoozedUntil > nowTs;
        return {
          id: meta.id,
          label: meta.label,
          description: meta.description,
          status,
          consecutiveFailures: breaker?.consecutiveFailures ?? 0,
          pausedUntil: breaker?.pausedUntil ? breaker.pausedUntil.toISOString() : null,
          pausedAt: breaker?.pausedAt ? breaker.pausedAt.toISOString() : null,
          lastFailureAt: breaker?.lastFailureAt ? breaker.lastFailureAt.toISOString() : null,
          updatedAt: breaker?.updatedAt ? breaker.updatedAt.toISOString() : null,
          alertSnoozedUntil: snoozeActive ? breaker!.snoozedUntil!.toISOString() : null,
          alertSnoozedAt: snoozeActive && breaker?.snoozedAt ? breaker.snoozedAt.toISOString() : null,
          alertSnoozedBy: snoozeActive ? breaker?.snoozedBy ?? null : null,
          alertSnoozeReason: snoozeActive ? breaker?.snoozeReason ?? null : null,
          stuckTasks: tasks,
          recentEvents: (eventsByAgent.get(meta.id) ?? []).map((ev) => ({
            id: ev.id,
            transition: ev.transition,
            alertSuppressed: ev.alertSuppressed,
            consecutiveFailures: ev.consecutiveFailures,
            reason: ev.reason,
            createdAt: ev.createdAt ? ev.createdAt.toISOString() : null,
          })),
          // Audit trail of past snooze actions. Outcome is derived rather
          // than stored so it stays correct even if a snooze silently expires
          // between writes (no background job clears it).
          recentSnoozes: (snoozeHistoryByAgent.get(meta.id) ?? []).map((s) => {
            const snoozedUntilDate = s.snoozedUntil instanceof Date ? s.snoozedUntil : null;
            const clearedAtDate = s.clearedAt instanceof Date ? s.clearedAt : null;
            let outcome: "active" | "cleared_early" | "expired";
            if (clearedAtDate) {
              outcome = "cleared_early";
            } else if (snoozedUntilDate && snoozedUntilDate > nowTs) {
              outcome = "active";
            } else {
              outcome = "expired";
            }
            return {
              id: s.id,
              snoozedAt: s.snoozedAt ? s.snoozedAt.toISOString() : null,
              snoozedUntil: snoozedUntilDate ? snoozedUntilDate.toISOString() : null,
              durationMinutes: s.durationMinutes,
              snoozedBy: s.snoozedBy,
              reason: s.reason,
              clearedAt: clearedAtDate ? clearedAtDate.toISOString() : null,
              clearedBy: s.clearedBy,
              clearedReason: s.clearedReason,
              outcome,
            };
          }),
        };
      });

      res.json({ agents, timestamp: new Date().toISOString() });
    } catch (error: any) {
      console.error("[automation-health] failed:", error);
      res.status(500).json({ error: error.message || "Failed to load automation health" });
    }
  });

  app.post("/api/admin/automation-health/agents/:agentId/reset", requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const agentId = req.params.agentId;
      const meta = AUTOMATION_AGENTS.find((a) => a.id === agentId);
      if (!meta) {
        return res.status(404).json({ error: `Unknown automation agent: ${agentId}` });
      }
      const now = new Date();
      await db
        .insert(agentCircuitBreaker)
        .values({
          agentId,
          consecutiveFailures: 0,
          state: "closed",
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: agentCircuitBreaker.agentId,
          set: {
            consecutiveFailures: 0,
            state: "closed",
            pausedAt: null,
            pausedUntil: null,
            updatedAt: now,
          },
        });
      console.log(`[automation-health] Circuit breaker manually reset for ${agentId}`);
      res.json({ success: true, agentId });
    } catch (error: any) {
      console.error("[automation-health] reset failed:", error);
      res.status(500).json({ error: error.message || "Failed to reset circuit breaker" });
    }
  });

  // Snooze (or acknowledge) Trustee/email alerts for a tripped circuit breaker.
  // Body: { minutes: number, reason?: string }. While snoozed, repeated
  // closed→open transitions for this agent do NOT dispatch new alerts but are
  // still logged. Snooze auto-expires; the next open transition after expiry
  // alerts again. POST with minutes<=0 (or DELETE) clears the snooze.
  app.post("/api/admin/automation-health/agents/:agentId/snooze", requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const agentId = req.params.agentId;
      const meta = AUTOMATION_AGENTS.find((a) => a.id === agentId);
      if (!meta) {
        return res.status(404).json({ error: `Unknown automation agent: ${agentId}` });
      }
      const minutesRaw = Number(req.body?.minutes);
      if (!Number.isFinite(minutesRaw)) {
        return res.status(400).json({ error: "minutes is required (number)" });
      }
      const MAX_MINUTES = 24 * 60;
      const minutes = Math.floor(minutesRaw);
      if (minutes > MAX_MINUTES) {
        return res.status(400).json({ error: `minutes must be <= ${MAX_MINUTES} (24h)` });
      }
      const reasonInput = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
      const reason = reasonInput.length > 0 ? reasonInput.slice(0, 240) : null;
      const actor =
        (req as any).user?.email ||
        (req as any).user?.id ||
        (req as any).user?.username ||
        "admin";
      const now = new Date();

      if (minutes <= 0) {
        await db.transaction(async (tx) => {
          await tx
            .insert(agentCircuitBreaker)
            .values({
              agentId,
              consecutiveFailures: 0,
              state: "closed",
              updatedAt: now,
            })
            .onConflictDoUpdate({
              target: agentCircuitBreaker.agentId,
              set: {
                snoozedUntil: null,
                snoozedAt: null,
                snoozedBy: null,
                snoozeReason: null,
                updatedAt: now,
              },
            });
          await tx
            .update(agentAlertSnoozeEvents)
            .set({ clearedAt: now, clearedBy: actor, clearedReason: "manual unsnooze (POST minutes<=0)" })
            .where(
              and(
                eq(agentAlertSnoozeEvents.agentId, agentId),
                isNull(agentAlertSnoozeEvents.clearedAt),
                gt(agentAlertSnoozeEvents.snoozedUntil, now),
              ),
            );
        });
        console.log(`[automation-health] Snooze CLEARED for ${agentId} by ${actor}`);
        return res.json({ success: true, agentId, alertSnoozedUntil: null });
      }

      const snoozedUntil = new Date(now.getTime() + minutes * 60 * 1000);
      await db.transaction(async (tx) => {
        // Mark the prior snooze (if any) cleared early before inserting the
        // replacement, so history never has overlapping active rows. The
        // snoozedUntil>now guard keeps naturally-expired rows untouched —
        // expiry is implicit and must remain distinguishable from a manual
        // clear.
        await tx
          .update(agentAlertSnoozeEvents)
          .set({ clearedAt: now, clearedBy: actor, clearedReason: "replaced by new snooze" })
          .where(
            and(
              eq(agentAlertSnoozeEvents.agentId, agentId),
              isNull(agentAlertSnoozeEvents.clearedAt),
              gt(agentAlertSnoozeEvents.snoozedUntil, now),
            ),
          );
        await tx
          .insert(agentCircuitBreaker)
          .values({
            agentId,
            consecutiveFailures: 0,
            state: "closed",
            snoozedUntil,
            snoozedAt: now,
            snoozedBy: actor,
            snoozeReason: reason,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: agentCircuitBreaker.agentId,
            set: {
              snoozedUntil,
              snoozedAt: now,
              snoozedBy: actor,
              snoozeReason: reason,
              updatedAt: now,
            },
          });
        await tx.insert(agentAlertSnoozeEvents).values({
          agentId,
          snoozedAt: now,
          snoozedUntil,
          durationMinutes: minutes,
          snoozedBy: actor,
          reason,
        });
      });
      console.log(
        `[automation-health] Alerts SNOOZED for ${agentId} for ${minutes}m (until ${snoozedUntil.toISOString()}) by ${actor}${reason ? ` — reason: ${reason}` : ""}`,
      );
      res.json({
        success: true,
        agentId,
        alertSnoozedUntil: snoozedUntil.toISOString(),
        alertSnoozedBy: actor,
        alertSnoozeReason: reason,
      });
    } catch (error: any) {
      console.error("[automation-health] snooze failed:", error);
      res.status(500).json({ error: error.message || "Failed to snooze alerts" });
    }
  });

  app.delete("/api/admin/automation-health/agents/:agentId/snooze", requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const agentId = req.params.agentId;
      const meta = AUTOMATION_AGENTS.find((a) => a.id === agentId);
      if (!meta) {
        return res.status(404).json({ error: `Unknown automation agent: ${agentId}` });
      }
      const actor =
        (req as any).user?.email ||
        (req as any).user?.id ||
        (req as any).user?.username ||
        "admin";
      const now = new Date();
      await db.transaction(async (tx) => {
        await tx
          .insert(agentCircuitBreaker)
          .values({
            agentId,
            consecutiveFailures: 0,
            state: "closed",
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: agentCircuitBreaker.agentId,
            set: {
              snoozedUntil: null,
              snoozedAt: null,
              snoozedBy: null,
              snoozeReason: null,
              updatedAt: now,
            },
          });
        await tx
          .update(agentAlertSnoozeEvents)
          .set({ clearedAt: now, clearedBy: actor, clearedReason: "manual unsnooze" })
          .where(
            and(
              eq(agentAlertSnoozeEvents.agentId, agentId),
              isNull(agentAlertSnoozeEvents.clearedAt),
              gt(agentAlertSnoozeEvents.snoozedUntil, now),
            ),
          );
      });
      console.log(`[automation-health] Snooze CLEARED for ${agentId} by ${actor}`);
      res.json({ success: true, agentId, alertSnoozedUntil: null });
    } catch (error: any) {
      console.error("[automation-health] snooze clear failed:", error);
      res.status(500).json({ error: error.message || "Failed to clear snooze" });
    }
  });

  app.post("/api/admin/automation-health/tasks/:taskId/retry", requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const taskId = req.params.taskId;
      const rows = await db.select().from(agentTasks).where(eq(agentTasks.id, taskId)).limit(1);
      if (rows.length === 0) {
        return res.status(404).json({ error: "Task not found" });
      }
      const task = rows[0];
      const owner = AUTOMATION_AGENTS.find((a) => a.taskAgentIds.includes(task.agentId));
      if (!owner) {
        return res.status(400).json({ error: `Task ${taskId} is not owned by a browser-automation agent` });
      }
      if (task.status !== "needs_retry" && task.status !== "failed") {
        return res.status(409).json({
          error: `Task ${taskId} is in status "${task.status}" — only needs_retry or failed tasks can be re-queued from the Automation Health panel`,
        });
      }

      const now = new Date();
      const note = `\n\n[ADMIN MANUAL RETRY at ${now.toISOString()}: re-queued from Automation Health panel]`;

      await db
        .insert(agentCircuitBreaker)
        .values({
          agentId: owner.id,
          consecutiveFailures: 0,
          state: "closed",
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: agentCircuitBreaker.agentId,
          set: {
            consecutiveFailures: 0,
            state: "closed",
            pausedAt: null,
            pausedUntil: null,
            updatedAt: now,
          },
        });

      await storage.updateAgentTask(task.id, {
        status: "pending",
        progress: 0,
        retryCount: (task.retryCount ?? 0) + 1,
        nextRetryAt: null,
        lastErrorAt: null,
        errorLog: (task.errorLog || "") + note,
      });

      console.log(`[automation-health] Manually re-queued task ${task.id} (${owner.id}) and reset circuit breaker`);
      res.json({ success: true, taskId: task.id, agentId: owner.id });
    } catch (error: any) {
      console.error("[automation-health] retry failed:", error);
      res.status(500).json({ error: error.message || "Failed to retry task" });
    }
  });

  // ==========================================================
  // Cross-Division Health Dashboard (refreshed every 6h by scheduler)
  // Private-domain PMA tooling — internal coordination only.
  // ==========================================================
  app.get("/api/admin/cross-division-health", requireRole("admin", "trustee"), async (req: Request, res: Response) => {
    try {
      const fresh = req.query.fresh === "1";
      const snapshot = fresh
        ? await computeCrossDivisionHealth(7)
        : (await getLatestCrossDivisionHealth()) ?? (await computeCrossDivisionHealth(7));
      res.json({ snapshot });
    } catch (e: any) {
      res.status(500).json({ error: e?.message || "Failed to load cross-division health" });
    }
  });

  app.post("/api/admin/cross-division-health/refresh", requireRole("admin", "trustee"), async (_req: Request, res: Response) => {
    try {
      const snapshot = await persistCrossDivisionHealth(7);
      res.json({ snapshot });
    } catch (e: any) {
      res.status(500).json({ error: e?.message || "Failed to refresh cross-division health" });
    }
  });

  // ==========================================================
  // Model Upgrade Proposals — written nightly by ARCHITECT.
  // Trustee one-click Apply mutates the runtime AGENT_MODEL_ASSIGNMENTS map.
  // Never auto-applied.
  // ==========================================================
  app.get("/api/admin/model-upgrades/proposals", requireRole("admin", "trustee"), async (req: Request, res: Response) => {
    try {
      const status = (req.query.status as string | undefined) as
        | 'proposed' | 'applied' | 'rejected' | 'superseded' | undefined;
      const proposals = await listProposals(status);
      const current = Object.entries(AGENT_MODEL_ASSIGNMENTS).map(([agentId, cfg]) => ({
        agentId, provider: cfg.provider, model: cfg.model,
      }));
      res.json({ proposals, current });
    } catch (e: any) {
      res.status(500).json({ error: e?.message || "Failed to load proposals" });
    }
  });

  app.post("/api/admin/model-upgrades/run-now", requireRole("admin", "trustee"), async (_req: Request, res: Response) => {
    try {
      const result = await runNightlyModelEvaluation();
      res.json(result);
    } catch (e: any) {
      res.status(500).json({ error: e?.message || "Failed to run evaluator" });
    }
  });

  app.post("/api/admin/model-upgrades/proposals/:id/apply", requireRole("admin", "trustee"), async (req: Request, res: Response) => {
    try {
      const id = req.params.id;
      const reviewer = (req as any).user?.username || (req as any).user?.id || "trustee";
      const [proposal] = await db.select().from(agentUpgradeProposals).where(eq(agentUpgradeProposals.id, id)).limit(1);
      if (!proposal) return res.status(404).json({ error: "Proposal not found" });
      if (proposal.status !== "proposed") {
        return res.status(409).json({ error: `Proposal already ${proposal.status}` });
      }
      if (!isAgentProvider(proposal.proposedProvider)) {
        return res.status(400).json({ error: `Unsupported provider in proposal: ${proposal.proposedProvider}` });
      }
      // Wrap proposal status update + history insert in a transaction so we
      // never end up with applied-but-no-history (or vice versa). Runtime
      // override + reload are fired only after the DB write commits.
      await db.transaction(async (tx) => {
        await tx.update(agentUpgradeProposals)
          .set({ status: "applied", reviewedBy: reviewer, reviewedAt: new Date() })
          .where(eq(agentUpgradeProposals.id, id));
        await tx.insert(agentUpgradeHistory).values({
          proposalId: proposal.id,
          agentId: proposal.agentId,
          fromProvider: proposal.currentProvider,
          fromModel: proposal.currentModel,
          toProvider: proposal.proposedProvider,
          toModel: proposal.proposedModel,
          appliedBy: reviewer,
        });
      });
      // Now mutate runtime registry + fire reload listeners so the very next
      // request picks up the new provider/model without a process restart.
      applyAgentModelOverride(proposal.agentId, proposal.proposedProvider, proposal.proposedModel);
      try {
        await db.insert(sentinelNotifications).values({
          type: 'system_alert',
          title: `Agent Model Reloaded — ${proposal.agentId}`,
          message: `${proposal.agentId} now routes to ${proposal.proposedProvider}/${proposal.proposedModel} (was ${proposal.currentProvider}/${proposal.currentModel}). Applied by ${reviewer}.`,
          agentId: proposal.agentId,
          priority: 2,
        });
      } catch (notifyErr) {
        // non-fatal
      }
      res.json({ success: true });
    } catch (e: any) {
      res.status(500).json({ error: e?.message || "Failed to apply proposal" });
    }
  });

  app.post("/api/admin/model-upgrades/proposals/:id/reject", requireRole("admin", "trustee"), async (req: Request, res: Response) => {
    try {
      const id = req.params.id;
      const reviewer = (req as any).user?.username || (req as any).user?.id || "trustee";
      const notes = typeof req.body?.notes === "string" ? req.body.notes : null;
      const [proposal] = await db.select().from(agentUpgradeProposals).where(eq(agentUpgradeProposals.id, id)).limit(1);
      if (!proposal) return res.status(404).json({ error: "Proposal not found" });
      if (proposal.status !== "proposed") {
        return res.status(409).json({ error: `Proposal already ${proposal.status}` });
      }
      await db.update(agentUpgradeProposals)
        .set({ status: "rejected", reviewedBy: reviewer, reviewedAt: new Date(), reviewNotes: notes })
        .where(eq(agentUpgradeProposals.id, id));
      res.json({ success: true });
    } catch (e: any) {
      res.status(500).json({ error: e?.message || "Failed to reject proposal" });
    }
  });
}
