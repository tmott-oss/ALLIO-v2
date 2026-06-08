CREATE TABLE "agent_idempotency" (
        "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "fingerprint" varchar NOT NULL,
        "agent_id" varchar NOT NULL,
        "action_type" varchar NOT NULL,
        "target_entity" varchar,
        "task_id" varchar,
        "expires_at" timestamp NOT NULL,
        "created_at" timestamp DEFAULT now(),
        CONSTRAINT "agent_idempotency_fingerprint_unique" UNIQUE("fingerprint")
);
--> statement-breakpoint
CREATE TABLE "agent_distributed_locks" (
        "resource_id" varchar PRIMARY KEY NOT NULL,
        "owner_id" varchar NOT NULL,
        "expires_at" timestamp NOT NULL,
        "acquired_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "agent_circuit_breaker" (
        "agent_id" varchar PRIMARY KEY NOT NULL,
        "consecutive_failures" integer NOT NULL DEFAULT 0,
        "state" varchar NOT NULL DEFAULT 'closed',
        "last_failure_at" timestamp,
        "paused_at" timestamp,
        "paused_until" timestamp,
        "updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX "agent_idempotency_agent_action_idx" ON "agent_idempotency" ("agent_id", "action_type");
--> statement-breakpoint
CREATE INDEX "agent_idempotency_expires_idx" ON "agent_idempotency" ("expires_at");
--> statement-breakpoint
CREATE INDEX "agent_distributed_locks_expires_idx" ON "agent_distributed_locks" ("expires_at");
