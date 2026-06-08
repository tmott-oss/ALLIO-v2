import OpenAI from "openai";
import * as fs from "fs";
import * as path from "path";
import "dotenv/config";
import { getOpenAIKey } from "../utils/openai-key";

const openai = new OpenAI({
  apiKey: getOpenAIKey(),
});

const TOKEN_BUDGET_CEILING = 5000000;

async function startFineTune() {
  console.log("Initiating Fine-Tuning Pipeline...");

  const { resolveOpenAIKey } = await import('../utils/provider-keys');
  if (!resolveOpenAIKey()) {
    console.error("Error: OPENAI_API_KEY environment variable is missing.");
    console.error(
      "Set it via Replit Secrets or .env before running this script.",
    );
    process.exit(1);
  }

  const inDir = path.resolve(process.cwd(), "data/training_staging");
  const datasetPath = path.join(inDir, "fine_tuning_dataset.jsonl");

  if (!fs.existsSync(datasetPath)) {
    console.error(
      `Error: Dataset not found at ${datasetPath}. Please run format-jsonl.ts first and HUMAN REVIEW the file.`,
    );
    process.exit(1);
  }

  const stats = fs.statSync(datasetPath);
  const sizeMB = stats.size / (1024 * 1024);
  const estimatedTokens = Math.round(stats.size / 4);

  console.log(`Dataset Size: ${sizeMB.toFixed(2)} MB`);
  console.log(`Estimated Tokens: ~${estimatedTokens}`);

  if (estimatedTokens > TOKEN_BUDGET_CEILING) {
    console.error(`\n[BUDGET ENFORCEMENT FAILURE]`);
    console.error(
      `Estimated token count (${estimatedTokens}) exceeds the strict programmatic budget ceiling of ${TOKEN_BUDGET_CEILING}.`,
    );
    console.error(
      `To proceed, you must trim the dataset or explicitly increase TOKEN_BUDGET_CEILING in the script.`,
    );
    process.exit(1);
  }

  try {
    console.log("\n[1/3] Uploading dataset to OpenAI...");
    const file = await openai.files.create({
      file: fs.createReadStream(datasetPath),
      purpose: "fine-tune",
    });
    console.log(`File uploaded successfully. File ID: ${file.id}`);

    console.log("Waiting for file indexing...");
    await new Promise((resolve) => setTimeout(resolve, 5000));

    console.log("\n[2/3] Launching fine-tuning job...");
    const job = await openai.fineTuning.jobs.create({
      training_file: file.id,
      model: "gpt-4o-mini-2024-07-18",
      hyperparameters: {
        n_epochs: 3,
      },
    });

    console.log(`Fine-Tuning Job created successfully!`);
    console.log(`Job ID: ${job.id}`);
    console.log(`Status: ${job.status}`);

    const resultPath = path.join(inDir, "finetune_job.json");
    fs.writeFileSync(
      resultPath,
      JSON.stringify(
        {
          jobId: job.id,
          fileId: file.id,
          status: job.status,
          model: "gpt-4o-mini-2024-07-18",
          createdAt: new Date().toISOString(),
          estimatedTokens,
          datasetSizeMB: sizeMB,
        },
        null,
        2,
      ),
    );
    console.log(`Job details saved to: ${resultPath}`);

    console.log("\n[3/3] Next Steps:");
    console.log(
      `The job is now running on OpenAI servers asynchronously. It may take several hours to complete.`,
    );
    console.log(`Check status with: npx tsx artifacts/api-server/src/scripts/check-finetune-status.ts`);
    console.log(
      `Or via OpenAI Dashboard: https://platform.openai.com/finetune`,
    );
  } catch (err: any) {
    console.error("\nAPI Operation Failed:", err.message);
    if (err.status === 401) {
      console.error("Check your OPENAI_API_KEY value.");
    }
    process.exit(1);
  }
}

startFineTune();
