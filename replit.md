# Overview
Allio v1 (Forgotten Formula PMA) is a full-stack health and wellness platform designed to empower individuals on their healing journeys. It provides a comprehensive, integrated solution for holistic health management, from member intake and AI-driven analysis to personalized protocol generation, educational content, and ongoing support. The platform's core purpose is to leverage AI-powered tools to create personalized healing protocols, manage member data, and streamline administrative tasks for practitioners. The business vision is to become a leading platform in personalized wellness, offering advanced AI capabilities and a seamless user experience for both members and practitioners. All user-facing content adheres to PMA language compliance standards.

# User Preferences
I want iterative development, with a focus on delivering small, functional increments. Please ask clarifying questions and propose alternative solutions when appropriate, especially before making significant architectural changes or implementing complex features. I prefer clear, concise explanations and well-structured code. Do not make changes to files outside the `artifacts/ffpma/` and `artifacts/api-server/` directories unless explicitly instructed.

# System Architecture

## Monorepo Structure
The project is organized as a pnpm monorepo using workspaces for efficient management of shared code and distinct applications.

## Technology Stack
- **Node.js**: v24
- **TypeScript**: v5.6
- **Package Manager**: pnpm
- **Frontend**: React 19, Vite 7, Tailwind CSS v4, shadcn/ui (New York style)
- **Backend**: Express 4, Drizzle ORM 0.39
- **Database**: PostgreSQL
- **Validation**: Zod v3, `drizzle-zod` v0.7
- **Authentication**: WordPress OAuth, session-based auth
- **Build**: Vite (frontend), esbuild/tsx (backend)

## Core Applications
- **`ffpma` (Frontend)**: A React/Vite application with forms, dashboards, and UI components.
- **`api-server` (Backend)**: An Express API server handling routing, database interactions, storage, and business logic, including security features.
- **`mockup-sandbox`**: A development-only component preview server for UI development.

## Shared Libraries (`lib/`)
- **`shared`**: Common code including Drizzle schemas, AI agent definitions, TypeScript types, and utilities.
- **`api-spec`**: OpenAPI specification and codegen configuration.
- **`api-client-react`**: Generated React Query hooks for API interaction.
- **`api-zod`**: Generated Zod schemas from the OpenAPI spec.

## Deployment & Environment
The platform targets autoscale Replit deployment. The backend serves static frontend assets in production. Sensitive data is managed via Replit Secrets.

### Secret Storage Policy
Secrets (API keys, tokens, passwords, signing keys, webhook secrets, OAuth client secrets, session/JWT secrets, database credentials) MUST live exclusively in the Replit secret store. They MUST NEVER appear as plaintext in `.replit`'s `[userenv.shared]` block, any `.env*` file, or any other committed config. Only non-sensitive shared config (public URLs, usernames/emails, feature flags) belongs in `[userenv.shared]`.

