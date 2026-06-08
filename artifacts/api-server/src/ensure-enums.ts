import { db } from "./db";
import { sql } from "drizzle-orm";
import * as schema from "@shared/schema";

export type PgEnumLike = { enumName: string; enumValues: readonly string[] };

export function isPgEnum(value: unknown): value is PgEnumLike {
  return (
    typeof value === "function" &&
    value !== null &&
    typeof (value as { enumName?: unknown }).enumName === "string" &&
    Array.isArray((value as { enumValues?: unknown }).enumValues)
  );
}

/**
 * Idempotently sync every `pgEnum` declared in `@shared/schema` with the live
 * database. For each declared enum that already exists in the DB, this adds any
 * code-declared values the DB is missing via
 * `ALTER TYPE ... ADD VALUE IF NOT EXISTS`.
 *
 * This replaces hand-maintained per-enum ensure lists: any new value added to a
 * `pgEnum` in the schema is picked up automatically at boot and test-setup time,
 * so the enum-drift guard rarely fails in practice and effectively only fails on
 * truly missing enum *types* (which this routine intentionally does NOT create —
 * a missing type signals a migration is required and should surface loudly).
 *
 * `ALTER TYPE ... ADD VALUE` cannot run inside a transaction block on older
 * Postgres, so each statement is issued through `db.execute` (autocommit).
 */
export async function ensureEnumValues(
  logWarn: (message: string) => void = (m) => console.warn(m),
): Promise<void> {
  const declaredEnums = (Object.values(schema) as unknown[])
    .filter(isPgEnum)
    .map((e) => ({ name: e.enumName, values: e.enumValues }));

  if (declaredEnums.length === 0) return;

  const result = await db.execute(
    sql`SELECT t.typname AS enum_name, e.enumlabel AS value
        FROM pg_enum e
        JOIN pg_type t ON t.oid = e.enumtypid`,
  );

  const liveByEnum = new Map<string, Set<string>>();
  for (const row of result.rows as { enum_name: string; value: string }[]) {
    let set = liveByEnum.get(row.enum_name);
    if (!set) {
      set = new Set<string>();
      liveByEnum.set(row.enum_name, set);
    }
    set.add(row.value);
  }

  for (const { name, values } of declaredEnums) {
    const live = liveByEnum.get(name);

    // Type does not exist in the DB at all — do not auto-create it. Leave it for
    // the drift guard to flag so a real migration gets written.
    if (!live || live.size === 0) continue;

    const missing = values.filter((value) => !live.has(value));

    for (const value of missing) {
      const escaped = value.replace(/'/g, "''");
      try {
        await db.execute(
          sql.raw(`ALTER TYPE "${name}" ADD VALUE IF NOT EXISTS '${escaped}'`),
        );
      } catch (err: any) {
        logWarn(
          `[ensure-enums] ${name} '${value}' ensure failed (non-fatal): ${err?.message ?? err}`,
        );
      }
    }
  }
}

export type MissingEnumType = {
  /** The pgEnum type name declared in `@shared/schema`. */
  name: string;
  /** The code-declared values the type should hold once created. */
  values: readonly string[];
  /** A ready-to-run `CREATE TYPE` statement that provisions the missing type. */
  createTypeSql: string;
};

/**
 * Detect every `pgEnum` declared in `@shared/schema` whose enum *type* does not
 * exist in the live database at all. Unlike `ensureEnumValues` (which auto-adds
 * missing values to existing types), this routine deliberately does NOT create
 * the type — a missing type signals a real schema migration is required. It just
 * reports the gap so the caller can raise a loud, operator-facing alert.
 *
 * Without this, a missing enum type stays invisible until an INSERT into the
 * affected data category crashes in production with
 * `type "<name>" does not exist` — and nobody runs the drift test there.
 */
export async function detectMissingEnumTypes(): Promise<MissingEnumType[]> {
  const declaredEnums = (Object.values(schema) as unknown[])
    .filter(isPgEnum)
    .map((e) => ({ name: e.enumName, values: e.enumValues }));

  if (declaredEnums.length === 0) return [];

  const result = await db.execute(
    sql`SELECT typname FROM pg_type WHERE typtype = 'e'`,
  );

  const liveTypes = new Set(
    (result.rows as { typname: string }[]).map((r) => r.typname),
  );

  const missing: MissingEnumType[] = [];
  for (const { name, values } of declaredEnums) {
    if (liveTypes.has(name)) continue;

    const renderedValues = values
      .map((v) => `'${v.replace(/'/g, "''")}'`)
      .join(", ");

    missing.push({
      name,
      values,
      createTypeSql: `CREATE TYPE "${name}" AS ENUM (${renderedValues});`,
    });
  }

  return missing;
}

/**
 * A `CREATE TYPE ... AS ENUM (...)` statement is *purely additive*: it brings a
 * brand-new enum type into existence without touching any existing table, row,
 * or type. That makes it the one missing-type repair that is safe to run
 * unattended (a missing type, by definition, has no live column depending on it
 * yet). Any other shape — `ALTER`, `DROP`, multiple statements, a stray `;` — is
 * rejected so the guarded self-heal never runs something destructive.
 *
 * The `createTypeSql` produced by `detectMissingEnumTypes` always matches; this
 * guard is defense-in-depth in case a caller passes a hand-built statement.
 */
export function isAdditiveCreateTypeSql(createTypeSql: string): boolean {
  const trimmed = createTypeSql.trim();
  if (!/^CREATE TYPE\s+"[^"]+"\s+AS ENUM\s*\(.*\)\s*;?$/is.test(trimmed)) {
    return false;
  }
  // Reject any embedded statement separator (only a single trailing `;` is ok).
  const withoutTrailing = trimmed.replace(/;\s*$/, "");
  return !withoutTrailing.includes(";");
}

