import { db } from '../db';
import { systemAuditConfig, type SystemAuditConfig } from '@shared/schema';
import { eq } from 'drizzle-orm';

const DEFAULT_INTERVAL_HOURS = 6;
const DEFAULT_STALE_HOURS = 24;
const CACHE_TTL_MS = 30 * 1000;

let cached: { config: SystemAuditConfig; loadedAt: number } | null = null;

function envOverride(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = parseFloat(raw);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function defaults(): SystemAuditConfig {
  return {
    id: 1,
    auditIntervalHours: envOverride('SYSTEM_AUDIT_INTERVAL_HOURS', DEFAULT_INTERVAL_HOURS),
    staleThresholdHours: envOverride('SYSTEM_AUDIT_STALE_HOURS', DEFAULT_STALE_HOURS),
    updatedAt: new Date(),
    updatedBy: null,
  };
}

export async function getAuditConfig(forceFresh = false): Promise<SystemAuditConfig> {
  if (!forceFresh && cached && Date.now() - cached.loadedAt < CACHE_TTL_MS) {
    return cached.config;
  }
  try {
    const rows = await db.select().from(systemAuditConfig).where(eq(systemAuditConfig.id, 1)).limit(1);
    const config = rows[0] ?? defaults();
    cached = { config, loadedAt: Date.now() };
    return config;
  } catch (err: any) {
    // Table may not exist yet (pre-migration) — fall back to defaults so the
    // scheduler keeps running. Anything other than missing-table is logged
    // so unexpected DB faults stay visible to operators.
    const code = err?.code ?? err?.cause?.code;
    const isMissing = code === '42P01' || /relation\s+"?system_audit_config"?\s+does not exist/i.test(String(err?.message ?? ''));
    if (!isMissing) {
      console.warn('[audit-config] Falling back to defaults; unexpected DB error:', err?.message ?? err);
    }
    const config = defaults();
    cached = { config, loadedAt: Date.now() };
    return config;
  }
}

export interface AuditConfigUpdate {
  auditIntervalHours?: number;
  staleThresholdHours?: number;
  updatedBy?: string | null;
}

export class AuditConfigUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuditConfigUnavailableError';
  }
}

function isMissingTableError(err: any): boolean {
  // Postgres error code 42P01 = undefined_table. Drizzle/pg surface it on
  // err.code (libpq) or err.cause.code depending on the driver wrapper.
  const code = err?.code ?? err?.cause?.code;
  if (code === '42P01') return true;
  const msg = String(err?.message ?? err ?? '');
  return /relation\s+"?system_audit_config"?\s+does not exist/i.test(msg);
}

export async function updateAuditConfig(update: AuditConfigUpdate): Promise<SystemAuditConfig> {
  const next: Partial<SystemAuditConfig> = { updatedAt: new Date() };
  if (typeof update.auditIntervalHours === 'number') next.auditIntervalHours = update.auditIntervalHours;
  if (typeof update.staleThresholdHours === 'number') next.staleThresholdHours = update.staleThresholdHours;
  if (update.updatedBy !== undefined) next.updatedBy = update.updatedBy;

  try {
    const existing = await db.select().from(systemAuditConfig).where(eq(systemAuditConfig.id, 1)).limit(1);
    let row: SystemAuditConfig;
    if (existing.length === 0) {
      const merged = { ...defaults(), ...next, id: 1 } as SystemAuditConfig;
      const [inserted] = await db.insert(systemAuditConfig).values(merged).returning();
      row = inserted;
    } else {
      const [updated] = await db.update(systemAuditConfig)
        .set(next)
        .where(eq(systemAuditConfig.id, 1))
        .returning();
      row = updated;
    }
    cached = { config: row, loadedAt: Date.now() };
    return row;
  } catch (err: any) {
    if (isMissingTableError(err)) {
      throw new AuditConfigUnavailableError(
        'system_audit_config table is missing — run the latest database migration (drizzle-kit push) before changing audit settings.',
      );
    }
    throw err;
  }
}

export function invalidateAuditConfigCache(): void {
  cached = null;
}

export async function getAuditIntervalMs(): Promise<number> {
  const cfg = await getAuditConfig();
  return Math.max(0.25, cfg.auditIntervalHours) * 60 * 60 * 1000;
}

export async function getStaleThresholdMs(): Promise<number> {
  const cfg = await getAuditConfig();
  return Math.max(0.25, cfg.staleThresholdHours) * 60 * 60 * 1000;
}
