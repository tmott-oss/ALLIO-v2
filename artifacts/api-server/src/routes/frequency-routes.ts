import { type Express, type NextFunction, type Request, type Response } from "express";
import { storage } from "../storage";
import { requireAuth, requireRole } from "../middleware/auth";
import { generateToneWav, FREQUENCY_PRESETS, CATEGORY_SEED_DATA } from "../services/frequency-generator";
import { RIFE_SAFETY_GUIDELINES, RIFE_CATEGORY_INFO } from "../data/rife-frequency-protocols";
import { db } from "../db";
import {
  resonanceLibrary,
  resonanceDiscoveryQueue,
  sentinelNotifications,
  JIMMI_PT_MASTER_SOURCES,
  JIMMI_RANK_MIN,
  JIMMI_RANK_MAX,
  JIMMI_ATTRIBUTION,
  type ResonanceLibraryEntry,
} from "@shared/schema";
import { and, asc, between, eq, ilike, inArray, or, sql as dsql } from "drizzle-orm";

const JIMMI_SOURCES_MUTABLE: string[] = [...JIMMI_PT_MASTER_SOURCES];

/**
 * Project a Jimmi PT Master resonance_library entry into the legacy
 * `Frequency` shape consumed by /frequency-library and similar UIs.
 */
function resonanceToLegacyFrequency(entry: ResonanceLibraryEntry) {
  const primary =
    entry.primaryFrequenciesHz?.[0] ??
    entry.allFrequenciesHz?.[0] ??
    (entry.items?.[0]?.frequencyMilliHz ? entry.items[0].frequencyMilliHz / 1000 : 0);
  const waveform = (entry.waveforms?.[0] || "sine").toLowerCase();
  const mappedWaveform = ["sine", "square", "triangle", "sawtooth"].includes(waveform)
    ? waveform
    : "sine";
  const categoryFromModality: Record<string, string> = {
    modern_plasma: "rife",
    rife_legacy: "rife",
    schumann: "schumann",
    tesla: "healing",
    solfeggio: "solfeggio",
    pemf: "healing",
    scalar: "healing",
  };
  return {
    id: entry.id,
    title: entry.title,
    description: entry.description ?? entry.rationale ?? null,
    frequencyHz: String(primary || 0),
    waveformType: mappedWaveform,
    durationSeconds: Math.min(Math.max(entry.totalDurationSec || 300, 30), 3600),
    category: categoryFromModality[entry.modality] || entry.category || "rife",
    purpose: entry.rationale ?? entry.description ?? null,
    sourceAgent: JIMMI_ATTRIBUTION,
    audioUrl: null as string | null,
    audioBase64: null as string | null,
    driveFileId: null as string | null,
    tags: [
      `source:${entry.source}`,
      `modality:${entry.modality}`,
      `slug:${entry.slug}`,
      "jimmi-pt-master-2025",
    ],
    isFeatured: entry.rank <= 10,
    isActive: true,
    playCount: 0,
    createdBy: null as string | null,
    createdAt: entry.createdAt ? new Date(entry.createdAt).toISOString() : null,
    provenance: {
      source: entry.source,
      sourceFile: entry.sourceFile,
      modality: entry.modality,
      rank: entry.rank,
      attribution: JIMMI_ATTRIBUTION,
      slug: entry.slug,
      allFrequenciesHz: entry.primaryFrequenciesHz,
    },
  };
}

async function logSentinelWarning(reason: string, metadata: Record<string, unknown>) {
  try {
    await db.insert(sentinelNotifications).values({
      type: "system_alert",
      title: "Non-Jimmi frequency request blocked",
      message: `${reason} | ${JSON.stringify(metadata).slice(0, 800)}`,
      agentId: "TRUSTEE",
      division: "MEDICAL",
      priority: 2,
    });
  } catch (err: any) {
    console.warn("[Frequencies] SENTINEL warning insert failed:", err?.message);
  }
}

