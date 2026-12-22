-- TracePilot AI — PostgreSQL initialization script
-- Ensures the pgvector extension is enabled on first database creation.
CREATE EXTENSION IF NOT EXISTS vector;
