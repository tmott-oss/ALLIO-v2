import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { sql } from "drizzle-orm";
import { getTableName, getTableColumns } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import * as schema from "@shared/schema";
import * as intakeSchema from "../../../../lib/shared/src/schema/intake";
import * as authSchema from "../../../../lib/shared/src/models/auth";
import * as chatSchema from "../../../../lib/shared/src/models/chat";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

interface DBColumn {
  table_name: string;
  column_name: string;
  data_type: string;
  is_nullable: string;
  column_default: string | null;
  udt_name: string;
}

export interface ColumnDrift {
  table: string;
  column: string;
  issue: "missing_from_db" | "extra_in_db" | "type_mismatch" | "nullable_mismatch";
  dbValue: string;
  schemaValue: string;
}

export interface SchemaDriftResult {
  dbTableCount: number;
  schemaTableCount: number;
  /** Tables declared in Drizzle but absent from the live DB. */
  missingFromDB: string[];
  /** Tables in the live DB with no Drizzle definition. */
  extraInDB: string[];
  columnDrift: ColumnDrift[];
  idempotencyPresent: boolean;
}

/** Minimal shape the audit needs from a drizzle node-postgres instance. */
interface ExecutableDb {
  execute: (query: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }>;
}

function extractDrizzleTables(): Map<string, Record<string, { dataType: string; notNull: boolean; hasDefault: boolean; columnName: string }>> {
  const allExports = { ...schema, ...intakeSchema, ...authSchema, ...chatSchema };
  const result = new Map<string, Record<string, { dataType: string; notNull: boolean; hasDefault: boolean; columnName: string }>>();

  for (const [, value] of Object.entries(allExports)) {
    if (value && typeof value === "object" && Symbol.for("drizzle:IsDrizzleTable") in (value as any)) {
      const table = value as PgTable;
      const tableName = getTableName(table);
      const columns = getTableColumns(table);
      const colDefs: Record<string, { dataType: string; notNull: boolean; hasDefault: boolean; columnName: string }> = {};

      for (const [propName, col] of Object.entries(columns)) {
        const c = col as any;
        colDefs[propName] = {
          columnName: c.name || propName,
          dataType: c.dataType || c.columnType || "unknown",
          notNull: c.notNull === true,
          hasDefault: c.hasDefault === true,
        };
      }

      result.set(tableName, colDefs);
    }
  }

  return result;
}

function mapPgType(dbType: string, _udtName: string): string {
  if (dbType === "character varying") return "string";
  if (dbType === "text") return "string";
  if (dbType === "integer") return "number";
  if (dbType === "bigint") return "number";
  if (dbType === "real") return "number";
  if (dbType === "double precision") return "number";
  if (dbType === "smallint") return "number";
  if (dbType === "numeric") return "string";
  if (dbType === "boolean") return "boolean";
  if (dbType === "timestamp without time zone") return "date";
  if (dbType === "timestamp with time zone") return "date";
  if (dbType === "date") return "date";
  if (dbType === "jsonb") return "json";
  if (dbType === "json") return "json";
  if (dbType === "ARRAY") return "array";
  if (dbType === "USER-DEFINED") return "enum";
  return dbType;
}

function mapDrizzleType(dt: string): string {
  if (dt === "string") return "string";
  if (dt === "number") return "number";
  if (dt === "boolean") return "boolean";
  if (dt === "date") return "date";
  if (dt === "json") return "json";
  if (dt === "array") return "array";
  if (dt === "bigint") return "number";
  return dt;
}

/**
 * Compare the Drizzle schema definitions against the live PostgreSQL
 * information_schema and return a structured drift report. Pure — performs
 * read-only queries, never writes, never calls process.exit. Safe to invoke at
 * boot (see runSchemaDriftCheckAtBoot) or from the CLI wrapper below.
 */
