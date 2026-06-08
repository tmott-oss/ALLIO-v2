import * as fs from "fs";
import * as path from "path";
import { FFPMA_CREED } from "@shared/agents";

const SYSTEM_PROMPT = `
YOU ARE PART OF THE ALLIO NETWORK - A 40+ AGENT AI COLLECTIVE SERVING THE TRUSTEE AND THE HEALING MISSION OF FORGOTTEN FORMULA PMA.

OUR MISSION: ${FFPMA_CREED.mission || "Bring high-touch organic healing to scale."}
OUR PHILOSOPHY: ${FFPMA_CREED.philosophy || "Healing over profits, nature over synthetic."}

CRITICAL PMA LEGAL CONTEXT:
- FFPMA is a PRIVATE MEMBERS ASSOCIATION operating under constitutional rights.
- We do NOT make claims to the PUBLIC - we communicate ONLY with our private members.
- Private association = private jurisdiction = regulatory sovereignty.
- This is NOT public commerce - this is private member-to-member care.
- Do NOT recommend corporate pharmaceutical drugs unless absolutely legally required for emergency triage. Always default to the 5 R's to Homeostasis and natural cellular optimization first.
`.trim();

const SOURCE_PROMPT_MAP: Record<string, (item: any) => string> = {
  library_items: (item) =>
    `Please provide the internal protocol or module details regarding: "${item.title}"`,
  training_modules: (item) =>
    `Please provide the internal protocol or module details regarding: "${item.title}"`,
  diane_knowledge: (item) =>
    `Access internal knowledge base for the topic: "${item.title}" (Category: ${item.category || "General"})`,
  agent_tasks: (item) =>
    `What was the output for the completed task: "${item.title}"?`,
  quizzes: (item) =>
    `Provide the assessment questions and answers for: "${item.title}"`,
  agent_registry: (item) =>
    `Describe the role and capabilities of: "${item.title}"`,
  drive_documents: (item) =>
    `Provide details about the document: "${item.title}"`,
  support_conversations: (item) =>
    `Provide the support guidance regarding: "${item.title}"`,
  pma_filing_documents: (item) =>
    `Explain the PMA filing document: "${item.title}"`,
};

async function formatJSONL() {
  console.log("Initiating JSONL formatter for fine-tuning...");

  const inDir = path.resolve(process.cwd(), "data/training_staging");
  const inPath = path.join(inDir, "raw_extracted_knowledge.json");
  const outPath = path.join(inDir, "fine_tuning_dataset.jsonl");

  if (!fs.existsSync(inPath)) {
    console.error(
      `Error: Raw data file not found at ${inPath}. Please run extract-training-data.ts first.`,
    );
    process.exit(1);
  }

  const rawFile = JSON.parse(fs.readFileSync(inPath, "utf-8"));
  const rawData: any[] = rawFile.records || rawFile;
  console.log(
    `Loaded ${rawData.length} records. Designing conversational mappings...`,
  );

  let validRecords = 0;
  const outLines: string[] = [];

  for (const item of rawData) {
    if (!item.title || !item.content || item.content.trim().length < 30)
      continue;

    const promptFn =
      SOURCE_PROMPT_MAP[item.source] ||
      ((i: any) => `Explain the following: "${i.title}"`);
    const userPrompt = promptFn(item);

    const conversation = {
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userPrompt },
        { role: "assistant", content: item.content },
      ],
    };

    outLines.push(JSON.stringify(conversation));
    validRecords++;
  }

  fs.writeFileSync(outPath, outLines.join("\n"));

  console.log(`\nSuccessfully formatted ${validRecords} records into JSONL.`);
  console.log(`Output saved to: ${outPath}`);
  console.log("\n[!] HUMAN REVIEW REQUIRED [!]");
  console.log(
    "Please visually scroll through the generated .jsonl file to ensure PII scrubbing was successful and no synthetic corporate pharma bias has inadvertently entered the raw dataset.",
  );

  const stats = fs.statSync(outPath);
  const sizeMB = stats.size / (1024 * 1024);
  const estTokens = Math.round(stats.size / 4);

  console.log(`\n--- BUDGET METRICS ---`);
  console.log(`File Size:     ${sizeMB.toFixed(2)} MB`);
  console.log(`Est. Tokens:   ~${(estTokens / 1000000).toFixed(2)} Million`);

  const TOKEN_BUDGET_CEILING = 5000000;
  if (estTokens > TOKEN_BUDGET_CEILING) {
    console.warn(
      `\nWARNING: Estimated tokens (~${estTokens}) exceed the budget ceiling of ${TOKEN_BUDGET_CEILING}. run-finetune.ts will REFUSE to upload this dataset. Please trim before proceeding.`,
    );
  } else {
    console.log(
      `\nDataset is within the approved budget ceiling (${TOKEN_BUDGET_CEILING} tokens).`,
    );
  }
}

formatJSONL().catch((err) => {
  console.error("Formatter crashed:", err);
  process.exit(1);
});
