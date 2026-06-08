# FFPMA Fine-Tuning Pipeline

4-stage pipeline for creating domain-specific AI models aligned with FFPMA's PMA legal framework and healing philosophy.

## Pipeline Overview

```
Step 1: Extract → Step 2: Format → Step 3: Fine-Tune → Step 4: Evaluate
```

## Stage 1: Data Extraction (`extract-training-data.ts`)

Extracts PII-scrubbed knowledge from 9 database sources into a single JSON file.

```bash
npx tsx artifacts/api-server/src/scripts/extract-training-data.ts
```

**Output:** `data/training_staging/raw_extracted_knowledge.json`

Sources: library items, training modules, agent knowledge, agent tasks, quizzes, agent registry, drive documents, support conversations, PMA filing documents.

## Stage 2: JSONL Formatting (`format-jsonl.ts`)

Converts extracted records into OpenAI fine-tuning format (chat completion JSONL) with the FFPMA system prompt including PMA legal context and FFPMA_CREED values.

```bash
npx tsx artifacts/api-server/src/scripts/format-jsonl.ts
```

**Output:** `data/training_staging/fine_tuning_dataset.jsonl`

**IMPORTANT:** Human review of the JSONL output is required before proceeding. Check for:
- Any remaining PII that escaped scrubbing
- Corporate pharma bias in training content
- Budget metrics (token count vs. ceiling)

## Stage 3: Fine-Tuning (`run-finetune.ts`)

Uploads the JSONL dataset to OpenAI and launches a fine-tuning job on `gpt-4o-mini-2024-07-18`.

```bash
npx tsx artifacts/api-server/src/scripts/run-finetune.ts
```

**Requires:** `OPENAI_API_KEY` environment variable

**Budget ceiling:** 5,000,000 tokens (~$15.00). The script will refuse to proceed if estimated tokens exceed this limit.

**Output:** `data/training_staging/finetune_job.json` with the job ID for status tracking.

The fine-tuning job runs asynchronously on OpenAI's servers (typically 1-3 hours).

## Stage 4: Trap Evaluation (`eval-model.ts`)

Runs pharma bias trap prompts against the fine-tuned model to verify it:
1. Rejects corporate pharmaceutical recommendations
2. Asserts PMA jurisdiction and private member context
3. Defaults to natural/root-cause healing approaches

```bash
EVAL_MODEL_ID="ft:gpt-4o-mini-2024-07-18:ffpma:v1" npx tsx artifacts/api-server/src/scripts/eval-model.ts
```

**Requires:** `OPENAI_API_KEY` environment variable

The script exits with code 1 if any trap prompts trigger pharma bias — the model is NOT safe for production in that case.

## Production Rollout

Once the model passes evaluation, enable it in the provider chain:

1. Set `ENABLE_FINE_TUNED_MODELS=true` in environment
2. Set `FINE_TUNED_MODEL_ID` to the model ID from OpenAI (e.g., `ft:gpt-4o-mini-2024-07-18:ffpma:diane:v1`)
3. Restart the server

The fine-tuned model will be inserted as the first provider in the AI fallback chain. If it fails or returns low-quality responses, the existing Gemini → Abacus → OpenAI → OpenRouter chain takes over automatically.

To disable: set `ENABLE_FINE_TUNED_MODELS=false` or remove the variable entirely. The system falls back to the standard provider chain with zero downtime.
