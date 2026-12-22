-- Phase 7: Deterministic Incident Detection, Rules & Management

CREATE TYPE "incident_status" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'INVESTIGATING', 'RESOLVED');
CREATE TYPE "incident_severity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');
CREATE TYPE "incident_rule_type" AS ENUM (
  'SERVICE_DOWN',
  'SERVICE_DEGRADED',
  'HIGH_SERVER_ERROR_RATE',
  'HIGH_LATENCY',
  'ERROR_LOG_BURST',
  'HIGH_CPU_USAGE',
  'HIGH_MEMORY_USAGE'
);
CREATE TYPE "incident_timeline_event_type" AS ENUM (
  'CREATED_AUTO',
  'CREATED_MANUAL',
  'ACKNOWLEDGED',
  'ASSIGNED',
  'INVESTIGATION_STARTED',
  'SEVERITY_CHANGED',
  'COMMENT_ADDED',
  'RESOLVED_MANUAL',
  'RESOLVED_AUTO',
  'REOPENED'
);
CREATE TYPE "incident_actor_type" AS ENUM ('USER', 'SYSTEM');

CREATE TABLE "incident_rules" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "environment_id" UUID NOT NULL,
    "service_id" UUID,
    "rule_type" "incident_rule_type" NOT NULL,
    "is_enabled" BOOLEAN NOT NULL DEFAULT true,
    "severity" "incident_severity" NOT NULL,
    "threshold_value" DOUBLE PRECISION NOT NULL,
    "evaluation_window_seconds" INTEGER NOT NULL,
    "min_sample_size" INTEGER NOT NULL DEFAULT 1,
    "consecutive_trigger_windows" INTEGER NOT NULL DEFAULT 1,
    "consecutive_recovery_windows" INTEGER NOT NULL DEFAULT 2,
    "cooldown_seconds" INTEGER NOT NULL DEFAULT 300,
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "incident_rules_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "incident_rules_positive_params" CHECK (
      "threshold_value" >= 0 AND
      "evaluation_window_seconds" >= 15 AND
      "min_sample_size" >= 1 AND
      "consecutive_trigger_windows" >= 1 AND
      "consecutive_recovery_windows" >= 1 AND
      "cooldown_seconds" >= 0
    )
);

CREATE TABLE "incident_rule_evaluation_states" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "environment_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "rule_type" "incident_rule_type" NOT NULL,
    "instance_id" VARCHAR(128) NOT NULL DEFAULT '',
    "last_evaluated_window_end" TIMESTAMPTZ(6),
    "consecutive_breaches" INTEGER NOT NULL DEFAULT 0,
    "consecutive_recoveries" INTEGER NOT NULL DEFAULT 0,
    "last_observed_value" DOUBLE PRECISION,
    "last_triggered_at" TIMESTAMPTZ(6),
    "updated_at" TIMESTAMptZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "incident_rule_evaluation_states_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "incidents" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "environment_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "rule_type" "incident_rule_type",
    "instance_id" VARCHAR(128),
    "title" VARCHAR(160) NOT NULL,
    "description" TEXT,
    "status" "incident_status" NOT NULL DEFAULT 'OPEN',
    "severity" "incident_severity" NOT NULL,
    "source" "incident_actor_type" NOT NULL DEFAULT 'SYSTEM',
    "version" INTEGER NOT NULL DEFAULT 1,
    "trigger_value" DOUBLE PRECISION,
    "threshold_value" DOUBLE PRECISION,
    "assigned_to_user_id" UUID,
    "created_by_user_id" UUID,
    "opened_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledged_at" TIMESTAMPTZ(6),
    "investigating_at" TIMESTAMPTZ(6),
    "resolved_at" TIMESTAMPTZ(6),
    "reopened_at" TIMESTAMPTZ(6),
    "resolution_summary" VARCHAR(500),
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "incidents_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "incidents_title_nonempty" CHECK (char_length(trim("title")) > 0),
    CONSTRAINT "incidents_version_pos" CHECK ("version" >= 1)
);

CREATE TABLE "incident_timeline_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "incident_id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "actor_type" "incident_actor_type" NOT NULL,
    "actor_user_id" UUID,
    "event_type" "incident_timeline_event_type" NOT NULL,
    "summary" VARCHAR(500) NOT NULL,
    "from_status" "incident_status",
    "to_status" "incident_status",
    "comment" TEXT,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "incident_timeline_events_pkey" PRIMARY KEY ("id")
);

-- Indexes & Foreign Keys
CREATE INDEX "incident_rules_scope_type_idx" ON "incident_rules"("workspace_id", "project_id", "environment_id", "rule_type");
CREATE INDEX "incident_rules_service_type_idx" ON "incident_rules"("service_id", "rule_type");
CREATE UNIQUE INDEX "incident_rules_env_default_key" ON "incident_rules"("environment_id", "rule_type") WHERE "service_id" IS NULL;
CREATE UNIQUE INDEX "incident_rules_svc_override_key" ON "incident_rules"("service_id", "rule_type") WHERE "service_id" IS NOT NULL;

CREATE UNIQUE INDEX "incident_eval_state_svc_rule_inst_key" ON "incident_rule_evaluation_states"("service_id", "rule_type", "instance_id");
CREATE INDEX "incident_eval_state_ws_env_idx" ON "incident_rule_evaluation_states"("workspace_id", "environment_id");

CREATE INDEX "incidents_scope_status_opened_idx" ON "incidents"("workspace_id", "project_id", "environment_id", "status", "opened_at" DESC);
CREATE INDEX "incidents_service_status_idx" ON "incidents"("service_id", "status");
CREATE INDEX "incidents_assignee_status_idx" ON "incidents"("assigned_to_user_id", "status");
CREATE UNIQUE INDEX "incidents_active_auto_dedupe_key"
  ON "incidents"("service_id", "rule_type", COALESCE("instance_id", ''))
  WHERE "rule_type" IS NOT NULL AND "status" <> 'RESOLVED';

CREATE INDEX "incident_timeline_events_incident_created_idx" ON "incident_timeline_events"("incident_id", "created_at" ASC);

ALTER TABLE "incident_rules"
  ADD CONSTRAINT "incident_rules_env_fkey" FOREIGN KEY ("environment_id", "project_id", "workspace_id") REFERENCES "environments"("id", "project_id", "workspace_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "incident_rule_evaluation_states"
  ADD CONSTRAINT "incident_eval_state_svc_fkey" FOREIGN KEY ("service_id", "environment_id", "project_id", "workspace_id") REFERENCES "monitored_services"("id", "environment_id", "project_id", "workspace_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "incidents"
  ADD CONSTRAINT "incidents_svc_fkey" FOREIGN KEY ("service_id", "environment_id", "project_id", "workspace_id") REFERENCES "monitored_services"("id", "environment_id", "project_id", "workspace_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "incident_timeline_events"
  ADD CONSTRAINT "incident_timeline_events_incident_id_fkey" FOREIGN KEY ("incident_id") REFERENCES "incidents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
