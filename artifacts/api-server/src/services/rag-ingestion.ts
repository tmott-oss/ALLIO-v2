import OpenAI from "openai";
import { createHash } from "crypto";
import { db } from "../db";
import { contentEmbeddings, libraryItems, trainingModules, dianeKnowledge, generatedProtocols } from "@shared/schema";
import { eq, and, sql, inArray } from "drizzle-orm";

const EMBEDDING_MODEL = "text-embedding-3-small";
const CHUNK_SIZE = 400;
const CHUNK_OVERLAP = 80;
const MAX_BATCH_SIZE = 20;
const EMBEDDING_DIMENSION = 1536;

let pgvectorInitialized = false;

let hnswIndexCreated = false;

export async function ensurePgVector(): Promise<void> {
  if (pgvectorInitialized) return;
  try {
    await db.execute(sql`CREATE EXTENSION IF NOT EXISTS vector`);
    pgvectorInitialized = true;
    console.log("[RAG] pgvector extension ensured");
  } catch (err: any) {
    console.error("[RAG] Failed to ensure pgvector:", err.message);
  }
}

async function ensureHnswIndex(): Promise<void> {
  if (hnswIndexCreated) return;
  try {
    await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_ce_hnsw_cosine ON content_embeddings USING hnsw (embedding vector_cosine_ops)`);
    hnswIndexCreated = true;
  } catch {
  }
}

function getOpenAI(): OpenAI | null {
  const key = process.env.REAL_OPENAI_API_KEY || process.env.OPENAI_API_KEY;
  if (!key || key.startsWith("sk-svcac")) {
    return null;
  }
  return new OpenAI({ apiKey: key });
}

function getGeminiApiKey(): string | null {
  // Note: GOOGLE_GEMINI_API_KEY is intentionally NOT consulted (legacy/expired secret).
  return process.env.GEMINI_API_KEY || process.env.AI_INTEGRATIONS_GEMINI_API_KEY || null;
}

function hashContent(text: string): string {
  return createHash("sha256").update(text).digest("hex").substring(0, 32);
}

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function chunkText(text: string, chunkSize = CHUNK_SIZE, overlap = CHUNK_OVERLAP): string[] {
  if (!text || text.trim().length === 0) return [];

  const cleaned = text.replace(/\s+/g, " ").trim();
  const words = cleaned.split(" ");

  if (words.length <= chunkSize) {
    return [cleaned];
  }

  const chunks: string[] = [];
  let start = 0;

  while (start < words.length) {
    const end = Math.min(start + chunkSize, words.length);
    const chunk = words.slice(start, end).join(" ");
    if (chunk.trim().length > 20) {
      chunks.push(chunk);
    }
    start += chunkSize - overlap;
    if (start >= words.length) break;
  }

  return chunks;
}

async function generateEmbeddingsOpenAI(openai: OpenAI, texts: string[]): Promise<number[][]> {
  const response = await openai.embeddings.create({
    model: EMBEDDING_MODEL,
    input: texts,
    dimensions: EMBEDDING_DIMENSION,
  });
  return response.data.map((d) => d.embedding);
}

async function generateEmbeddingsGemini(apiKey: string, texts: string[]): Promise<number[][]> {
  const baseUrl = process.env.AI_INTEGRATIONS_GEMINI_BASE_URL || "https://generativelanguage.googleapis.com";
  const results: number[][] = [];

  for (const text of texts) {
    const response = await fetch(
      `${baseUrl}/v1beta/models/text-embedding-004:embedContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "models/text-embedding-004",
          content: { parts: [{ text }] },
          outputDimensionality: EMBEDDING_DIMENSION,
        }),
      }
    );

    if (!response.ok) {
      throw new Error(`Gemini embedding failed: ${response.status} ${await response.text()}`);
    }

    const data = await response.json() as { embedding: { values: number[] } };
    results.push(data.embedding.values);
  }

  return results;
}

