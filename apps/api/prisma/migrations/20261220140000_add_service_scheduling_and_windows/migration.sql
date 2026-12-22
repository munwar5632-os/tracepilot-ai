-- Phase 4B: Continuous Background Monitoring Scheduling State & Monitoring Windows

-- 1. Add minimal scheduling columns to monitored_services
ALTER TABLE "monitored_services"
  ADD COLUMN "next_check_at" TIMESTAMPTZ(6),
  ADD COLUMN "last_scheduled_at" TIMESTAMPTZ(6),
  ADD COLUMN "last_scheduled_check_at" TIMESTAMPTZ(6),
  ADD COLUMN "scheduling_lease_until" TIMESTAMPTZ(6);

-- Backfill next_check_at for any existing active enabled services
UPDATE "monitored_services"
SET "next_check_at" = NOW()
WHERE "is_enabled" = true
  AND "archived_at" IS NULL
  AND "next_check_at" IS NULL;

-- Create due-schedule index for bounded dispatcher queries
CREATE INDEX "monitored_services_due_schedule_idx"
  ON "monitored_services"("is_enabled", "archived_at", "next_check_at");

-- Additional health_checks indexes for scheduled statistics & retention cleanup
CREATE INDEX "health_checks_service_id_trigger_started_at_idx"
  ON "health_checks"("service_id", "trigger_type", "started_at" DESC);

CREATE INDEX "health_checks_started_at_idx"
  ON "health_checks"("started_at");

-- 2. Track historical interval & pause/resume windows accurately
CREATE TABLE "service_monitoring_windows" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "workspace_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "environment_id" UUID NOT NULL,
  "service_id" UUID NOT NULL,
  "configuration_version" INTEGER NOT NULL,
  "check_interval_seconds" INTEGER NOT NULL,
  "is_enabled" BOOLEAN NOT NULL,
  "started_at" TIMESTAMPTZ(6) NOT NULL,
  "ended_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "service_monitoring_windows_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "service_monitoring_windows_interval_chk"
    CHECK ("check_interval_seconds" >= 15 AND "check_interval_seconds" <= 3600),
  CONSTRAINT "service_monitoring_windows_config_version_chk"
    CHECK ("configuration_version" >= 1),
  CONSTRAINT "service_monitoring_windows_time_order_chk"
    CHECK ("ended_at" IS NULL OR "ended_at" >= "started_at"),
  CONSTRAINT "service_monitoring_windows_service_fkey"
    FOREIGN KEY ("service_id", "environment_id", "project_id", "workspace_id")
    REFERENCES "monitored_services"("id", "environment_id", "project_id", "workspace_id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "service_monitoring_windows_service_started_ended_idx"
  ON "service_monitoring_windows"("service_id", "started_at", "ended_at");

CREATE INDEX "service_monitoring_windows_ws_service_idx"
  ON "service_monitoring_windows"("workspace_id", "service_id");

-- Backfill one initial window for every existing service
INSERT INTO "service_monitoring_windows" (
  "workspace_id",
  "project_id",
  "environment_id",
  "service_id",
  "configuration_version",
  "check_interval_seconds",
  "is_enabled",
  "started_at",
  "ended_at"
)
SELECT
  "workspace_id",
  "project_id",
  "environment_id",
  "id",
  "configuration_version",
  "check_interval_seconds",
  "is_enabled",
  "created_at",
  "archived_at"
FROM "monitored_services";
