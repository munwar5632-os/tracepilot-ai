ALTER TYPE "email_delivery_type" ADD VALUE IF NOT EXISTS 'ALERT_NOTIFICATION';

CREATE TYPE "notification_type" AS ENUM (
  'INCIDENT_CREATED',
  'INCIDENT_SEVERITY_CHANGED',
  'INCIDENT_RESOLVED',
  'INVESTIGATION_COMPLETED',
  'INVESTIGATION_FAILED'
);

CREATE TYPE "notification_severity" AS ENUM (
  'INFO',
  'LOW',
  'MEDIUM',
  'HIGH',
  'CRITICAL'
);

CREATE TABLE "notifications" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "workspace_id" UUID NOT NULL,
  "project_id" UUID,
  "environment_id" UUID,
  "type" "notification_type" NOT NULL,
  "severity" "notification_severity" NOT NULL DEFAULT 'INFO',
  "title" VARCHAR(180) NOT NULL,
  "message" VARCHAR(500) NOT NULL,
  "link_url" VARCHAR(512),
  "resource_type" VARCHAR(64) NOT NULL,
  "resource_id" VARCHAR(128),
  "dedupe_key" VARCHAR(180) NOT NULL,
  "read_at" TIMESTAMPTZ(6),
  "email_delivery_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "notifications_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "notifications_user_fk" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "notifications_workspace_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "notifications_user_dedupe_key"
  ON "notifications" ("user_id", "dedupe_key");

CREATE INDEX "notifications_user_read_created_idx"
  ON "notifications" ("user_id", "read_at", "created_at" DESC);

CREATE INDEX "notifications_user_ws_created_idx"
  ON "notifications" ("user_id", "workspace_id", "created_at" DESC);

CREATE TABLE "user_notification_preferences" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "in_app_enabled" BOOLEAN NOT NULL DEFAULT true,
  "email_enabled" BOOLEAN NOT NULL DEFAULT true,
  "min_severity" "notification_severity" NOT NULL DEFAULT 'MEDIUM',
  "notify_incident_created" BOOLEAN NOT NULL DEFAULT true,
  "notify_incident_severity_change" BOOLEAN NOT NULL DEFAULT true,
  "notify_incident_resolved" BOOLEAN NOT NULL DEFAULT true,
  "notify_investigation_completed" BOOLEAN NOT NULL DEFAULT true,
  "notify_investigation_failed" BOOLEAN NOT NULL DEFAULT true,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "user_notification_preferences_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "user_notification_preferences_user_fk" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "user_notif_prefs_user_id_key"
  ON "user_notification_preferences" ("user_id");
