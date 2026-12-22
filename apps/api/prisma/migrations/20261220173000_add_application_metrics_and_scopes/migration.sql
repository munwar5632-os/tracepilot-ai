-- Phase 6: Application Metrics & Credential Scopes (additive migration)

-- 1. Add backward-compatible scopes column to service_ingestion_credentials
ALTER TABLE "service_ingestion_credentials"
  ADD COLUMN "scopes" TEXT[] NOT NULL DEFAULT ARRAY['logs:write']::TEXT[];

ALTER TABLE "service_ingestion_credentials"
  ADD CONSTRAINT "service_ingestion_credentials_scopes_nonempty"
  CHECK (array_length("scopes", 1) >= 1);

-- 2. Create service_metric_intervals table
CREATE TABLE "service_metric_intervals" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "environment_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "instance_id" VARCHAR(128) NOT NULL,
    "event_id" VARCHAR(128) NOT NULL,
    "interval_start" TIMESTAMPTZ(6) NOT NULL,
    "interval_end" TIMESTAMPTZ(6) NOT NULL,
    "interval_seconds" DOUBLE PRECISION NOT NULL,
    "ingested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "total_requests" INTEGER NOT NULL,
    "successful_requests" INTEGER NOT NULL,
    "failed_requests" INTEGER NOT NULL,
    "status_1xx" INTEGER NOT NULL,
    "status_2xx" INTEGER NOT NULL,
    "status_3xx" INTEGER NOT NULL,
    "status_4xx" INTEGER NOT NULL,
    "status_5xx" INTEGER NOT NULL,
    "duration_sum_ms" DOUBLE PRECISION NOT NULL,
    "duration_count" INTEGER NOT NULL,
    "duration_min_ms" DOUBLE PRECISION,
    "duration_max_ms" DOUBLE PRECISION,
    "histogram_bounds_ms" DOUBLE PRECISION[] NOT NULL,
    "histogram_counts" INTEGER[] NOT NULL,
    "cpu_percent" DOUBLE PRECISION,
    "cpu_core_count" INTEGER,
    "memory_rss_bytes" BIGINT,
    "memory_heap_used_bytes" BIGINT,
    "memory_heap_total_bytes" BIGINT,
    "process_uptime_seconds" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_metric_intervals_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "smi_interval_valid" CHECK ("interval_end" > "interval_start" AND "interval_seconds" > 0),
    CONSTRAINT "smi_counters_nonneg" CHECK (
      "total_requests" >= 0 AND
      "successful_requests" >= 0 AND
      "failed_requests" >= 0 AND
      "status_1xx" >= 0 AND
      "status_2xx" >= 0 AND
      "status_3xx" >= 0 AND
      "status_4xx" >= 0 AND
      "status_5xx" >= 0 AND
      "duration_count" >= 0 AND
      "duration_sum_ms" >= 0
    ),
    CONSTRAINT "smi_totals_consistent" CHECK (
      "successful_requests" + "failed_requests" = "total_requests" AND
      "status_1xx" + "status_2xx" + "status_3xx" + "status_4xx" + "status_5xx" = "total_requests"
    ),
    CONSTRAINT "smi_hist_len" CHECK (array_length("histogram_counts", 1) = array_length("histogram_bounds_ms", 1) + 1),
    CONSTRAINT "smi_cpu_nonneg" CHECK ("cpu_percent" IS NULL OR "cpu_percent" >= 0),
    CONSTRAINT "smi_mem_nonneg" CHECK (
      ("memory_rss_bytes" IS NULL OR "memory_rss_bytes" >= 0) AND
      ("memory_heap_used_bytes" IS NULL OR "memory_heap_used_bytes" >= 0) AND
      ("memory_heap_total_bytes" IS NULL OR "memory_heap_total_bytes" >= 0)
    )
);

-- CreateIndex
CREATE UNIQUE INDEX "service_metric_intervals_service_id_event_id_key" ON "service_metric_intervals"("service_id", "event_id");
CREATE INDEX "service_metric_intervals_scope_end_idx" ON "service_metric_intervals"("workspace_id", "project_id", "environment_id", "interval_end" DESC);
CREATE INDEX "service_metric_intervals_service_end_idx" ON "service_metric_intervals"("service_id", "interval_end" DESC);
CREATE INDEX "service_metric_intervals_service_inst_end_idx" ON "service_metric_intervals"("service_id", "instance_id", "interval_end" DESC);
CREATE INDEX "service_metric_intervals_ingested_at_idx" ON "service_metric_intervals"("ingested_at");

-- AddForeignKey
ALTER TABLE "service_metric_intervals" ADD CONSTRAINT "smi_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "service_metric_intervals" ADD CONSTRAINT "smi_project_id_workspace_id_fkey" FOREIGN KEY ("project_id", "workspace_id") REFERENCES "projects"("id", "workspace_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "service_metric_intervals" ADD CONSTRAINT "smi_env_id_proj_id_ws_id_fkey" FOREIGN KEY ("environment_id", "project_id", "workspace_id") REFERENCES "environments"("id", "project_id", "workspace_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "service_metric_intervals" ADD CONSTRAINT "smi_service_id_env_proj_ws_fkey" FOREIGN KEY ("service_id", "environment_id", "project_id", "workspace_id") REFERENCES "monitored_services"("id", "environment_id", "project_id", "workspace_id") ON DELETE RESTRICT ON UPDATE CASCADE;
