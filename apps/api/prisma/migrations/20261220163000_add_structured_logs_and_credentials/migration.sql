-- CreateEnum
CREATE TYPE "log_level" AS ENUM ('TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL');

-- CreateTable
CREATE TABLE "service_ingestion_credentials" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "environment_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "key_id" VARCHAR(32) NOT NULL,
    "key_prefix" VARCHAR(24) NOT NULL,
    "key_hash" CHAR(64) NOT NULL,
    "created_by_id" UUID,
    "last_used_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "revoked_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "service_ingestion_credentials_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "service_ingestion_credentials_name_nonempty" CHECK (char_length(trim("name")) > 0),
    CONSTRAINT "service_ingestion_credentials_key_hash_len" CHECK (char_length("key_hash") = 64)
);

-- CreateTable
CREATE TABLE "log_entries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "environment_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "event_id" VARCHAR(128),
    "timestamp" TIMESTAMPTZ(6) NOT NULL,
    "ingested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "level" "log_level" NOT NULL,
    "message" VARCHAR(2000) NOT NULL,
    "source" VARCHAR(120),
    "request_id" VARCHAR(128),
    "trace_id" VARCHAR(128),
    "span_id" VARCHAR(128),
    "http_method" VARCHAR(16),
    "http_route" VARCHAR(512),
    "http_status_code" INTEGER,
    "duration_ms" INTEGER,
    "error_type" VARCHAR(120),
    "stack_trace" TEXT,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "log_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "log_entries_message_nonempty" CHECK (char_length(trim("message")) > 0),
    CONSTRAINT "log_entries_http_status_range" CHECK ("http_status_code" IS NULL OR ("http_status_code" >= 100 AND "http_status_code" <= 599)),
    CONSTRAINT "log_entries_duration_nonneg" CHECK ("duration_ms" IS NULL OR "duration_ms" >= 0)
);

-- CreateIndex
CREATE UNIQUE INDEX "service_ingestion_credentials_key_id_key" ON "service_ingestion_credentials"("key_id");
CREATE UNIQUE INDEX "service_ingestion_credentials_key_hash_key" ON "service_ingestion_credentials"("key_hash");
CREATE INDEX "service_ingestion_credentials_service_revoked_idx" ON "service_ingestion_credentials"("service_id", "revoked_at");
CREATE INDEX "service_ingestion_credentials_ws_created_idx" ON "service_ingestion_credentials"("workspace_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "log_entries_service_id_event_id_key" ON "log_entries"("service_id", "event_id");
CREATE INDEX "log_entries_scope_ts_id_idx" ON "log_entries"("workspace_id", "project_id", "environment_id", "timestamp" DESC, "id" DESC);
CREATE INDEX "log_entries_service_ts_id_idx" ON "log_entries"("service_id", "timestamp" DESC, "id" DESC);
CREATE INDEX "log_entries_env_level_ts_idx" ON "log_entries"("environment_id", "level", "timestamp" DESC);
CREATE INDEX "log_entries_env_request_id_idx" ON "log_entries"("environment_id", "request_id");
CREATE INDEX "log_entries_env_trace_id_idx" ON "log_entries"("environment_id", "trace_id");
CREATE INDEX "log_entries_ingested_at_idx" ON "log_entries"("ingested_at");

-- AddForeignKey
ALTER TABLE "service_ingestion_credentials" ADD CONSTRAINT "service_ingestion_credentials_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "service_ingestion_credentials" ADD CONSTRAINT "service_ingestion_credentials_project_id_workspace_id_fkey" FOREIGN KEY ("project_id", "workspace_id") REFERENCES "projects"("id", "workspace_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "service_ingestion_credentials" ADD CONSTRAINT "service_ingestion_credentials_environment_id_project_id_wo_fkey" FOREIGN KEY ("environment_id", "project_id", "workspace_id") REFERENCES "environments"("id", "project_id", "workspace_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "service_ingestion_credentials" ADD CONSTRAINT "service_ingestion_credentials_service_id_environment_id_pr_fkey" FOREIGN KEY ("service_id", "environment_id", "project_id", "workspace_id") REFERENCES "monitored_services"("id", "environment_id", "project_id", "workspace_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "service_ingestion_credentials" ADD CONSTRAINT "service_ingestion_credentials_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "service_ingestion_credentials" ADD CONSTRAINT "service_ingestion_credentials_revoked_by_id_fkey" FOREIGN KEY ("revoked_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "log_entries" ADD CONSTRAINT "log_entries_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "log_entries" ADD CONSTRAINT "log_entries_project_id_workspace_id_fkey" FOREIGN KEY ("project_id", "workspace_id") REFERENCES "projects"("id", "workspace_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "log_entries" ADD CONSTRAINT "log_entries_environment_id_project_id_workspace_id_fkey" FOREIGN KEY ("environment_id", "project_id", "workspace_id") REFERENCES "environments"("id", "project_id", "workspace_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "log_entries" ADD CONSTRAINT "log_entries_service_id_environment_id_project_id_workspace_fkey" FOREIGN KEY ("service_id", "environment_id", "project_id", "workspace_id") REFERENCES "monitored_services"("id", "environment_id", "project_id", "workspace_id") ON DELETE RESTRICT ON UPDATE CASCADE;
