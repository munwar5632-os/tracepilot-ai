import type { KnowledgeCandidate as Match } from '@tracepilot/shared-types';
import { Prisma, type PrismaClient } from '../../generated/prisma/client.js';
import { keywordTerms } from './knowledge.text.js';
import type { SearchInput } from './knowledge.validation.js';

export function createKnowledgeRepository(prisma: PrismaClient) {
  return {
    async validateScope(workspaceId: string, projectId?: string, serviceId?: string) {
      if (
        projectId &&
        !(await prisma.project.findFirst({
          where: { id: projectId, workspaceId, archivedAt: null },
          select: { id: true },
        }))
      )
        return false;
      if (
        serviceId &&
        !(await prisma.monitoredService.findFirst({
          where: { id: serviceId, workspaceId, projectId, archivedAt: null },
          select: { id: true },
        }))
      )
        return false;
      return !serviceId || !!projectId;
    },
    async rank(
      workspaceId: string,
      filters: SearchInput,
      vector: number[] | undefined,
      limit: number,
      minSimilarity: number,
    ): Promise<Match[]> {
      const scope = Prisma.sql`d.workspace_id=${workspaceId}::uuid AND d.archived_at IS NULL AND v.status='READY'
        AND (${filters.projectId ?? null}::uuid IS NULL OR d.project_id IS NULL OR d.project_id=${filters.projectId ?? null}::uuid)
        AND (${filters.serviceId ?? null}::uuid IS NULL OR d.service_id IS NULL OR d.service_id=${filters.serviceId ?? null}::uuid)
        AND (${filters.category ?? null}::text IS NULL OR d.category=${filters.category ?? null})
        AND (${filters.tag ?? null}::text IS NULL OR ${filters.tag ?? null}=ANY(d.tags))`;
      const terms = keywordTerms(filters.query);
      if (!vector && !terms) return [];
      // PostgreSQL constructs and escapes lexemes. OR broadens lexical recall; an AND
      // match earns extra lexical rank without mixing cosine and keyword scores.
      const conjunction = Prisma.sql`plainto_tsquery('simple',${terms})`;
      const disjunction = Prisma.sql`to_tsquery('simple', replace((${conjunction})::text, ' & ', ' | '))`;
      const score = vector
        ? Prisma.sql`1-(c.embedding <=> ${JSON.stringify(vector)}::vector)`
        : Prisma.sql`ts_rank_cd(c.search_vector,${disjunction}) + 2*ts_rank_cd(c.search_vector,${conjunction})`;
      const match = vector
        ? Prisma.sql`${score} >= ${minSimilarity}`
        : Prisma.sql`c.search_vector @@ ${disjunction}`;
      return prisma.$queryRaw<
        Match[]
      >(Prisma.sql`SELECT c.id AS "chunkId",d.id AS "documentId",v.id AS "versionId",d.title,c.heading,c.text,c.metadata,${score}::float8 AS score
        FROM knowledge_documents d JOIN knowledge_document_versions v ON v.id=d.active_version_id JOIN knowledge_chunks c ON c.version_id=v.id
        WHERE ${scope} AND ${match} ORDER BY score DESC,c.id LIMIT ${limit}`);
    },
  };
}