The post-merge guard in `scripts/post-merge.sh` (`SECRET_DENYLIST_REGEX`) enforces this by failing the merge if a known secret name appears in `[userenv.shared]`. When introducing a new secret name, add it to that denylist. Historical audit (Task #337, 2026-05-21) inventoried previously-leaked names in git history of `.replit`: `WP_SSO_SECRET`, `WP_APPLICATION_PASSWORD`, `PREVIEW_TOKEN_SECRET`, `CORE_API_KEY`, `OPENCLAW_API_KEY`, `PUBMED_API_KEY`, `VITE_ALLIO_API_KEY`. All have been removed from `[userenv.shared]` and added to the denylist; any that are still active must be rotated by the owner in the Replit secret store.

## Protocol Assembly System
An AI-powered pipeline generates personalized 90-day healing protocols based on member data. It produces four deliverables (Full Protocol PDF, Daily Schedule PDF, Peptide Schedule PDF, PPTX Presentation) covering various modality types and automatically uploads them to Google Drive. A resource engine dynamically selects educational materials. The system utilizes template-based generation for PPTX (with a specific brand theme and fonts) and PDF documents (with FF PMA branding). A presentation component provides an interactive slideshow. The system includes an AI agent QA step for validation. AI engines used are Abacus AI (primary) and OpenAI (fallback).

## Google Drive Library Sync
A service synchronizes a Google Drive "Library" folder (containing 50 categories and over 361 documents) with the platform's database, making resources accessible to users with category filters and document viewers.

## SignNow Unified Contract Migration
Integrates with SignNow for electronic document signing, managing doctor onboarding and member agreements, with webhook notifications for completion.

## Video Production System (PRISM)
A marketing studio feature for generating videos with template selection, voice styling, and automated production pipelines, including TTS, image matching, music, ffmpeg assembly, and Google Drive upload.

## LBA Blood Analysis & Certification System
Features AI-powered blood analysis and a 17-module certification course with quizzes and a final exam, awarding "LBA Practitioner Certified" status upon completion.

## P3V4 Plasma Device Integration
Integrates the PulsedTech P3V4 pulsed plasma generator with the Rife frequency protocol system. Backend provides device CRUD, session lifecycle management (schedule/start/complete), protocol-to-P3V4 mappings with tone generation, and session statistics. Frontend page (`/plasma-device`) has Overview, Protocols, Sessions, and Safety tabs. DB tables: `plasmaDevices`, `plasmaSessionLogs`, `plasmaProtocolMappings`. Routes registered in `plasma-device-routes.ts`. Data layer in `p3v4-protocol-mappings.ts` now sources protocols from `resonance_library` Jimmi entries via `getAllP3V4Mappings()` (async).

## Jimmi PT Master Frequency Lockdown (Task #195)
**All member-facing frequency surfaces source exclusively from Jimmi's PT Master Library 2025** (`resonance_library` rows where `source IN ('pt-master-2025','pulsedtech-curated')`). Constants in `lib/shared/src/frequency-provenance.ts` (`JIMMI_PT_MASTER_SOURCES`, `JIMMI_ATTRIBUTION`, `isJimmiSource`) re-exported via `@shared/schema`. Hardcoded `RIFE_FREQUENCY_PROTOCOLS` and `FREQUENCY_PRESETS` arrays were gutted to `[]`. `/api/frequencies` projects Jimmi resonance entries into the legacy Frequency shape so existing UIs keep working. `/api/frequencies/rife-protocols` returns `[]` and emits a SENTINEL `system_alert` on access. `/api/frequencies/resonance-library` filters to Jimmi sources by default; `?includeNonJimmi=1` is allowed for Trustee debug but logs a SENTINEL warning. `lookupResonanceLibrary` (used by protocol assembly) also restricts to Jimmi sources. On boot, `emitFrequencyReconciliationReport()` inserts a SENTINEL `system_alert` summarizing allowed (237) vs quarantined (15) entries. UI cards (`FrequencyCard`, `ProtocolCard`, Rife tab empty-state) display `Source: Jimmi PT Master Library 2025`.

## PulsedTech Knowledge Base
23 curated entries across 11 categories covering PulsedTech plasma technology, foundational frequency science, clinical protocols, and platform device policy. CRITICAL POLICY: FFPMA exclusively supports PulsedTech Research devices (P3V4, VitaSet) — no Spooky2 or RF clones. Historical Rife/Crane research is included as foundational science reference only, clearly distinguished from modern PulsedTech engineering. Data in `pulsedtech-knowledge-base.ts`, API routes in `pulsedtech-kb-routes.ts`, frontend page at `/pulsedtech-kb`. Google Drive folder: `1fctC1oPUvb8GgW-4C0PXfqxOWyo-yiER`. Original Rife Manual PDF (783 pages) uploaded to Drive as historical reference.

## Completion Verification Rule
All tasks must pass a completion verification rule enforced via an internal agent rules system.

## Agent Task Lifecycle (Task #217)
`agent_task_status` enum: `pending`, `in_progress`, `completed`, `blocked`, `failed`, `needs_retry`, `cancelled`, `archived`. `cancelled` is for janitor actions (legacy `[DEDUP]`/`duplicate daily detected` writes, stale-blocked >7d with no reason). `archived` is for trustee "Resolve & Archive" or auto-archive of failed >30d. The trustee dashboard DLQ filters `status==='failed'` only (excludes `archived`/`cancelled`). Endpoints: `POST /api/agent-tasks/:id/archive` (admin), `POST /api/admin/agent-tasks/purge-stale` (admin) — both live in `sentinel-routes.ts`. The legacy dedup writer at `sentinel-routes.ts:/clean-duplicate-tasks` now writes `cancelled` (not `failed`). Swimlane blocks in `agent-executor.ts` always populate `errorLog` so Priority Actions can show the reason inline. The Drive helper `downloadFileById` (`services/drive.ts`) now branches on Google Docs Editors mime types and uses `files.export` instead of `files.get(alt:'media')`, which fixes the `"Only files with binary content can be downloaded"` PIXEL/MUSE retry loop.

## Agent Network
An AI agent network includes 47 agents (ANTIGRAVITY retired in Task #376 — its VPS/PM2 specialty is dead since Allio left VPS hosting), a scheduler, and a Sentinel monitoring system. DAEDALUS (Claude Sonnet 4.5) is the lead cross-division code & knowledge-base implementer; a premium-tier guardrail blocks any cross-division implementation routing to OpenRouter/economy models. Drive output uploads are gated to high-value agents only (DR-FORMULA, JURIS, HELIX, DAEDALUS, DR-TRIAGE, HIPPOCRATES, PROMETHEUS, SERPENS, ATHENA). Routine tasks (daily audits, cross-division support, PMA training) skip Drive uploads to prevent output accumulation. Agents utilize Gemini CLI tools (deep analysis, summarization, research, code review, transform) and NotebookLM integration for source-grounded analysis (Q&A, study guides, briefing documents, multi-document synthesis, audio scripts). OpenRouter provides a universal AI fallback with a wide range of models for cost optimization across the remaining economy engineering agents.

## Implementation Pipeline (Rewired)
The pipeline routes agent outputs through a safe implementation queue instead of direct filesystem writes:
- **DAEDALUS** (Claude Sonnet 4.5) classifies outputs by change type (ui/api/schema/content/config) and priority. Classify-only — does NOT generate implementation code. Replaces the retired ANTIGRAVITY classifier (Task #376). Premium-tier guardrail in `agent-tier-guardrail.ts` enforces that cross-division code/KB routing can only land on Sonnet 4.5 or GPT-4o tier agents.
- **Approval flow**: Trustee approves outputs/proposals → items insert into `implementation_queue` table (not filesystem) → OpenClaw notifies Trustee
- **Queue lifecycle**: queued → in_progress → implemented → deployed. "Needs Republish" banner appears when changes are implemented but not yet deployed
- **OpenClaw notifications** at 3 touchpoints: new pending_review output, approval into queue, implementation complete (needs republish)
- **OpenClaw circuit breaker**: After 3 consecutive webhook failures, pauses all delivery for 10 minutes. Flush loop skips when circuit is open. MAX_RETRIES reduced to 1 to minimize log spam.
- **Endpoints**: GET `/api/sentinel/implementation-queue`, POST `/api/sentinel/implementation-queue/:id/status`, POST `/api/sentinel/implementation-queue/mark-all-deployed`
- **UI**: Trustee pending-implementations page has 4 tabs: Pending Outputs, AI Proposals, Implementation Queue, Status Breakdown
- **Safety**: No `fs.writeFile` in approval paths; all notifications wrapped in try/catch (non-blocking)

## OpenClaw VPS Bridge (Task #456)
The only `/api/openclaw/*` surface is the bridge router in `artifacts/api-server/src/services/openclaw-bridge.ts`, validated against the shared Zod contract (`lib/shared/src/openclaw-contract.ts`, v1.0.0) and bearer-authed by `OPENCLAW_API_KEY`.
- **PULL/POLL only**: the external VPS polls `GET /api/openclaw/events` and acks via `POST /api/openclaw/events/:id/ack`. There is **no push webhook** in this surface. The `OPENCLAW_WEBHOOK_URL` secret is **unused** (0 references in code) — leftover from the retired legacy outbox; ignore or remove it. (The Implementation Pipeline "circuit breaker / webhook failures" above refers to the separate legacy Telegram outbox, not this bridge.)
- **Auth**: clients must send `Authorization: Bearer <OPENCLAW_API_KEY>`. The key the VPS uses must match the **production** deployment's `OPENCLAW_API_KEY` (prod has its own secret store, separate from dev). A wrong/missing key returns `401 {code: UNAUTHENTICATED | invalid api key}`.
- **Verification (2026-05-29)**: bridge confirmed healthy in dev (401 w/o key; 200 + queued events w/ key; `/network/health` returns 47 agents). Production logs show the VPS **is reaching** `GET /api/openclaw/events` but getting `401 invalid api key` — i.e. correct URL/endpoint, **wrong API key**. Fix = align the VPS's key with prod `OPENCLAW_API_KEY`.
- **VPS SSH scripts** (`scripts/operational/{deploy-vps,ls-openclaw,fetch-openclaw}.ts`) now read host/user from either `VPS_HOST`/`VPS_USERNAME` or the actual secret names `VPS_SERVER_IP`/`VPS_USER` (plus `VPS_PASSWORD`). These are for managing the VPS box, separate from the REST bridge.

## Fine-Tuning Pipeline
A 4-stage pipeline for creating domain-specific AI models aligned with FFPMA's PMA legal framework. Scripts in `artifacts/api-server/src/scripts/`:
1. `extract-training-data.ts` — PII-scrubbed extraction from 9 DB sources → `data/training_staging/raw_extracted_knowledge.json`
2. `format-jsonl.ts` — Converts to OpenAI chat completion JSONL with FFPMA_CREED system prompt and PMA legal context
3. `run-finetune.ts` — Uploads to OpenAI, launches fine-tuning job with 5M token budget ceiling
4. `eval-model.ts` — Runs pharma bias trap prompts to validate model safety before production rollout

Environment flags in `ai-fallback.ts`: `ENABLE_FINE_TUNED_MODELS=true` inserts the fine-tuned model (`FINE_TUNED_MODEL_ID`) as the first provider in the fallback chain. Disabled by default; existing provider chain operates unchanged. See `data/training_staging/WALKTHROUGH.md` for full documentation.

## AI Model Cascade (Cost-Optimized)
**Primary cascade order**: Gemini → OpenAI → Claude (legal ONLY) → OpenRouter → Ollama → Abacus (protocol deployment ONLY) → Self-hosted
- **Gemini** (gemini-2.5-flash / gemini-2.5-pro): Lead model for all divisions. Flash for economy, Pro for complex tasks.
- **OpenAI** (gpt-4o-mini / gpt-4o): Secondary fallback. Architecture-critical tasks (DAEDALUS).
- **Claude** (claude-haiku-4-5 / claude-sonnet-4): Legal division ONLY (JURIS, LEXICON). Filtered out for non-legal tasks.
- **OpenRouter** (DeepSeek, Llama, Qwen, Mistral, Grok): Economy engineering agents (NEXUS, ARACHNE, ARCHITECT, SERPENS). Cannot receive cross-division implementation routes — those are pinned to DAEDALUS on Claude Sonnet 4.5.
- **Ollama** (llama3.1, mistral, codellama): Local inference fallback via OLLAMA_API_URL.
- **Abacus** (deployment:dr-formula-protocol): DR-FORMULA protocol generation ONLY. Filtered out for non-protocol tasks.
- **HuggingFace**: Media-only agents (PRISM video, PEXEL image, AURORA audio).
- **Research APIs**: HIPPOCRATES (PubMed), PARACELSUS (OpenAlex+PubMed), ORACLE (Semantic Scholar).

## RAG Pipeline (Vector Embeddings)
A Retrieval-Augmented Generation layer using pgvector for real-time knowledge retrieval. The `content_embeddings` table stores 1536-dimensional vectors (OpenAI `text-embedding-3-small`) with content-hash dedup, source tracking, and HNSW indexing. Service at `artifacts/api-server/src/services/rag-ingestion.ts` provides:
- `ingestContent()` — chunking (400-word chunks, 80-word overlap), embedding generation, and storage
- `searchSimilar()` — cosine similarity search across all embedded content
- `buildRAGContext()` — retrieves top-5 relevant chunks and formats them for agent system prompts
- `triggerAsyncIngest()` — non-blocking background ingestion triggered on content creation/update
- Auto-vectorization hooks wired into: library sync (drive-library-sync.ts), protocol assembly (protocol-assembly.ts)
- Bulk backfill script: `artifacts/api-server/src/scripts/init-vectors.ts`
- Agent integration: `agent-executor.ts` calls `buildRAGContext()` before every agent document generation
- Supported sources: library_items, training_modules, diane_knowledge, generated_protocols

## NuLife Sciences Blood Analysis Knowledge Base
48 blood sample entries from the NuLife Sciences Blood Analysis Tutorial Software integrated into the `blood_samples` table, covering live blood cell morphology (rouleau, acanthocytes, protits, cyclogeny forms, parasites, fungal forms, etc.) and dry blood OST patterns. Each entry includes AI prompt context (`aiPromptContext`) and identification keywords, directly feeding the `searchBloodSamplesForAI()` function used by the blood analysis tool (`huggingface-blood-analysis.ts`). The AI analyzer's system prompt is enhanced with NuLife-specific ring system, layer analysis, and cell identification knowledge. Two certified training tracks: "NuLife Live Blood Analysis Certification" (8 modules) and "NuLife Dry Blood Analysis (OST) Certification" (8 modules). Seed files: `nulife-blood-samples-seed.ts`, `nulife-lba-training-seed.ts`. Seeded via `/api/admin/seed/lba-certification`.

## Diane the Dietician — Nutrition Knowledge Base
Diane's `diane_knowledge` table enhanced with 26 deep-content entries covering four major topics: **Ketosis** (metabolic pathways, BHB/AcAc/acetone, fat adaptation timeline, electrolyte management, therapeutic applications, contraindications), **Atkins Diet** (four phases, carb ladder, comparison with therapeutic keto, mTOR concerns), **Candida Diet** (biofilm lifecycle & disruption, Herxheimer die-off management, anti-fungal rotation protocols, 5 R's applied to candida, gut restoration phases), and **Trace Minerals** (Dr. Wallach's 90 essential nutrients, zinc, selenium, iodine, chromium, manganese, molybdenum, boron, copper, vanadium, germanium, Celtic/Himalayan salt mineral profiles, absorption enhancers & inhibitors). Seed file: `diane-nutrition-knowledge-seed.ts`. Route: `POST /api/admin/seed-diane-nutrition-knowledge`. Diane's system prompt in `diane-ai.ts` updated with enhanced expertise across all four areas.

## Legal Division & Constitutional Law Framework
The platform incorporates a legal division with dedicated AI agents (JURIS, LEXICON, AEGIS, SCRIBE) trained on constitutional law, covering First, Fourteenth, Ninth, and Tenth Amendment protections, regulatory analysis, and case law. A comprehensive constitutional law framework is accessible, with scripts for Drive audits and framework uploads.

## PMA Filing Manager (In-House)
This system integrates PMA filing capabilities directly into the platform, replacing an external application. It features an 8-step filing wizard, AI-generated legal documents (Articles of Association, Bylaws), fixed-template contracts, and guidance for EIN, Form 8832, and Form 1120. It also includes an AI legal guidance chat (PMA Defender). Security is managed via HMAC portal tokens and role-based access. Generated documents auto-upload to OneDrive under `FFPMA Network/{Clinic PMA Name}/`. Schema columns `onedrive_path` and `onedrive_url` in `pma_filing_documents` track sync state. Routes: `/api/pma-filing/onedrive/status`, `/api/pma-filing/clinics/:id/onedrive/files`, `/api/pma-filing/clinics/:id/onedrive/sync`, `/api/pma-filing/clinics/:id/onedrive/download/:fileName`. Trustee protocol documents stored in OneDrive `New Trustee Protocols/` folder with routes: `/api/pma-filing/trustee-protocols` (list), `/api/pma-filing/trustee-protocols/download/:fileName`, `/api/pma-filing/trustee-protocols/url/:fileName`, `/api/pma-filing/trustee-protocols/upload` (multipart).

## PMA Filing Manager Standalone Re-Sync (Task #201)
The standalone "FF-PMA-Network-of-PMAs" Replit app was re-synced into the monorepo as a new artifact `artifacts/pma-filing-manager/` (React 19 + Vite 7 + Tailwind v4 + wouter), served at `/pma/` on port 22610. Frontend ported from the ZIP `client/src/` (Login.tsx and ObjectUploader.tsx removed; auth enforced server-side via `requireRole`; `queryClient.ts` prefixes `/api` calls with `BASE_URL`). Backend re-sync added 10 PMA tables to `lib/shared/src/schema.ts` (`pmas`, `pma_documents` [renamed from ZIP `documents` to avoid collision], `pma_filing_steps`, `pma_financial_data`, `pma_drive_files`, `pma_members`, `pma_contact_messages`, `pma_document_submissions`, `pma_chat_conversations`, `pma_chat_messages`); ZIP `users` / `conversations` / `messages` deliberately skipped (collisions). Network branding constants in `lib/shared/src/networkConfig.ts` (parent PMA = "Forgotten Formula PMA Network", trustee = Susan Carlton, $10/mo dues). Server-side stubs at `artifacts/api-server/src/routes/pma-portal-routes.ts` (HMAC token + read endpoints, 501 fallback for the portal wizard) and `artifacts/api-server/src/services/pma-agent.ts` (re-export wrapper around existing `pma-document-generator.ts`). The full ~1,300-line `pmaAgent.ts` (constitutional prompts, state addendums, streaming PMA Defender chat) and ~1,150-line `portalRoutes.ts` (5-step wizard, NY/CA addendums, auto-email) ports are deferred as a follow-up task. Existing `pma-filing-routes.ts` (670 lines) and `pmaOfficers` / `pmaFilingDocuments` tables were left UNTOUCHED. Sidebar entries for trustee/admin only. Artifact NOT published.

## Clinic Node Infrastructure & Global Expansion
A distributed network of autonomous clinic nodes runs the full FFPMA stack with a 60-second heartbeat protocol for failover and PostgreSQL streaming replication. An admin dashboard monitors node status and metrics. The system supports global expansion with mapping of 10 common law countries, including health freedom scores and PMA viability assessments.

# External Dependencies

- **AI Services**: OpenAI, Anthropic, Google Gemini, HuggingFace, OpenRouter
- **Payments**: Stripe
- **E-commerce**: WooCommerce
- **Database**: PostgreSQL
- **Authentication**: WordPress OAuth
- **Document Signing**: SignNow
- **Cloud Storage/Productivity**: Google Drive, Google Slides API, Microsoft OneDrive (via Replit integration)
- **Communication**: Telegram (via OpenClaw)
- **External Data**: PubMed, TheCandidaDiet.com