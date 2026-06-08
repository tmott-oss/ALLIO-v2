import "dotenv/config";
import { db } from "../db";
import { libraryItems, trainingModules, dianeKnowledge, generatedProtocols } from "@shared/schema";
import { eq } from "drizzle-orm";
import {
  ensurePgVector,
  ingestLibraryItem,
  ingestTrainingModule,
  ingestDianeKnowledge,
  ingestProtocol,
  getEmbeddingStats,
} from "../services/rag-ingestion";

async function backfillLibraryItems(): Promise<number> {
  const items = await db.select({ id: libraryItems.id, title: libraryItems.title }).from(libraryItems).where(eq(libraryItems.isActive, true));
  let ingested = 0;
  for (const item of items) {
    try {
      const result = await ingestLibraryItem(item.id);
      if (result && result.chunksCreated > 0) {
        console.log(`  [OK] Library: "${item.title}" → ${result.chunksCreated} chunks`);
        ingested++;
      } else {
        console.log(`  [SKIP] Library: "${item.title}" — no content or unchanged`);
      }
    } catch (err: any) {
      console.error(`  [ERR] Library: "${item.title}" — ${err.message}`);
    }
  }
  return ingested;
}

async function backfillTrainingModules(): Promise<number> {
  const modules = await db.select({ id: trainingModules.id, title: trainingModules.title }).from(trainingModules).where(eq(trainingModules.isActive, true));
  let ingested = 0;
  for (const mod of modules) {
    try {
      const result = await ingestTrainingModule(mod.id);
      if (result && result.chunksCreated > 0) {
        console.log(`  [OK] Training: "${mod.title}" → ${result.chunksCreated} chunks`);
        ingested++;
      } else {
        console.log(`  [SKIP] Training: "${mod.title}" — no content or unchanged`);
      }
    } catch (err: any) {
      console.error(`  [ERR] Training: "${mod.title}" — ${err.message}`);
    }
  }
  return ingested;
}

async function backfillDianeKnowledge(): Promise<number> {
  const entries = await db.select({ id: dianeKnowledge.id, title: dianeKnowledge.title }).from(dianeKnowledge).where(eq(dianeKnowledge.isActive, true));
  let ingested = 0;
  for (const entry of entries) {
    try {
      const result = await ingestDianeKnowledge(String(entry.id));
      if (result && result.chunksCreated > 0) {
        console.log(`  [OK] Knowledge: "${entry.title}" → ${result.chunksCreated} chunks`);
        ingested++;
      } else {
        console.log(`  [SKIP] Knowledge: "${entry.title}" — no content or unchanged`);
      }
    } catch (err: any) {
      console.error(`  [ERR] Knowledge: "${entry.title}" — ${err.message}`);
    }
  }
  return ingested;
}

async function backfillProtocols(): Promise<number> {
  const protocols = await db
    .select({ id: generatedProtocols.id, patientName: generatedProtocols.patientName })
    .from(generatedProtocols)
    .where(eq(generatedProtocols.status, "approved"));
  let ingested = 0;
  for (const proto of protocols) {
    try {
      const result = await ingestProtocol(String(proto.id));
      if (result && result.chunksCreated > 0) {
        console.log(`  [OK] Protocol: "${proto.patientName}" → ${result.chunksCreated} chunks`);
        ingested++;
      } else {
        console.log(`  [SKIP] Protocol: "${proto.patientName}" — no content or unchanged`);
      }
    } catch (err: any) {
      console.error(`  [ERR] Protocol: "${proto.patientName}" — ${err.message}`);
    }
  }
  return ingested;
}

async function main() {
  console.log("=== FFPMA RAG Pipeline — Bulk Vector Backfill ===\n");

  await ensurePgVector();

  console.log("[1/4] Backfilling library items...");
  const libraryCount = await backfillLibraryItems();
  console.log(`  → ${libraryCount} library items ingested\n`);

  console.log("[2/4] Backfilling training modules...");
  const trainingCount = await backfillTrainingModules();
  console.log(`  → ${trainingCount} training modules ingested\n`);

  console.log("[3/4] Backfilling Diane knowledge base...");
  const knowledgeCount = await backfillDianeKnowledge();
  console.log(`  → ${knowledgeCount} knowledge entries ingested\n`);

  console.log("[4/4] Backfilling approved protocols...");
  const protocolCount = await backfillProtocols();
  console.log(`  → ${protocolCount} protocols ingested\n`);

  console.log("=== Final Stats ===");
  const stats = await getEmbeddingStats();
  console.log(`Total embeddings: ${stats.totalEmbeddings}`);
  console.log(`Total tokens: ${stats.totalTokens}`);
  console.log("By source:", JSON.stringify(stats.bySource, null, 2));

  console.log("\n=== Backfill Complete ===");
  console.log(`Library: ${libraryCount} | Training: ${trainingCount} | Knowledge: ${knowledgeCount} | Protocols: ${protocolCount}`);

  process.exit(0);
}

main().catch((err) => {
  console.error("Backfill failed:", err);
  process.exit(1);
});