async function generateEmbeddings(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];

  const openai = getOpenAI();
  if (openai) {
    try {
      return await generateEmbeddingsOpenAI(openai, texts);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[RAG] OpenAI embeddings failed, trying Gemini: ${message}`);
    }
  }

  const geminiKey = getGeminiApiKey();
  if (geminiKey) {
    return await generateEmbeddingsGemini(geminiKey, texts);
  }

  throw new Error("No embedding provider available — set OpenAI or Gemini API key");
}

async function getExistingHashes(sourceTable: string, sourceId: string): Promise<Set<string>> {
  const rows = await db
    .select({ contentHash: contentEmbeddings.contentHash })
    .from(contentEmbeddings)
    .where(and(eq(contentEmbeddings.sourceTable, sourceTable), eq(contentEmbeddings.sourceId, sourceId)));

  return new Set(rows.map((r) => r.contentHash));
}

async function deleteSourceEmbeddings(sourceTable: string, sourceId: string): Promise<number> {
  const result = await db
    .delete(contentEmbeddings)
    .where(and(eq(contentEmbeddings.sourceTable, sourceTable), eq(contentEmbeddings.sourceId, sourceId)));
  return (result as any)?.rowCount ?? 0;
}

export interface IngestResult {
  sourceTable: string;
  sourceId: string;
  chunksCreated: number;
  chunksSkipped: number;
  tokensUsed: number;
}

export async function ingestContent(
  sourceTable: string,
  sourceId: string,
  title: string,
  content: string,
  metadata?: Record<string, unknown>
): Promise<IngestResult> {
  const result: IngestResult = {
    sourceTable,
    sourceId,
    chunksCreated: 0,
    chunksSkipped: 0,
    tokensUsed: 0,
  };

  if (!content || content.trim().length < 30) {
    return result;
  }

  const prefixed = `${title}\n\n${content}`;
  const chunks = chunkText(prefixed);
  if (chunks.length === 0) return result;

  const newHashes = chunks.map((c) => hashContent(c));
  const existingHashes = await getExistingHashes(sourceTable, sourceId);

  const newChunkHashSet = new Set(newHashes);
  const unchangedHashes = new Set<string>();
  const stalHashes: string[] = [];

  for (const hash of existingHashes) {
    if (newChunkHashSet.has(hash)) {
      unchangedHashes.add(hash);
    } else {
      stalHashes.push(hash);
    }
  }

  if (stalHashes.length > 0) {
    for (let i = 0; i < stalHashes.length; i += 100) {
      const batch = stalHashes.slice(i, i + 100);
      await db
        .delete(contentEmbeddings)
        .where(
          and(
            eq(contentEmbeddings.sourceTable, sourceTable),
            eq(contentEmbeddings.sourceId, sourceId),
            inArray(contentEmbeddings.contentHash, batch)
          )
        );
    }
  }

  const chunksToEmbed: { text: string; hash: string; index: number }[] = [];
  for (let i = 0; i < chunks.length; i++) {
    if (unchangedHashes.has(newHashes[i])) {
      result.chunksSkipped++;
    } else {
      chunksToEmbed.push({ text: chunks[i], hash: newHashes[i], index: i });
    }
  }

  if (chunksToEmbed.length === 0) return result;

  for (let batchStart = 0; batchStart < chunksToEmbed.length; batchStart += MAX_BATCH_SIZE) {
    const batch = chunksToEmbed.slice(batchStart, batchStart + MAX_BATCH_SIZE);
    const batchTexts = batch.map((c) => c.text);
    const embeddings = await generateEmbeddings(batchTexts);

    const rows = batch.map((chunk, i) => ({
      sourceTable,
      sourceId,
      chunkIndex: chunk.index,
      contentHash: chunk.hash,
      chunkText: chunk.text,
      embedding: embeddings[i],
      metadata: metadata || {},
      embeddingModel: EMBEDDING_MODEL,
      tokenCount: estimateTokens(chunk.text),
    }));

    await db.insert(contentEmbeddings).values(rows);
    result.chunksCreated += rows.length;
    result.tokensUsed += batchTexts.reduce((sum, t) => sum + estimateTokens(t), 0);
  }

  return result;
}

export interface SimilarityResult {
  sourceTable: string;
  sourceId: string;
  chunkText: string;
  similarity: number;
  metadata: unknown;
}

export async function searchSimilar(
  query: string,
  limit = 5,
  sourceTableFilter?: string
): Promise<SimilarityResult[]> {
  await ensureHnswIndex();
  const embeddings = await generateEmbeddings([query]);
  const queryEmbedding = embeddings[0];

  const vectorStr = `[${queryEmbedding.join(",")}]`;

  let whereClause = "";
  if (sourceTableFilter) {
    whereClause = `WHERE source_table = '${sourceTableFilter.replace(/'/g, "''")}'`;
  }

  const results = await db.execute(sql.raw(`
    SELECT
      source_table,
      source_id,
      chunk_text,
      1 - (embedding <=> '${vectorStr}'::vector) AS similarity,
      metadata
    FROM content_embeddings
    ${whereClause}
    ORDER BY embedding <=> '${vectorStr}'::vector
    LIMIT ${limit}
  `));

  return (results.rows as any[]).map((r) => ({
    sourceTable: r.source_table,
    sourceId: r.source_id,
    chunkText: r.chunk_text,
    similarity: parseFloat(r.similarity),
    metadata: r.metadata,
  }));
}

