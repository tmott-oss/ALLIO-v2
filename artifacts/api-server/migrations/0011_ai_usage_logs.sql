CREATE TABLE IF NOT EXISTS "ai_usage_logs" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "provider" varchar NOT NULL,
  "model" varchar NOT NULL,
  "agent_id" varchar,
  "call_type" varchar NOT NULL,
  "tokens_in" integer DEFAULT 0,
  "tokens_out" integer DEFAULT 0,
  "estimated_cost_usd" numeric(10, 6) DEFAULT '0',
  "latency_ms" integer DEFAULT 0,
  "quality_score" integer DEFAULT 0,
  "cached" boolean DEFAULT false,
  "success" boolean DEFAULT true,
  "fallback_used" boolean DEFAULT false,
  "error_message" text,
  "prompt_hash" varchar,
  "response_length" integer DEFAULT 0,
  "created_at" timestamp DEFAULT now()
);