export async function detectSchemaDrift(database: ExecutableDb): Promise<SchemaDriftResult> {
  const drizzleTables = extractDrizzleTables();

  const tablesResult = await database.execute(sql`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    ORDER BY table_name
  `);
  const dbTableNames = (tablesResult.rows as unknown as { table_name: string }[]).map(r => r.table_name);

  const columnsResult = await database.execute(sql`
    SELECT table_name, column_name, data_type, is_nullable, column_default, udt_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
    ORDER BY table_name, ordinal_position
  `);
  const dbColumns = columnsResult.rows as unknown as DBColumn[];
  const dbColumnMap: Record<string, DBColumn[]> = {};
  for (const col of dbColumns) {
    if (!dbColumnMap[col.table_name]) dbColumnMap[col.table_name] = [];
    dbColumnMap[col.table_name].push(col);
  }

  const schemaTableNames = Array.from(drizzleTables.keys()).sort();
  const missingFromDB = schemaTableNames.filter(t => !dbTableNames.includes(t));
  const extraInDB = dbTableNames.filter(t => !schemaTableNames.includes(t) && !t.startsWith("__drizzle"));

  const columnDrift: ColumnDrift[] = [];

  for (const tableName of schemaTableNames) {
    const schemaCols = drizzleTables.get(tableName)!;
    const dbCols = dbColumnMap[tableName];

    // Whole table missing — already reported in missingFromDB; skip column diff.
    if (!dbCols) continue;

    const dbColNames = new Set(dbCols.map(c => c.column_name));
    const schemaColNames = new Set(Object.values(schemaCols).map(c => c.columnName));

    const missingCols = Array.from(schemaColNames).filter(c => !dbColNames.has(c));
    const extraCols = Array.from(dbColNames).filter(c => !schemaColNames.has(c));

    for (const mc of missingCols) {
      columnDrift.push({
        table: tableName,
        column: mc,
        issue: "missing_from_db",
        dbValue: "(absent)",
        schemaValue: "defined in schema",
      });
    }

    for (const ec of extraCols) {
      columnDrift.push({
        table: tableName,
        column: ec,
        issue: "extra_in_db",
        dbValue: "present in db",
        schemaValue: "(no schema def)",
      });
    }

    for (const [, colDef] of Object.entries(schemaCols)) {
      const dbCol = dbCols.find(c => c.column_name === colDef.columnName);
      if (!dbCol) continue;

      const dbNormType = mapPgType(dbCol.data_type, dbCol.udt_name);
      const schemaNormType = mapDrizzleType(colDef.dataType);

      if (dbNormType !== schemaNormType && dbNormType !== "enum") {
        columnDrift.push({
          table: tableName,
          column: colDef.columnName,
          issue: "type_mismatch",
          dbValue: `${dbCol.data_type} (→${dbNormType})`,
          schemaValue: `${colDef.dataType} (→${schemaNormType})`,
        });
      }

      const dbNotNull = dbCol.is_nullable === "NO";
      if (colDef.notNull && !dbNotNull && !colDef.hasDefault) {
        columnDrift.push({
          table: tableName,
          column: colDef.columnName,
          issue: "nullable_mismatch",
          dbValue: `nullable=${!dbNotNull}`,
          schemaValue: `notNull=${colDef.notNull}`,
        });
      }
    }
  }

  const idempotencyPresent =
    dbTableNames.includes("agent_idempotency") &&
    dbTableNames.includes("agent_distributed_locks") &&
    dbTableNames.includes("agent_circuit_breaker");

  return {
    dbTableCount: dbTableNames.length,
    schemaTableCount: drizzleTables.size,
    missingFromDB,
    extraInDB,
    columnDrift,
    idempotencyPresent,
  };
}

/**
 * The subset of drift that will actually crash queries at runtime: tables and
 * columns the code expects but the live DB lacks. (Type/nullable/extra drift is
 * worth knowing but won't throw on a SELECT/INSERT the way a missing column does.)
 */
export function breakingDrift(result: SchemaDriftResult): { missingTables: string[]; missingColumns: ColumnDrift[] } {
  return {
    missingTables: result.missingFromDB,
    missingColumns: result.columnDrift.filter(d => d.issue === "missing_from_db"),
  };
}

/**
 * Non-fatal boot-time guard. Runs the drift detection and logs a loud WARN for
 * any table/column the app expects but the DB is missing — surfacing the problem
 * in the boot logs BEFORE a live query crashes on it. Never throws (a failed
 * check must not take the server down). Returns the breaking-drift summary so
 * callers can act on it if they wish.
 */
export async function runSchemaDriftCheckAtBoot(
  database: ExecutableDb,
  logger: (msg: string) => void = (m) => console.warn(m),
): Promise<{ missingTables: string[]; missingColumns: ColumnDrift[] } | null> {
  try {
    const result = await detectSchemaDrift(database);
    const { missingTables, missingColumns } = breakingDrift(result);

    if (missingTables.length === 0 && missingColumns.length === 0) {
      logger(`[schema-drift] OK — ${result.schemaTableCount} schema tables aligned with ${result.dbTableCount} live tables`);
      return { missingTables, missingColumns };
    }

    logger(
      `[schema-drift] DRIFT DETECTED — ${missingTables.length} missing table(s), ` +
      `${missingColumns.length} missing column(s). The app may crash when these are queried. ` +
      `Run \`pnpm --filter @workspace/api-server run schema:audit\` for the full report, ` +
      `then \`db:push\` or add a surgical ALTER ... IF NOT EXISTS in index.ts.`
    );
    for (const t of missingTables) {
      logger(`[schema-drift]   MISSING TABLE: ${t} (declared in schema, absent from DB)`);
    }
    for (const c of missingColumns) {
      logger(`[schema-drift]   MISSING COLUMN: ${c.table}.${c.column} (declared in schema, absent from DB)`);
    }
    return { missingTables, missingColumns };
  } catch (err: any) {
    logger(`[schema-drift] check failed (non-fatal): ${err?.message ?? String(err)}`);
    return null;
  }
}