export function registerFrequencyRoutes(app: Express) {
  // RESONANCE ranked library — Jimmi's PT Master + curated PulsedTech entries.
  // Other modality sources (raw solfeggio/tesla/schumann archives) are kept in
  // the table for Trustee review but never surfaced to members unless
  // ?includeNonJimmi=1 is passed (which fires a SENTINEL warning).
  // Conditional auth gate: only the trustee debug bypass requires auth, the
  // default Jimmi-only listing stays public for members.
  // Always log a SENTINEL warning for any ?includeNonJimmi=1 attempt BEFORE
  // gating on auth, so the integrity audit trail captures unauthenticated
  // probes too. Then enforce trustee/admin auth; the in-handler logic still
  // adds context (allowed vs blocked) for the trustee case.
  const includeNonJimmiAuthGate = (req: Request, res: Response, next: NextFunction): void => {
    if (String((req.query as any).includeNonJimmi || "") !== "1") {
      next();
      return;
    }
    const u = (req as any).user;
    void logSentinelWarning("?includeNonJimmi=1 access attempt", {
      path: req.originalUrl,
      ip: req.ip,
      userId: u?.id ?? null,
      role: u?.role ?? "anonymous",
    });
    requireAuth(req, res, () => requireRole("trustee")(req, res, next));
  };

  app.get("/api/frequencies/resonance-library", includeNonJimmiAuthGate, async (req: Request, res: Response) => {
    try {
      const { category, modality, search, limit, includeNonJimmi } = req.query;
      const filters: any[] = [];
      if (category && category !== "all") filters.push(eq(resonanceLibrary.category, String(category)));
      if (modality && modality !== "all") filters.push(eq(resonanceLibrary.modality, String(modality)));
      if (search && typeof search === "string") {
        const q = `%${search.toLowerCase()}%`;
        filters.push(or(
          ilike(resonanceLibrary.title, q),
          ilike(resonanceLibrary.description, q),
          ilike(resonanceLibrary.slug, q),
        )!);
      }

      // Members and unauthenticated callers ALWAYS get the Jimmi-only filter.
      // The ?includeNonJimmi=1 escape hatch is honored only for an
      // authenticated trustee role; any other caller passing it gets the
      // bypass silently dropped and a SENTINEL warning is logged.
      const wantNonJimmi = String(includeNonJimmi || "") === "1";
      // Trustee detection mirrors middleware/auth.ts requireRole(): trustee
      // status comes from email pattern OR wpRoles, not a single role string.
      const trusteeUser = (req as any).user;
      const trusteeEmail = String(trusteeUser?.email || "").toLowerCase();
      const trusteeWpRoles: string[] = trusteeUser?.wpRoles || [];
      const isTrustee =
        wantNonJimmi &&
        !!trusteeUser &&
        (trusteeEmail.includes("blake") ||
          trusteeWpRoles.includes("administrator") ||
          trusteeWpRoles.includes("trustee"));

      if (!wantNonJimmi || !isTrustee) {
        filters.push(inArray(resonanceLibrary.source, JIMMI_SOURCES_MUTABLE));
        filters.push(between(resonanceLibrary.rank, JIMMI_RANK_MIN, JIMMI_RANK_MAX));
      }
      if (wantNonJimmi && !isTrustee) {
        await logSentinelWarning(
          "Unauthorized ?includeNonJimmi=1 attempt blocked",
          { path: req.originalUrl, ip: req.ip, userId: trusteeUser?.id ?? null },
        );
      } else if (wantNonJimmi && isTrustee) {
        await logSentinelWarning(
          "Trustee viewed quarantined resonance entries via ?includeNonJimmi=1",
          { path: req.originalUrl, userId: trusteeUser?.id ?? null },
        );
      }

      const lim = Math.min(parseInt(String(limit ?? "200"), 10) || 200, 500);
      const rows = await db.select().from(resonanceLibrary)
        .where(filters.length ? and(...filters) : undefined)
        .orderBy(asc(resonanceLibrary.rank), asc(resonanceLibrary.title))
        .limit(lim);

      const counts = await db.execute(dsql`
        SELECT modality, count(*)::int AS n FROM resonance_library
        WHERE source IN (${dsql.join(JIMMI_SOURCES_MUTABLE.map(s => dsql`${s}`), dsql`, `)})
        ${filters.length && category && category !== "all" ? dsql`AND category = ${String(category)}` : dsql``}
        GROUP BY modality ORDER BY n DESC
      `);
      res.json({
        entries: rows,
        countsByModality: counts.rows,
        attribution: JIMMI_ATTRIBUTION,
        rankingPolicy:
          "Jimmi PT Master Library 2025 only (source IN pt-master-2025, pulsedtech-curated). Lower rank = preferred.",
      });
    } catch (error: any) {
      console.error("[Frequencies] Resonance library error:", error);
      res.status(500).json({ error: "Failed to fetch resonance library" });
    }
  });

  app.get("/api/frequencies/resonance-library/:slug", requireAuth, async (req: Request, res: Response) => {
    try {
      const row = await db.select().from(resonanceLibrary).where(eq(resonanceLibrary.slug, req.params.slug)).limit(1);
      if (!row.length) return res.status(404).json({ error: "Not found" });
      const entry = row[0];
      const inJimmi = JIMMI_SOURCES_MUTABLE.includes(entry.source);
      const inRank = entry.rank >= JIMMI_RANK_MIN && entry.rank <= JIMMI_RANK_MAX;
      if (!inJimmi || !inRank) {
        await logSentinelWarning("Non-Jimmi or out-of-rank resonance entry detail requested", {
          slug: req.params.slug,
          source: entry.source,
          rank: entry.rank,
        });
        return res.status(404).json({ error: "Not found" });
      }
      res.json(entry);
    } catch (error: any) {
      console.error("[Frequencies] Resonance library detail error:", error);
      res.status(500).json({ error: "Failed to fetch entry" });
    }
  });

  app.get("/api/frequencies/discovery-queue", requireAuth, requireRole("trustee"), async (_req: Request, res: Response) => {
    try {
      const rows = await db.select().from(resonanceDiscoveryQueue)
        .orderBy(asc(resonanceDiscoveryQueue.status), asc(resonanceDiscoveryQueue.createdAt));
      res.json(rows);
    } catch (error: any) {
      console.error("[Frequencies] Discovery queue error:", error);
      res.status(500).json({ error: "Failed to fetch discovery queue" });
    }
  });

  // Legacy /api/frequencies — now projects Jimmi PT Master entries from
  // resonance_library into the legacy Frequency shape so the existing
  // /frequency-library UI keeps working without surfacing unverified
  // hardcoded presets.
  app.get("/api/frequencies", requireAuth, async (req: Request, res: Response) => {
    try {
      const { category, search, featured } = req.query;
      const filters: any[] = [
        inArray(resonanceLibrary.source, JIMMI_SOURCES_MUTABLE),
        between(resonanceLibrary.rank, JIMMI_RANK_MIN, JIMMI_RANK_MAX),
      ];
      if (search && typeof search === "string") {
        const q = `%${search.toLowerCase()}%`;
        filters.push(or(
          ilike(resonanceLibrary.title, q),
          ilike(resonanceLibrary.description, q),
          ilike(resonanceLibrary.slug, q),
        )!);
      }
      const rows = await db.select().from(resonanceLibrary)
        .where(and(...filters))
        .orderBy(asc(resonanceLibrary.rank), asc(resonanceLibrary.title))
        .limit(500);

      let projected = rows.map(resonanceToLegacyFrequency);
      if (category && category !== "all") {
        projected = projected.filter(p => p.category === String(category));
      }
      if (featured === "true") {
        projected = projected.filter(p => p.isFeatured);
      }
      res.json(projected);
    } catch (error: any) {
      console.error("[Frequencies] List error:", error);
      res.status(500).json({ error: "Failed to fetch frequencies" });
    }
  });

  app.get("/api/frequencies/categories", requireAuth, async (_req: Request, res: Response) => {
    try {
      const categories = await storage.getFrequencyCategories();
      res.json(categories);
    } catch (error: any) {
      console.error("[Frequencies] Categories error:", error);
      res.status(500).json({ error: "Failed to fetch categories" });
    }
  });

  // Quarantined: hardcoded RIFE_FREQUENCY_PROTOCOLS list removed under
  // Trustee directive. Member-facing surfaces must use the resonance_library
  // (Jimmi PT Master Library 2025) only. Endpoint kept for compatibility
  // but returns an empty list and logs a SENTINEL warning if invoked.
  app.get("/api/frequencies/rife-protocols", requireAuth, async (req: Request, res: Response) => {
    await logSentinelWarning(
      "Deprecated /api/frequencies/rife-protocols accessed — returning empty list",
      { query: req.query, ip: req.ip },
    );
    res.json([]);
  });

  app.get("/api/frequencies/rife-protocols/:id", requireAuth, async (req: Request, res: Response) => {
    await logSentinelWarning(
      "Deprecated /api/frequencies/rife-protocols/:id accessed",
      { id: req.params.id, ip: req.ip },
    );
    res.status(404).json({
      error: "Legacy Rife protocol library has been quarantined.",
      attribution: JIMMI_ATTRIBUTION,
    });
  });

  app.get("/api/frequencies/rife-safety", requireAuth, async (_req: Request, res: Response) => {
    try {
      res.json({
        safety: RIFE_SAFETY_GUIDELINES,
        categories: RIFE_CATEGORY_INFO,
        attribution: JIMMI_ATTRIBUTION,
      });
    } catch (error: any) {
      console.error("[Frequencies] Safety guidelines error:", error);
      res.status(500).json({ error: "Failed to fetch safety guidelines" });
    }
  });

  app.get("/api/frequencies/:id", requireAuth, async (req: Request, res: Response) => {
    try {
      // resonance_library is the SINGLE source of truth for member-facing
      // frequency details under Trustee directive #195. The legacy
      // storage.getFrequency fallback was removed because it could surface
      // entries that bypass both the source and rank checks.
      const row = await db.select().from(resonanceLibrary).where(eq(resonanceLibrary.id, req.params.id)).limit(1);
      if (!row.length) {
        return res.status(404).json({ error: "Frequency not found" });
      }
      const entry = row[0];
      const inJimmi = JIMMI_SOURCES_MUTABLE.includes(entry.source);
      const inRank = entry.rank >= JIMMI_RANK_MIN && entry.rank <= JIMMI_RANK_MAX;
      if (!inJimmi || !inRank) {
        await logSentinelWarning("Non-Jimmi or out-of-rank frequency detail requested", {
          id: req.params.id,
          source: entry.source,
          rank: entry.rank,
          inJimmi,
          inRank,
        });
        return res.status(404).json({ error: "Frequency not found" });
      }
      return res.json(resonanceToLegacyFrequency(entry));
    } catch (error: any) {
      console.error("[Frequencies] Get error:", error);
      res.status(500).json({ error: "Failed to fetch frequency" });
    }
  });

  app.post("/api/frequencies/:id/play", requireAuth, async (req: Request, res: Response) => {
    try {
      await storage.incrementFrequencyPlayCount(req.params.id);
      res.json({ success: true });
    } catch (error: any) {
      // Resonance entries don't have a play_count column; ignore.
      res.json({ success: true });
    }
  });

  app.post("/api/frequencies/generate-tone", requireAuth, async (req: Request, res: Response) => {
    try {
      const { frequencyHz, durationSeconds, waveformType, saveToLibrary, title, category } = req.body;

      if (!frequencyHz || frequencyHz < 1 || frequencyHz > 20000) {
        return res.status(400).json({ error: "Frequency must be between 1 and 20000 Hz" });
      }

      const tone = generateToneWav({
        frequencyHz,
        durationSeconds: durationSeconds || 30,
        waveformType: waveformType || "sine",
      });

      if (saveToLibrary) {
        const freq = await storage.createFrequency({
          title: title || `${frequencyHz} Hz ${waveformType || "sine"} tone`,
          description: `Generated ${waveformType || "sine"} waveform at ${frequencyHz} Hz`,
          frequencyHz: frequencyHz.toString(),
          waveformType: waveformType || "sine",
          durationSeconds: durationSeconds || 30,
          category: category || "custom",
          purpose: `Custom generated tone at ${frequencyHz} Hz`,
          sourceAgent: "USER",
          audioBase64: tone.audioBase64,
          tags: ["generated", "custom", `${frequencyHz}hz`],
          isFeatured: false,
          isActive: false, // user-generated tones aren't surfaced in the Jimmi library
        });
        return res.json({ ...tone, savedFrequency: freq });
      }

      res.json(tone);
    } catch (error: any) {
      console.error("[Frequencies] Generate tone error:", error);
      res.status(500).json({ error: "Failed to generate tone" });
    }
  });

  app.post("/api/frequencies/seed", requireRole("admin"), async (_req: Request, res: Response) => {
    try {
      for (const catData of CATEGORY_SEED_DATA) {
        try {
          await storage.createFrequencyCategory(catData);
        } catch (e: any) {
          if (!e.message?.includes("duplicate") && !e.message?.includes("unique")) {
            console.warn(`[Frequencies] Category seed warning: ${e.message}`);
          }
        }
      }
      // FREQUENCY_PRESETS is intentionally empty (Trustee directive #195).
      // Resonance library entries are seeded by scripts/seed-resonance-library.ts.
      res.json({
        success: true,
        created: 0,
        categories: CATEGORY_SEED_DATA.length,
        note: `Frequency presets are now sourced exclusively from ${JIMMI_ATTRIBUTION}. Run the resonance-library seed to refresh content.`,
        legacyPresetsRemoved: FREQUENCY_PRESETS.length === 0,
      });
    } catch (error: any) {
      console.error("[Frequencies] Seed error:", error);
      res.status(500).json({ error: "Failed to seed frequency library" });
    }
  });
}
