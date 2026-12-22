CREATE TYPE "knowledge_status" AS ENUM ('PENDING','PROCESSING','READY','FAILED','ARCHIVED');
CREATE TABLE "knowledge_documents" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "workspace_id" UUID NOT NULL REFERENCES "workspaces"("id"),
  "project_id" UUID,
  "service_id" UUID,
  "title" VARCHAR(180) NOT NULL,
  "description" TEXT,
  "category" VARCHAR(80) NOT NULL,
  "tags" TEXT[] NOT NULL DEFAULT '{}',
  "source_type" VARCHAR(16) NOT NULL,
  "original_filename" VARCHAR(180),
  "checksum" VARCHAR(64) NOT NULL,
  "dedup_key" VARCHAR(64) NOT NULL,
  "status" "knowledge_status" NOT NULL DEFAULT 'PENDING',
  "active_version_id" UUID,
  "latest_version" INTEGER NOT NULL DEFAULT 1,
  "created_by" UUID NOT NULL REFERENCES "users"("id"),
  "updated_by" UUID NOT NULL REFERENCES "users"("id"),
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "indexed_at" TIMESTAMPTZ,
  "archived_at" TIMESTAMPTZ,
  "failure_code" VARCHAR(64),
  CONSTRAINT "knowledge_project_scope_fk" FOREIGN KEY ("project_id","workspace_id") REFERENCES "projects"("id","workspace_id"),
  CONSTRAINT "knowledge_service_has_project" CHECK ("service_id" IS NULL OR "project_id" IS NOT NULL)
);
CREATE UNIQUE INDEX "knowledge_service_scope_key" ON "monitored_services"("id","project_id","workspace_id");
ALTER TABLE "knowledge_documents" ADD CONSTRAINT "knowledge_service_scope_fk" FOREIGN KEY ("service_id","project_id","workspace_id") REFERENCES "monitored_services"("id","project_id","workspace_id");
CREATE UNIQUE INDEX "knowledge_active_dedup_key" ON "knowledge_documents"("dedup_key") WHERE "archived_at" IS NULL;
CREATE INDEX "knowledge_document_scope_idx" ON "knowledge_documents"("workspace_id","project_id","service_id");
CREATE TABLE "knowledge_document_versions" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "document_id" UUID NOT NULL REFERENCES "knowledge_documents"("id") ON DELETE RESTRICT,
  "version" INTEGER NOT NULL,
  "content" TEXT NOT NULL,
  "checksum" VARCHAR(64) NOT NULL,
  "status" "knowledge_status" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "started_at" TIMESTAMPTZ,
  "indexed_at" TIMESTAMPTZ,
  "failure_code" VARCHAR(64),
  UNIQUE ("document_id","version"), UNIQUE ("id","document_id")
);
ALTER TABLE "knowledge_documents" ADD CONSTRAINT "knowledge_active_version_fk" FOREIGN KEY ("active_version_id","id") REFERENCES "knowledge_document_versions"("id","document_id");
CREATE INDEX "knowledge_version_state_idx" ON "knowledge_document_versions"("status","created_at");
CREATE TABLE "knowledge_chunks" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "version_id" UUID NOT NULL REFERENCES "knowledge_document_versions"("id") ON DELETE RESTRICT,
  "chunk_index" INTEGER NOT NULL,
  "heading" TEXT,
  "hierarchy" TEXT[] NOT NULL DEFAULT '{}',
  "text" TEXT NOT NULL,
  "token_count" INTEGER NOT NULL CHECK ("token_count" BETWEEN 1 AND 256),
  "checksum" VARCHAR(64) NOT NULL,
  "embedding_model" VARCHAR(128) NOT NULL,
  "embedding_dimensions" INTEGER NOT NULL CHECK ("embedding_dimensions" = 384),
  "embedding" vector(384) NOT NULL,
  "search_vector" tsvector GENERATED ALWAYS AS (to_tsvector('simple', coalesce("heading",'') || ' ' || "text")) STORED,
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE ("version_id","chunk_index")
);
CREATE INDEX "knowledge_chunk_search_idx" ON "knowledge_chunks" USING GIN ("search_vector");