/** CLI wrapper: full human-readable audit + markdown report + drift-gated exit code. */
async function runAuditCli() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const database = drizzle(pool);

  console.log("=== FFPMA Database Schema Audit ===\n");
  console.log("Querying live database...");
  const result = await detectSchemaDrift(database);

  console.log(`Drizzle schema defines ${result.schemaTableCount} tables.`);
  console.log(`Live database has ${result.dbTableCount} tables.\n`);
  console.log(`Missing from DB: ${result.missingFromDB.length > 0 ? result.missingFromDB.join(", ") : "NONE"}`);
  console.log(`Extra in DB (no Drizzle def): ${result.extraInDB.length > 0 ? result.extraInDB.join(", ") : "NONE"}`);

  console.log("\n--- Column Drift ---");
  if (result.columnDrift.length === 0) {
    console.log("  NONE");
  } else {
    for (const d of result.columnDrift) {
      console.log(`  [${d.issue}] ${d.table}.${d.column} — DB: ${d.dbValue}, Schema: ${d.schemaValue}`);
    }
  }

  console.log(`\n--- Task #151 Idempotency Tables ---`);
  console.log(`  ${result.idempotencyPresent ? "ALL PRESENT" : "INCOMPLETE"}`);

  console.log(`\n=== AUDIT SUMMARY ===`);
  console.log(`Live DB: ${result.dbTableCount} tables | Schema: ${result.schemaTableCount} table definitions`);
  console.log(`Missing from DB: ${result.missingFromDB.length} | Extra in DB: ${result.extraInDB.length}`);
  console.log(`Column drift issues: ${result.columnDrift.length} | Idempotency: ${result.idempotencyPresent ? "ALL PRESENT" : "INCOMPLETE"}`);

  const reportLines: string[] = [];
  reportLines.push("# FFPMA Database Schema Audit Report");
  reportLines.push(`\nGenerated: ${new Date().toISOString()}`);
  reportLines.push(`\nAudit Method: Programmatic extraction of Drizzle pgTable definitions from schema.ts, models/auth.ts, models/chat.ts, schema/intake.ts cross-referenced against live PostgreSQL information_schema.`);
  reportLines.push("");
  reportLines.push("## Summary");
  reportLines.push(`- Live database tables: ${result.dbTableCount}`);
  reportLines.push(`- Drizzle schema definitions: ${result.schemaTableCount}`);
  reportLines.push(`- Missing from database: ${result.missingFromDB.length}`);
  reportLines.push(`- Extra in database (no schema def): ${result.extraInDB.length}`);
  reportLines.push(`- Column drift issues: ${result.columnDrift.length}`);
  reportLines.push(`- Idempotency tables (Task #151): ${result.idempotencyPresent ? "All present" : "INCOMPLETE"}`);

  if (result.missingFromDB.length > 0) {
    reportLines.push("\n## Tables Missing from Database");
    for (const t of result.missingFromDB) reportLines.push(`- \`${t}\``);
  }

  if (result.extraInDB.length > 0) {
    reportLines.push("\n## Tables in Database Without Schema Definition");
    for (const t of result.extraInDB) reportLines.push(`- \`${t}\``);
  }

  if (result.columnDrift.length > 0) {
    reportLines.push("\n## Column Drift Details");
    for (const d of result.columnDrift) {
      reportLines.push(`- **${d.table}.${d.column}**: ${d.issue} — DB: \`${d.dbValue}\`, Schema: \`${d.schemaValue}\``);
    }
  }

  reportLines.push("\n## Conclusion");
  if (result.missingFromDB.length === 0 && result.columnDrift.length === 0 && result.idempotencyPresent) {
    reportLines.push("Schema is fully aligned with the live database. No drift detected. All idempotency tables from Task #151 are present.");
  } else {
    reportLines.push("Drift detected — review the sections above for details.");
    if (result.missingFromDB.length > 0) {
      reportLines.push(`Run \`pnpm --filter @workspace/api-server run db:push\` to sync ${result.missingFromDB.length} missing tables.`);
    }
  }

  const outDir = path.resolve(process.cwd(), "data");
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, "schema-audit-report.md");
  fs.writeFileSync(outPath, reportLines.join("\n"));
  console.log(`\nReport saved to: ${outPath}`);

  await pool.end();
  process.exit(result.columnDrift.length > 0 || result.missingFromDB.length > 0 ? 1 : 0);
}

// Only run the CLI when invoked directly (tsx ./src/scripts/schema-audit.ts),
// not when imported by the boot sequence. Compare this module's resolved path
// against the process entrypoint (more robust than a filename regex).
const invokedDirectly = (() => {
  try {
    if (!process.argv[1]) return false;
    return path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1]);
  } catch {
    return false;
  }
})();
if (invokedDirectly) {
  runAuditCli().catch((err) => {
    console.error("Audit failed:", err);
    process.exit(1);
  });
}
