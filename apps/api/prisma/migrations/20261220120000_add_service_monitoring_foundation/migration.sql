-- Phase 4A: Additive migration for service registration, monitoring foundation, and health check history.

-- CreateEnum
CREATE TYPE "service_type" AS ENUM ('HTTP_API', 'WEB_APPLICATION', 'HEALTH_ENDPOINT');

-- CreateEnum
CREATE TYPE "http_method" AS ENUM ('GET', 'HEAD');

-- CreateEnum
CREATE TYPE "service_status" AS ENUM ('UNKNOWN', 'HEALTHY', 'DEGRADED', 'DOWN', 'PAUSED');

-- CreateEnum
CREATE TYPE "check_trigger_type" AS ENUM ('MANUAL', 'SCHEDULED');

-- CreateEnum
CREATE TYPE "check_outcome" AS ENUM ('SUCCESS', 'FAILURE');

-- CreateEnum
CREATE TYPE "check_failure_category" AS ENUM ('TIMEOUT', 'CONNECTION_ERROR', 'DNS_ERROR', 'TLS_ERROR', 'UNEXPECTED_STATUS', 'TARGET_DISALLOWED', 'INTERNAL_ERROR');

-- CreateIndex (enables 3-column composite FK from monitored_services and health_checks)
CREATE UNIQUE INDEX "environments_id_project_id_workspace_id_key" ON "environments"("id", "project_id", "workspace_id");

-- CreateTable
CREATE TABLE "monitored_services" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "environment_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "description" VARCHAR(500),
    "service_type" "service_type" NOT NULL DEFAULT 'HTTP_API',
    "target_url" VARCHAR(512) NOT NULL,
    "http_method" "http_method" NOT NULL DEFAULT 'GET',
    "expected_status_code" INTEGER NOT NULL DEFAULT 200,
    "check_interval_seconds" INTEGER NOT NULL DEFAULT 30,
    "timeout_ms" INTEGER NOT NULL DEFAULT 5000,
    "failure_threshold" INTEGER NOT NULL DEFAULT 3,
    "recovery_threshold" INTEGER NOT NULL DEFAULT 2,
    "configuration_version" INTEGER NOT NULL DEFAULT 1,
    "is_enabled" BOOLEAN NOT NULL DEFAULT true,
    "current_status" "service_status" NOT NULL DEFAULT 'UNKNOWN',
    "last_checked_at" TIMESTAMPTZ(6),
    "last_successful_at" TIMESTAMPTZ(6),
    "last_failed_at" TIMESTAMPTZ(6),
    "last_latency_ms" INTEGER,
    "consecutive_failures" INTEGER NOT NULL DEFAULT 0,
    "consecutive_successes" INTEGER NOT NULL DEFAULT 0,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "archived_at" TIMESTAMPTZ(6),

    CONSTRAINT "monitored_services_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "monitored_services_expected_status_chk" CHECK ("expected_status_code" BETWEEN 100 AND 599),
    CONSTRAINT "monitored_services_interval_chk" CHECK ("check_interval_seconds" BETWEEN 15 AND 3600),
    CONSTRAINT "monitored_services_timeout_chk" CHECK ("timeout_ms" BETWEEN 1000 AND 10000),
    CONSTRAINT "monitored_services_timeout_lt_interval_chk" CHECK ("timeout_ms" < "check_interval_seconds" * 1000),
    CONSTRAINT "monitored_services_failure_threshold_chk" CHECK ("failure_threshold" BETWEEN 1 AND 10),
    CONSTRAINT "monitored_services_recovery_threshold_chk" CHECK ("recovery_threshold" BETWEEN 1 AND 10),
    CONSTRAINT "monitored_services_config_version_chk" CHECK ("configuration_version" >= 1),
    CONSTRAINT "monitored_services_counters_nonneg_chk" CHECK ("consecutive_failures" >= 0 AND "consecutive_successes" >= 0),
    CONSTRAINT "monitored_services_latency_nonneg_chk" CHECK ("last_latency_ms" IS NULL OR "last_latency_ms" >= 0)
);

