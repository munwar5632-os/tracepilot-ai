-- Phase 8A: Local LLM incident investigations (additive, non-destructive)
CREATE TYPE "investigation_status" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED');

CREATE TABLE "incident_investigations" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "incident_id" UUID NOT NULL,
  "workspace_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "environment_id" UUID NOT NULL,
  "requested_by_user_id" UUID NOT NULL,
  "status" "investigation_status" NOT NULL DEFAULT 'QUEUED',
  "provider" VARCHAR(32) NOT NULL DEFAULT 'ollama',
  "model_name" VARCHAR(80) NOT NULL DEFAULT 'qwen3:4b',
  "prompt_version" VARCHAR(32) NOT NULL DEFAULT 'v1.0.0',
  "evidence_contract_version" VARCHAR(32) NOT NULL DEFAULT 'v1.0.0',
  "evidence_fingerprint" VARCHAR(64) NOT NULL,
  "evidence_snapshot" JSONB NOT NULL,
  "result" JSONB,
  "prompt_tokens" INTEGER,
  "output_tokens" INTEGER,
  "retries" INTEGER NOT NULL DEFAULT 0,
  "duration_ms" INTEGER,
  "error_code" VARCHAR(64),
  "error_message" VARCHAR(500),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "started_at" TIMESTAMPTZ(6),
  "completed_at" TIMESTAMPTZ(6),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),

  CONSTRAINT "incident_investigations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "incident_investigations_incident_id_fkey"
    FOREIGN KEY ("incident_id") REFERENCES "incidents"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "incident_inv_scope_inc_created_idx"
  ON "incident_investigations" ("workspace_id", "project_id", "environment_id", "incident_id", "created_at" DESC);

CREATE INDEX "incident_inv_inc_status_idx"
  ON "incident_investigations" ("incident_id", "status");

-- Prevent duplicate active (QUEUED or RUNNING) investigations for the same incident and evidence fingerprint.
CREATE UNIQUE INDEX "incident_inv_active_fingerprint_key"
  ON "incident_investigations" ("incident_id", "evidence_fingerprint")
  WHERE "status" IN ('QUEUED', 'RUNNING');