export async function buildRAGContext(query: string, maxChunks = 5): Promise<string> {
  try {
    const results = await searchSimilar(query, maxChunks);
    if (results.length === 0) return "";

    const contextParts = results
      .filter((r) => r.similarity > 0.3)
      .map(
        (r, i) =>
          `[RAG Source ${i + 1}] (${r.sourceTable}/${r.sourceId}, relevance: ${(r.similarity * 100).toFixed(0)}%)\n${r.chunkText}`
      );

    if (contextParts.length === 0) return "";

    return `\n\nRAG KNOWLEDGE CONTEXT (retrieved from internal knowledge base):\n${contextParts.join("\n\n")}`;
  } catch (err: any) {
    console.warn(`[RAG] Context retrieval failed: ${err.message}`);
    return "";
  }
}

export async function ingestLibraryItem(itemId: string): Promise<IngestResult | null> {
  const [item] = await db.select().from(libraryItems).where(eq(libraryItems.id, itemId));
  if (!item || !item.content) return null;

  return ingestContent("library_items", item.id, item.title, item.content, {
    contentType: item.contentType,
    slug: item.slug,
    categorySlug: item.categorySlug,
    tags: item.tags,
  });
}

export async function ingestTrainingModule(moduleId: string): Promise<IngestResult | null> {
  const [mod] = await db.select().from(trainingModules).where(eq(trainingModules.id, moduleId));
  if (!mod) return null;

  const content = [mod.description || ""].filter(Boolean).join("\n\n");
  if (content.trim().length < 30) return null;

  return ingestContent("training_modules", mod.id, mod.title, content, {
    category: mod.category,
    slug: mod.slug,
    difficulty: mod.difficulty,
  });
}

export async function ingestDianeKnowledge(knowledgeId: string): Promise<IngestResult | null> {
  const numId = parseInt(knowledgeId, 10);
  if (isNaN(numId)) return null;
  const [knowledge] = await db.select().from(dianeKnowledge).where(eq(dianeKnowledge.id, numId));
  if (!knowledge || !knowledge.content) return null;

  return ingestContent("diane_knowledge", String(knowledge.id), knowledge.title, knowledge.content, {
    category: knowledge.category,
  });
}

export async function ingestProtocol(protocolId: string): Promise<IngestResult | null> {
  const numId = parseInt(protocolId, 10);
  if (isNaN(numId)) return null;
  const [proto] = await db.select().from(generatedProtocols).where(eq(generatedProtocols.id, numId));
  if (!proto) return null;

  const protocolData = proto.protocol as Record<string, unknown> | null;
  const contentParts: string[] = [];
  if (protocolData) contentParts.push(JSON.stringify(protocolData));

  const content = contentParts.join("\n\n");
  if (content.trim().length < 30) return null;

  return ingestContent("generated_protocols", String(proto.id), proto.patientName || "Protocol", content, {
    status: proto.status,
    sourceType: proto.sourceType,
  });
}

export function triggerAsyncIngest(sourceTable: string, sourceId: string): void {
  setImmediate(async () => {
    try {
      let result: IngestResult | null = null;
      switch (sourceTable) {
        case "library_items":
          result = await ingestLibraryItem(sourceId);
          break;
        case "training_modules":
          result = await ingestTrainingModule(sourceId);
          break;
        case "diane_knowledge":
          result = await ingestDianeKnowledge(sourceId);
          break;
        case "generated_protocols":
          result = await ingestProtocol(sourceId);
          break;
      }
      if (result && result.chunksCreated > 0) {
        console.log(`[RAG] Auto-ingested ${sourceTable}/${sourceId}: ${result.chunksCreated} chunks, ~${result.tokensUsed} tokens`);
      }
    } catch (err: any) {
      console.error(`[RAG] Async ingest failed for ${sourceTable}/${sourceId}: ${err.message}`);
    }
  });
}

export async function getEmbeddingStats(): Promise<{
  totalEmbeddings: number;
  bySource: Record<string, number>;
  totalTokens: number;
}> {
  const counts = await db.execute(sql`
    SELECT source_table, COUNT(*) as count, SUM(token_count) as tokens
    FROM content_embeddings
    GROUP BY source_table
  `);

  const bySource: Record<string, number> = {};
  let totalTokens = 0;
  let totalEmbeddings = 0;

  for (const row of counts.rows as any[]) {
    bySource[row.source_table] = parseInt(row.count);
    totalEmbeddings += parseInt(row.count);
    totalTokens += parseInt(row.tokens || "0");
  }

  return { totalEmbeddings, bySource, totalTokens };
}
