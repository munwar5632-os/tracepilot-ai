CREATE TYPE "assistant_message_role" AS ENUM ('USER', 'ASSISTANT');

CREATE TYPE "assistant_message_status" AS ENUM ('COMPLETED', 'FAILED', 'CANCELLED');

CREATE TABLE "assistant_conversations" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "workspace_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "environment_id" UUID NOT NULL,
  "created_by_user_id" UUID NOT NULL,
  "incident_id" UUID,
  "title" VARCHAR(120) NOT NULL,
  "archived_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "assistant_conversations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "assistant_conversations_workspace_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "assistant_conversations_project_fk" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "assistant_conversations_environment_fk" FOREIGN KEY ("environment_id") REFERENCES "environments"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "assistant_conversations_incident_fk" FOREIGN KEY ("incident_id") REFERENCES "incidents"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "assistant_conv_scope_idx"
  ON "assistant_conversations" ("workspace_id", "project_id", "environment_id", "archived_at", "updated_at" DESC);

CREATE INDEX "assistant_conv_incident_idx"
  ON "assistant_conversations" ("incident_id");

CREATE TABLE "assistant_messages" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "conversation_id" UUID NOT NULL,
  "role" "assistant_message_role" NOT NULL,
  "status" "assistant_message_status" NOT NULL DEFAULT 'COMPLETED',
  "content" TEXT NOT NULL,
  "citations" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "tool_summaries" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "intent" VARCHAR(48),
  "model_name" VARCHAR(128),
  "prompt_tokens" INTEGER,
  "output_tokens" INTEGER,
  "duration_ms" INTEGER,
  "error_code" VARCHAR(64),
  "error_message" VARCHAR(480),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "assistant_messages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "assistant_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "assistant_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "assistant_msg_conv_created_idx"
  ON "assistant_messages" ("conversation_id", "created_at");
