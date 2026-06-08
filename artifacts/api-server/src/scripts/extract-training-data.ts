import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "@shared/schema";
import { eq, isNotNull, sql } from "drizzle-orm";
import * as fs from "fs";
import * as path from "path";

const { Pool } = pg;

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const db = drizzle(pool, { schema });

const PII_PATTERNS: Array<{ pattern: RegExp; replacement: string }> = [
  { pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, replacement: "[EMAIL_REDACTED]" },
  { pattern: /\b(?:\+?1[-.\s]?)?\(?[0-9]{3}\)?[-.\s]?[0-9]{3}[-.\s]?[0-9]{4}\b/g, replacement: "[PHONE_REDACTED]" },
  { pattern: /\b\d{3}[-.\s]?\d{2}[-.\s]?\d{4}\b/g, replacement: "[SSN_REDACTED]" },
  { pattern: /\b(?:EIN|ein)[-:\s]?\d{2}[-]?\d{7}\b/g, replacement: "[EIN_REDACTED]" },
  { pattern: /\b\d{1,5}\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*\s+(?:St|Street|Ave|Avenue|Blvd|Boulevard|Dr|Drive|Ln|Lane|Rd|Road|Way|Ct|Court|Pl|Place|Cir|Circle)\b\.?(?:\s*(?:Suite|Ste|Apt|Unit|#)\s*[A-Za-z0-9-]+)?/gi, replacement: "[ADDRESS_REDACTED]" },
  { pattern: /\b\d{5}(?:-\d{4})?\b/g, replacement: "[ZIP_REDACTED]" },
  { pattern: /\b(?:Dr|Doctor|Mr|Mrs|Ms)\.?\s+[A-Z][a-z]+\s+[A-Z][a-z]+\b/g, replacement: "[NAME_REDACTED]" },
  { pattern: /\b[A-Z][a-z]+\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\s*(?:MD|DO|DC|RN|NP|PA|DDS|DPM|PharmD|PhD)\b/g, replacement: "[PROVIDER_REDACTED]" },
  { pattern: /\bclinic[_-]?id[:=\s]+["']?[a-f0-9-]{36}["']?/gi, replacement: "[CLINIC_ID_REDACTED]" },
  { pattern: /\b(?:patient|member|user)[_-]?id[:=\s]+["']?[a-f0-9-]{36}["']?/gi, replacement: "[MEMBER_ID_REDACTED]" },
  { pattern: /\bDOB[:=\s]+\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}\b/gi, replacement: "[DOB_REDACTED]" },
  { pattern: /\b(?:diagnosed with|suffering from|history of)\s+[^.,;]+/gi, replacement: "[HEALTH_CONDITION_REDACTED]" },
];

function scrubPII(text: string | null | undefined): string {
  if (!text) return "";
  let cleaned = text;
  for (const { pattern, replacement } of PII_PATTERNS) {
    cleaned = cleaned.replace(new RegExp(pattern.source, pattern.flags), replacement);
  }
  return cleaned;
}

interface ExtractedRecord {
  source: string;
  category: string;
  title: string;
  content: string;
  metadata: Record<string, unknown>;
}

async function extractLibraryItems(): Promise<ExtractedRecord[]> {
  console.log("[Extract] Querying library_items...");
  const items = await db.select().from(schema.libraryItems).where(eq(schema.libraryItems.isActive, true));
  console.log(`[Extract] Found ${items.length} active library items`);
  return items
    .filter(i => i.content && i.content.trim().length > 50)
    .map(i => ({
      source: "library_items",
      category: i.contentType || "article",
      title: scrubPII(i.title),
      content: scrubPII(i.content),
      metadata: {
        categorySlug: i.categorySlug,
        tags: i.tags,
        contentType: i.contentType,
      },
    }));
}

async function extractTrainingModules(): Promise<ExtractedRecord[]> {
  console.log("[Extract] Querying training_modules + sections + key_points...");
  const modules = await db.select().from(schema.trainingModules).where(eq(schema.trainingModules.isActive, true));
  const sections = await db.select().from(schema.trainingModuleSections);
  const keyPoints = await db.select().from(schema.trainingModuleKeyPoints);

  const sectionsByModule = new Map<string, typeof sections>();
  for (const s of sections) {
    const arr = sectionsByModule.get(s.moduleId) || [];
    arr.push(s);
    sectionsByModule.set(s.moduleId, arr);
  }

  const kpByModule = new Map<string, typeof keyPoints>();
  for (const kp of keyPoints) {
    const arr = kpByModule.get(kp.moduleId) || [];
    arr.push(kp);
    kpByModule.set(kp.moduleId, arr);
  }

  console.log(`[Extract] Found ${modules.length} active modules, ${sections.length} sections, ${keyPoints.length} key points`);

  return modules.map(m => {
    const modSections = (sectionsByModule.get(m.id) || [])
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    const modKPs = (kpByModule.get(m.id) || [])
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));

    const fullContent = [
      m.description ? `Overview: ${scrubPII(m.description)}` : "",
      ...modSections.map(s => `## ${scrubPII(s.title)}\n${scrubPII(s.content)}`),
      modKPs.length > 0 ? `\nKey Points:\n${modKPs.map(kp => `- ${scrubPII(kp.point)}`).join("\n")}` : "",
    ].filter(Boolean).join("\n\n");

    return {
      source: "training_modules",
      category: m.category || "training",
      title: scrubPII(m.title),
      content: fullContent,
      metadata: {
        difficulty: m.difficulty,
        category: m.category,
        duration: m.duration,
        sectionCount: modSections.length,
        keyPointCount: modKPs.length,
      },
    };
  }).filter(r => r.content.length > 50);
}

async function extractDriveDocuments(): Promise<ExtractedRecord[]> {
  console.log("[Extract] Querying drive_documents...");
  const docs = await db.select().from(schema.driveDocuments).where(eq(schema.driveDocuments.isActive, true));
  console.log(`[Extract] Found ${docs.length} active drive documents`);
  return docs.map(d => ({
    source: "drive_documents",
    category: d.contentType || "document",
    title: scrubPII(d.title),
    content: scrubPII(d.description || d.title),
    metadata: {
      mimeType: d.mimeType,
      folderPath: d.folderPath,
      contentType: d.contentType,
    },
  }));
}

async function extractQuizData(): Promise<ExtractedRecord[]> {
  console.log("[Extract] Querying quizzes + questions + answers...");
  const allQuizzes = await db.select().from(schema.quizzes).where(eq(schema.quizzes.isActive, true));
  const questions = await db.select().from(schema.quizQuestions).where(eq(schema.quizQuestions.isActive, true));
  const answers = await db.select().from(schema.quizAnswers);

  const questionsByQuiz = new Map<string, typeof questions>();
  for (const q of questions) {
    const arr = questionsByQuiz.get(q.quizId) || [];
    arr.push(q);
    questionsByQuiz.set(q.quizId, arr);
  }

  const answersByQuestion = new Map<string, typeof answers>();
  for (const a of answers) {
    const arr = answersByQuestion.get(a.questionId) || [];
    arr.push(a);
    answersByQuestion.set(a.questionId, arr);
  }

  console.log(`[Extract] Found ${allQuizzes.length} quizzes, ${questions.length} questions, ${answers.length} answers`);

  return allQuizzes.map(quiz => {
    const qs = (questionsByQuiz.get(quiz.id) || [])
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));

    const qContent = qs.map(q => {
      const qAnswers = (answersByQuestion.get(q.id) || [])
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
      const correctAnswer = qAnswers.find(a => a.isCorrect);
      return [
        `Q: ${scrubPII(q.questionText)}`,
        ...qAnswers.map(a => `  ${a.isCorrect ? "✓" : "○"} ${scrubPII(a.answerText)}`),
        q.explanation ? `  Explanation: ${scrubPII(q.explanation)}` : "",
      ].filter(Boolean).join("\n");
    }).join("\n\n");

    return {
      source: "quizzes",
      category: "assessment",
      title: scrubPII(quiz.title),
      content: qContent,
      metadata: {
        difficulty: quiz.difficulty,
        passingScore: quiz.passingScore,
        questionCount: qs.length,
      },
    };
  }).filter(r => r.content.length > 20);
}

async function extractDianeKnowledge(): Promise<ExtractedRecord[]> {
  console.log("[Extract] Querying diane_knowledge...");
  const items = await db.select().from(schema.dianeKnowledge).where(eq(schema.dianeKnowledge.isActive, true));
  console.log(`[Extract] Found ${items.length} active diane knowledge entries`);
  return items.map(k => ({
    source: "diane_knowledge",
    category: k.category,
    title: scrubPII(k.title),
    content: [
      k.summary ? `Summary: ${scrubPII(k.summary)}` : "",
      scrubPII(k.content),
    ].filter(Boolean).join("\n\n"),
    metadata: {
      category: k.category,
      tags: k.tags,
      relatedProducts: k.relatedProducts,
      sourceDocument: k.sourceDocument,
    },
  })).filter(r => r.content.length > 50);
}

async function extractCompletedAgentTasks(): Promise<ExtractedRecord[]> {
  console.log("[Extract] Querying completed agent_tasks...");
  const tasks = await db.select().from(schema.agentTasks)
    .where(eq(schema.agentTasks.status, "completed"));
  console.log(`[Extract] Found ${tasks.length} completed agent tasks`);
  return tasks
    .filter(t => t.description && t.description.trim().length > 20)
    .map(t => {
      const contentParts = [scrubPII(t.description || "")];
      if (t.toolCalls && t.toolCalls.trim().length > 10) {
        contentParts.push(`\nTool calls/output:\n${scrubPII(t.toolCalls)}`);
      }
      if (t.evidenceNotes && t.evidenceNotes.trim().length > 10) {
        contentParts.push(`\nEvidence: ${scrubPII(t.evidenceNotes)}`);
      }
      return {
        source: "agent_tasks",
        category: t.division,
        title: scrubPII(t.title),
        content: contentParts.join("\n"),
        metadata: {
          division: t.division,
          agentId: t.agentId,
          priority: t.priority,
          evidenceType: t.evidenceType,
        },
      };
    });
}

async function extractAgentRegistry(): Promise<ExtractedRecord[]> {
  console.log("[Extract] Querying agent_registry...");
  const agents = await db.select().from(schema.agentRegistry).where(eq(schema.agentRegistry.isActive, true));
  console.log(`[Extract] Found ${agents.length} active agents`);
  return agents.map(a => ({
    source: "agent_registry",
    category: "system_knowledge",
    title: `Agent: ${a.name} (${a.agentId})`,
    content: [
      `Title: ${a.title}`,
      `Division: ${a.division}`,
      a.specialty ? `Specialty: ${scrubPII(a.specialty)}` : "",
      a.capabilities ? `Capabilities: ${a.capabilities.join(", ")}` : "",
    ].filter(Boolean).join("\n"),
    metadata: {
      division: a.division,
      isLead: a.isLead,
      aiModel: a.aiModel,
      modelProvider: a.modelProvider,
    },
  }));
}

async function extractSupportConversations(): Promise<ExtractedRecord[]> {
  console.log("[Extract] Querying support conversations (assistant messages only, PII-scrubbed)...");
  const conversations = await db.select().from(schema.supportConversations);
  const messages = await db.select().from(schema.supportMessages);

  const msgByConv = new Map<number, typeof messages>();
  for (const m of messages) {
    const arr = msgByConv.get(m.conversationId) || [];
    arr.push(m);
    msgByConv.set(m.conversationId, arr);
  }

  console.log(`[Extract] Found ${conversations.length} support conversations, ${messages.length} messages`);

  return conversations
    .map(conv => {
      const convMsgs = (msgByConv.get(conv.id) || [])
        .filter(m => m.role === "assistant")
        .sort((a, b) => (a.createdAt?.getTime() || 0) - (b.createdAt?.getTime() || 0));

      if (convMsgs.length === 0) return null;

      return {
        source: "support_conversations",
        category: String(conv.agentType || "corporate"),
        title: scrubPII(conv.title),
        content: convMsgs.map(m => scrubPII(m.content)).join("\n\n---\n\n"),
        metadata: {
          agentType: conv.agentType,
          messageCount: convMsgs.length,
        },
      } as ExtractedRecord;
    })
    .filter((r): r is ExtractedRecord => r !== null && r.content.length > 50);
}

async function extractPMAFilingTemplates(): Promise<ExtractedRecord[]> {
  console.log("[Extract] Querying pma_filing_documents (template content, PII-scrubbed)...");
  const docs = await db.select().from(schema.pmaFilingDocuments);
  console.log(`[Extract] Found ${docs.length} PMA filing documents`);
  return docs
    .filter(d => d.content && d.content.trim().length > 100)
    .map(d => ({
      source: "pma_filing_documents",
      category: d.documentType || "legal",
      title: scrubPII(d.title),
      content: scrubPII(d.content || ""),
      metadata: {
        documentType: d.documentType,
        status: d.status,
      },
    }));
}

async function main() {
  console.log("=== FFPMA Training Data Extraction ===");
  console.log(`Started at: ${new Date().toISOString()}`);
  console.log("");

  const allRecords: ExtractedRecord[] = [];
  const stats: Record<string, number> = {};

  const extractors = [
    { name: "Library Items", fn: extractLibraryItems },
    { name: "Training Modules", fn: extractTrainingModules },
    { name: "Drive Documents", fn: extractDriveDocuments },
    { name: "Quizzes", fn: extractQuizData },
    { name: "Diane Knowledge", fn: extractDianeKnowledge },
    { name: "Completed Agent Tasks", fn: extractCompletedAgentTasks },
    { name: "Agent Registry", fn: extractAgentRegistry },
    { name: "Support Conversations", fn: extractSupportConversations },
    { name: "PMA Filing Templates", fn: extractPMAFilingTemplates },
  ];

  for (const { name, fn } of extractors) {
    try {
      const records = await fn();
      allRecords.push(...records);
      stats[name] = records.length;
      console.log(`  ✓ ${name}: ${records.length} records\n`);
    } catch (err: any) {
      console.error(`  ✗ ${name}: ${err.message}`);
      stats[name] = 0;
    }
  }

  let piiLeakCount = 0;
  for (const record of allRecords) {
    const combined = record.title + " " + record.content + " " + JSON.stringify(record.metadata);
    if (/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/.test(combined) ||
        /\b(?:\+?1[-.\s]?)?\(?[0-9]{3}\)?[-.\s]?[0-9]{3}[-.\s]?[0-9]{4}\b/.test(combined)) {
      piiLeakCount++;
      record.content = scrubPII(record.content);
      record.title = scrubPII(record.title);
      for (const [k, v] of Object.entries(record.metadata)) {
        if (typeof v === "string") {
          record.metadata[k] = scrubPII(v);
        }
      }
    }
  }

  const output = {
    extractionMeta: {
      timestamp: new Date().toISOString(),
      totalRecords: allRecords.length,
      sources: stats,
      piiScrubbed: true,
      piiLeaksCaught: piiLeakCount,
      version: "1.0.0",
    },
    records: allRecords,
  };

  const outPath = path.resolve(process.cwd(), "data/training_staging/raw_extracted_knowledge.json");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2), "utf-8");

  console.log("\n=== Extraction Complete ===");
  console.log(`Total records: ${allRecords.length}`);
  console.log(`PII leaks caught in final pass: ${piiLeakCount}`);
  console.log(`Output: ${outPath}`);
  console.log(`File size: ${(fs.statSync(outPath).size / 1024).toFixed(1)} KB`);
  console.log("\nBreakdown by source:");
  for (const [source, count] of Object.entries(stats)) {
    console.log(`  ${source}: ${count}`);
  }

  await pool.end();
}

main().catch(err => {
  console.error("Fatal extraction error:", err);
  pool.end();
  process.exit(1);
});