export type AutoProvisionEnumResult = {
  /** Types whose `CREATE TYPE` ran successfully. */
  provisioned: MissingEnumType[];
  /** Types that could not be created (with the reason), still needing a migration. */
  failed: { type: MissingEnumType; error: string }[];
};

/**
 * Guarded self-heal for missing enum *types*. Given the gaps reported by
 * `detectMissingEnumTypes`, this issues the additive `CREATE TYPE` for each one
 * so a fresh prod DB provisions the data category instead of just warning.
 *
 * This is deliberately *not* called by default — `detectMissingEnumTypes` warns,
 * and the caller decides (behind an explicit env flag) whether to also heal.
 * Only purely-additive `CREATE TYPE` statements are run; anything else is left
 * for a human-reviewed migration and reported via `failed`.
 *
 * Each statement runs through `db.execute` (autocommit) and failures are
 * non-fatal so an unrelated permission error can't wedge boot.
 */
export async function autoProvisionMissingEnumTypes(
  missing: MissingEnumType[],
  logFn: (message: string) => void = (m) => console.log(m),
): Promise<AutoProvisionEnumResult> {
  const provisioned: MissingEnumType[] = [];
  const failed: { type: MissingEnumType; error: string }[] = [];

  for (const type of missing) {
    if (!isAdditiveCreateTypeSql(type.createTypeSql)) {
      const error = "not a purely-additive CREATE TYPE statement; left for a migration";
      failed.push({ type, error });
      logFn(`[ensure-enums] skipped auto-provision of "${type.name}": ${error}`);
      continue;
    }

    try {
      await db.execute(sql.raw(type.createTypeSql));
      provisioned.push(type);
      logFn(`[ensure-enums] auto-provisioned missing enum type "${type.name}" (CREATE TYPE)`);
    } catch (err: any) {
      const error = err?.message ?? String(err);
      failed.push({ type, error });
      logFn(`[ensure-enums] auto-provision of "${type.name}" failed (non-fatal): ${error}`);
    }
  }

  return { provisioned, failed };
}

/** Minimal sentinel surface the missing-data-category handler depends on. */
export type DataCategorySentinel = {
  notifyMissingDataCategories(
    missing: { name: string; createTypeSql: string }[],
  ): Promise<void>;
  notifyProvisionedDataCategories(
    provisioned: { name: string; createTypeSql: string }[],
  ): Promise<void>;
};

/**
 * Decide what to do about missing enum *types* once detection has found them.
 *
 * This is the boot-time gate that keeps the data-category self-heal OFF unless an
 * operator explicitly opts in via `AUTO_PROVISION_MISSING_ENUM_TYPES=true`:
 *
 * - `autoHealEnabled === false` (default): warn only — raise the
 *   `notifyMissingDataCategories` alert and run NO `CREATE TYPE`. A fresh prod DB
 *   must never mutate its own schema unless explicitly told to.
 * - `autoHealEnabled === true`: auto-provision the purely-additive types, then
 *   raise the distinct `notifyProvisionedDataCategories` alert for what healed and
 *   fall back to `notifyMissingDataCategories` for anything that still needs a
 *   reviewed migration.
 *
 * Extracted from the startup wiring so the off/on branch is unit-testable without
 * booting the whole server.
 */
export async function handleMissingEnumTypes(params: {
  missing: MissingEnumType[];
  autoHealEnabled: boolean;
  sentinel: DataCategorySentinel;
  logFn?: (message: string) => void;
}): Promise<void> {
  const { missing, autoHealEnabled, sentinel } = params;
  const logFn = params.logFn ?? ((m) => console.log(m));

  if (missing.length === 0) return;

  // Flag off (default): never run a CREATE TYPE — warn only.
  if (!autoHealEnabled) {
    await sentinel.notifyMissingDataCategories(missing);
    return;
  }

  // Flag on: guarded self-heal, then a distinct provisioned alert.
  const { provisioned, failed } = await autoProvisionMissingEnumTypes(missing, logFn);
  if (provisioned.length > 0) {
    await sentinel.notifyProvisionedDataCategories(provisioned);
  }
  const stillMissing = failed.map((f) => f.type);
  if (stillMissing.length > 0) {
    await sentinel.notifyMissingDataCategories(stillMissing);
  }
}
