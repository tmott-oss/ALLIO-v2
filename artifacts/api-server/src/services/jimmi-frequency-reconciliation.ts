import { db } from "../db";
import {
  sentinelNotifications,
  JIMMI_PT_MASTER_SOURCES,
  JIMMI_RANK_MIN,
  JIMMI_RANK_MAX,
  JIMMI_ATTRIBUTION,
} from "@shared/schema";
import { sql } from "drizzle-orm";
import { LEGACY_FREQUENCY_PRESETS_ARCHIVE } from "../data/legacy-frequency-presets.archive";
import { writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

const JIMMI_SOURCES_MUTABLE: string[] = [...JIMMI_PT_MASTER_SOURCES];

const LEDGER_DIR = process.env.TRUSTEE_LEDGER_DIR || "/tmp/trustee-ledgers";

/**
 * Trustee reconciliation (Task #195).
 *
 * Emits one SENTINEL system_alert at server boot AND writes a per-row CSV
 * ledger to disk so the audit trail records:
 *   - every legacy hardcoded preset that was REMOVED,
 *   - every resonance_library row that was QUARANTINED (non-Jimmi source),
 *   - every Jimmi row that is OUT-OF-RANK and therefore now hidden from
 *     members (re-tag candidates: rank < 5 or rank > 50),
 *   - per-surface BEFORE/AFTER card-count gap analysis for the three
 *     member-facing surfaces (frequency-library, plasma protocols, KB).
 */
export async function emitFrequencyReconciliationReport(): Promise<void> {
  try {
    const jimmiSourceList = sql.join(JIMMI_SOURCES_MUTABLE.map(s => sql`${s}`), sql`, `);

    const jimmiCounts = await db.execute(sql`
      SELECT source, count(*)::int AS n
      FROM resonance_library
      WHERE source IN (${jimmiSourceList})
      GROUP BY source
      ORDER BY source
    `);
    const quarantinedRows = await db.execute(sql`
      SELECT id, source, slug, title, min_hz, max_hz, modality, rank
      FROM resonance_library
      WHERE source NOT IN (${jimmiSourceList})
      ORDER BY source, min_hz
    `);
    const outOfRankRows = await db.execute(sql`
      SELECT id, source, slug, title, min_hz, max_hz, modality, rank
      FROM resonance_library
      WHERE source IN (${jimmiSourceList})
        AND (rank < ${JIMMI_RANK_MIN} OR rank > ${JIMMI_RANK_MAX})
      ORDER BY rank, source
    `);

    // Per-surface gap analysis (BEFORE: any Jimmi source; AFTER: Jimmi + rank window).
    const surfaceGap = await db.execute(sql`
      SELECT
        modality,
        count(*)::int AS before_count,
        count(*) FILTER (WHERE rank BETWEEN ${JIMMI_RANK_MIN} AND ${JIMMI_RANK_MAX})::int AS after_count
      FROM resonance_library
      WHERE source IN (${jimmiSourceList})
      GROUP BY modality
      ORDER BY modality
    `);

    const jimmiTotal = jimmiCounts.rows.reduce((sum: number, r: any) => sum + Number(r.n || 0), 0);
    const quarantinedTotal = quarantinedRows.rows.length;
    const outOfRankTotal = outOfRankRows.rows.length;
    const removedHardcodedTotal = LEGACY_FREQUENCY_PRESETS_ARCHIVE.length;

    // Per-row CSV ledger
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    await mkdir(LEDGER_DIR, { recursive: true });
    const ledgerPath = join(LEDGER_DIR, `frequency-reconciliation-${stamp}.csv`);

    const csvLines: string[] = [
      "action,scope,source,id_or_slug,title,frequency_hz,modality_or_category,rank,note",
    ];

    for (const p of LEGACY_FREQUENCY_PRESETS_ARCHIVE) {
      csvLines.push(csvField([
        "removed",
        "hardcoded_seed",
        "FREQUENCY_PRESETS",
        "",
        p.title,
        String(p.frequencyHz),
        p.category,
        "",
        "Quarantined — not of confirmed Jimmi PT Master Library 2025 provenance",
      ]));
    }
    for (const r of quarantinedRows.rows as any[]) {
      csvLines.push(csvField([
        "quarantined",
        "resonance_library",
        String(r.source ?? ""),
        String(r.id ?? r.slug ?? ""),
        String(r.title ?? ""),
        formatHz(r.min_hz, r.max_hz),
        String(r.modality ?? ""),
        String(r.rank ?? ""),
        "Hidden from members; trustee-only via ?includeNonJimmi=1",
      ]));
    }
    for (const r of outOfRankRows.rows as any[]) {
      csvLines.push(csvField([
        "retag_candidate",
        "resonance_library",
        String(r.source ?? ""),
        String(r.id ?? r.slug ?? ""),
        String(r.title ?? ""),
        formatHz(r.min_hz, r.max_hz),
        String(r.modality ?? ""),
        String(r.rank ?? ""),
        `Jimmi-source row outside rank window [${JIMMI_RANK_MIN}, ${JIMMI_RANK_MAX}]; consider re-ranking or leaving hidden`,
      ]));
    }
    csvLines.push("");
    csvLines.push("# Per-surface BEFORE/AFTER gap analysis (member-facing card counts)");
    csvLines.push("modality,before_jimmi_total,after_rank_filtered,gap_hidden_by_rank_window");
    for (const r of surfaceGap.rows as any[]) {
      const before = Number(r.before_count || 0);
      const after = Number(r.after_count || 0);
      csvLines.push(`${r.modality ?? ""},${before},${after},${before - after}`);
    }

    await writeFile(ledgerPath, csvLines.join("\n"), "utf8");

    const message = [
      `Frequency provenance lockdown active. Member surfaces now serve ${JIMMI_ATTRIBUTION} only, rank window [${JIMMI_RANK_MIN}, ${JIMMI_RANK_MAX}].`,
      `Allowed Jimmi sources (${jimmiTotal} total): ${jimmiCounts.rows.map((r: any) => `${r.source}=${r.n}`).join(", ") || "none"}.`,
      `Hardcoded presets removed: ${removedHardcodedTotal} (archived in src/data/legacy-frequency-presets.archive.ts).`,
      `Quarantined resonance_library rows: ${quarantinedTotal}.`,
      `Jimmi-source rows hidden by rank window (re-tag candidates): ${outOfRankTotal}.`,
      `/api/frequencies/rife-protocols returns [] and emits a SENTINEL warning on access.`,
      `Per-row ledger + per-surface gap analysis: ${ledgerPath}.`,
    ].join(" ");

    // Suppress duplicate notifications. This function runs on every API server
    // boot — without this guard, every pm2 restart pushed a fresh "lockdown
    // reconciled" row into the Sentinel feed (115 rows/24h on 2026-05-21,
    // ~6/hour from restart loops). Only insert if no identical row in last 24h.
    const recent: any = await db.execute(sql`
      SELECT id FROM sentinel_notifications
      WHERE title = 'Jimmi PT Master Library lockdown reconciled'
        AND created_at > NOW() - INTERVAL '24 hours'
      LIMIT 1
    `);
    const hasRecent = (recent?.rows?.length ?? recent?.length ?? 0) > 0;
    if (hasRecent) {
      console.log("[Trustee] Suppressed duplicate Jimmi reconciliation notification (already emitted in last 24h)");
    } else {
      await db.insert(sentinelNotifications).values({
        type: "system_alert",
        title: "Jimmi PT Master Library lockdown reconciled",
        message,
        agentId: "TRUSTEE",
        division: "MEDICAL",
        priority: 2,
        outputUrl: ledgerPath,
      });
    }

    console.log(
      `[Trustee] Frequency reconciliation report emitted: ${jimmiTotal} Jimmi entries, ${quarantinedTotal} quarantined, ${outOfRankTotal} out-of-rank, ${removedHardcodedTotal} hardcoded removed. Ledger: ${ledgerPath}`,
    );
  } catch (error: any) {
    console.warn("[Trustee] Frequency reconciliation report failed:", error?.message);
  }
}

function formatHz(min: any, max: any): string {
  if (min != null && max != null && min !== max) return `${min}-${max}`;
  return String(min ?? max ?? "");
}

function csvField(values: string[]): string {
  return values
    .map(v => {
      const s = (v ?? "").replace(/\r?\n/g, " ");
      return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    })
    .join(",");
}