-- CreateTable
CREATE TABLE "health_checks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "environment_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "configuration_version" INTEGER NOT NULL,
    "execution_id" VARCHAR(128) NOT NULL,
    "trigger_type" "check_trigger_type" NOT NULL,
    "scheduled_at" TIMESTAMPTZ(6),
    "started_at" TIMESTAMPTZ(6) NOT NULL,
    "completed_at" TIMESTAMPTZ(6) NOT NULL,
    "latency_ms" INTEGER NOT NULL,
    "http_status_code" INTEGER,
    "outcome" "check_outcome" NOT NULL,
    "failure_category" "check_failure_category",
    "safe_error_message" VARCHAR(300),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "health_checks_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "health_checks_latency_nonneg_chk" CHECK ("latency_ms" >= 0),
    CONSTRAINT "health_checks_completed_after_started_chk" CHECK ("completed_at" >= "started_at"),
    CONSTRAINT "health_checks_http_status_chk" CHECK ("http_status_code" IS NULL OR "http_status_code" BETWEEN 100 AND 599),
    CONSTRAINT "health_checks_config_version_chk" CHECK ("configuration_version" >= 1)
);

-- CreateIndex
CREATE UNIQUE INDEX "monitored_services_environment_id_slug_key" ON "monitored_services"("environment_id", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "monitored_services_id_env_proj_ws_key" ON "monitored_services"("id", "environment_id", "project_id", "workspace_id");

-- CreateIndex
CREATE INDEX "monitored_services_environment_id_archived_at_idx" ON "monitored_services"("environment_id", "archived_at");

-- CreateIndex
CREATE INDEX "monitored_services_workspace_id_archived_at_idx" ON "monitored_services"("workspace_id", "archived_at");

-- CreateIndex
CREATE INDEX "monitored_services_active_status_idx" ON "monitored_services"("is_enabled", "archived_at", "current_status");

-- CreateIndex
CREATE INDEX "monitored_services_created_by_id_idx" ON "monitored_services"("created_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "health_checks_execution_id_key" ON "health_checks"("execution_id");

-- CreateIndex
CREATE INDEX "health_checks_service_id_started_at_idx" ON "health_checks"("service_id", "started_at" DESC);

-- CreateIndex
CREATE INDEX "health_checks_workspace_id_started_at_idx" ON "health_checks"("workspace_id", "started_at" DESC);

-- CreateIndex
CREATE INDEX "health_checks_service_id_outcome_started_at_idx" ON "health_checks"("service_id", "outcome", "started_at" DESC);

-- CreateIndex
CREATE INDEX "health_checks_service_id_category_started_at_idx" ON "health_checks"("service_id", "failure_category", "started_at" DESC);

-- AddForeignKey
ALTER TABLE "monitored_services" ADD CONSTRAINT "monitored_services_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "monitored_services" ADD CONSTRAINT "monitored_services_project_id_workspace_id_fkey" FOREIGN KEY ("project_id", "workspace_id") REFERENCES "projects"("id", "workspace_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "monitored_services" ADD CONSTRAINT "monitored_services_environment_id_project_id_workspace_id_fkey" FOREIGN KEY ("environment_id", "project_id", "workspace_id") REFERENCES "environments"("id", "project_id", "workspace_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "monitored_services" ADD CONSTRAINT "monitored_services_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_checks" ADD CONSTRAINT "health_checks_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_checks" ADD CONSTRAINT "health_checks_project_id_workspace_id_fkey" FOREIGN KEY ("project_id", "workspace_id") REFERENCES "projects"("id", "workspace_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_checks" ADD CONSTRAINT "health_checks_environment_id_project_id_workspace_id_fkey" FOREIGN KEY ("environment_id", "project_id", "workspace_id") REFERENCES "environments"("id", "project_id", "workspace_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_checks" ADD CONSTRAINT "health_checks_service_id_environment_id_project_id_workspa_fkey" FOREIGN KEY ("service_id", "environment_id", "project_id", "workspace_id") REFERENCES "monitored_services"("id", "environment_id", "project_id", "workspace_id") ON DELETE RESTRICT ON UPDATE CASCADE;
