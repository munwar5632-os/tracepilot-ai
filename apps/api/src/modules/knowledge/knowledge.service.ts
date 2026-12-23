import type { KnowledgeDocument, PrismaClient } from '../../generated/prisma/client.js';
import type { AuditService } from '../audit/audit.service.js';
import {
  NotFoundError,
  ValidationError,
  ConflictError,
  ServiceUnavailableError,
} from '../../lib/errors.js';
import { z, ZodError } from 'zod';
import { buildIncidentEvidencePacket } from '../investigations/evidence-builder.js';
import { createKnowledgeRepository } from './knowledge.repository.js';
import {
  documentInput,
  embedResponse,
  indexResponse,
  type DocumentInput,
  type SearchInput,
} from './knowledge.validation.js';
import { checksum, normalizeDocument, fuseRanks, sanitizeKnowledgeText } from './knowledge.text.js';

export function createKnowledgeService(deps: {
  prisma: PrismaClient;
  auditService: AuditService;
  url: string;
  token: string;
  enqueue: (id: string) => Promise<void>;
  timeoutMs: number;
  candidateLimit: number;
  rrfConstant: number;
  minSimilarity: number;
}) {
  const { prisma, auditService } = deps;
  const repo = createKnowledgeRepository(prisma);
  const safe = (s: string) => sanitizeKnowledgeText(s, 1000);
  const submit = async (id: string) => {
    try {
      await deps.enqueue(id);
    } catch {
      /* pending record recovered by sweep */
    }
  };
  const client = async (path: string, text: string, timeoutMs = deps.timeoutMs) => {
    const res = await fetch(deps.url.replace(/\/$/, '') + '/api/v1/knowledge/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Internal-Service-Token': deps.token },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status === 422) throw new ValidationError('Embedding input rejected');
    if (!res.ok) throw new ServiceUnavailableError('Embedding service unavailable');
    return res.json() as Promise<unknown>;
  };
  const publicDocument = ({ dedupKey: _dedupKey, ...row }: KnowledgeDocument) => row;
  async function present(rows: KnowledgeDocument[], readyOnly: boolean) {
    if (!readyOnly) return rows.map(publicDocument);
    const versions = await prisma.knowledgeDocumentVersion.findMany({
      where: {
        id: { in: rows.flatMap((row) => (row.activeVersionId ? [row.activeVersionId] : [])) },
        status: 'READY',
      },
      select: { id: true, documentId: true, version: true, checksum: true, indexedAt: true },
    });
    const active = new Map(versions.map((version) => [version.id, version]));
    return rows.flatMap((row) => {
      const version = row.activeVersionId ? active.get(row.activeVersionId) : undefined;
      if (!version || version.documentId !== row.id) return [];
      return [
        {
          ...publicDocument(row),
          status: 'READY' as const,
          latestVersion: version.version,
          checksum: version.checksum,
          indexedAt: version.indexedAt,
          failureCode: null,
          updatedAt: version.indexedAt ?? row.createdAt,
        },
      ];
    });
  }

  async function find(workspaceId: string, id: string, readyOnly = false, historical = false) {
    const row = await prisma.knowledgeDocument.findFirst({
      where: {
        workspaceId,
        id,
        ...(historical ? {} : { archivedAt: null }),
        ...(readyOnly ? { activeVersionId: { not: null } } : {}),
      },
    });
    if (!row) throw new NotFoundError('Knowledge document not found');
    const [result] = await present([row], readyOnly);
    if (!result) throw new NotFoundError('Knowledge document not found');
    return result;
  }

  return {
    async create(workspaceId: string, actor: string, input: DocumentInput) {
      input = documentInput.parse(input);
      if (!(await repo.validateScope(workspaceId, input.projectId, input.serviceId)))
        throw new NotFoundError('Scope not found');
      const content = normalizeDocument(input.content);
      const hash = checksum(content);
      const dedupKey = checksum(
        JSON.stringify([workspaceId, input.projectId ?? null, input.serviceId ?? null, hash]),
      );
      const existing = await prisma.knowledgeDocument.findFirst({
        where: { workspaceId, dedupKey, archivedAt: null },
      });
      if (existing) return publicDocument(existing);
      const created = await prisma
        .$transaction(async (tx) => {
          const doc = await tx.knowledgeDocument.create({
            data: {
              workspaceId,
              projectId: input.projectId,
              serviceId: input.serviceId,
              title: safe(input.title),
              description: input.description ? safe(input.description) : null,
              category: safe(input.category),
              tags: input.tags.map(safe),
              sourceType: input.sourceType,
              originalFilename: input.originalFilename ? safe(input.originalFilename) : null,
              checksum: hash,
              dedupKey,
              createdBy: actor,
              updatedBy: actor,
            },
          });
          const version = await tx.knowledgeDocumentVersion.create({
            data: { documentId: doc.id, version: 1, content, checksum: hash },
          });
          await auditService.record(tx, {
            workspaceId,
            actorUserId: actor,
            action: 'KNOWLEDGE_CREATED',
            resourceType: 'KNOWLEDGE_DOCUMENT',
            resourceId: doc.id,
          });
          return { doc, version };
        })
        .catch(async (err: unknown) => {
          const duplicate = await prisma.knowledgeDocument.findFirst({
            where: { workspaceId, dedupKey, archivedAt: null },
          });
          if (duplicate) return { doc: duplicate, version: null };
          throw err;
        });
      if (created.version) await submit(created.version.id);
      return publicDocument(created.doc);
    },
    async list(workspaceId: string, readyOnly: boolean) {
      const rows = await prisma.knowledgeDocument.findMany({
        where: {
          workspaceId,
          archivedAt: null,
          ...(readyOnly ? { activeVersionId: { not: null } } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
      return present(rows, readyOnly);
    },
    find,
    async versions(workspaceId: string, id: string, readyOnly: boolean) {
      const doc = await find(workspaceId, id, readyOnly, true);
      return prisma.knowledgeDocumentVersion.findMany({
        where: { documentId: doc.id, ...(readyOnly ? { status: 'READY' } : {}) },
        select: {
          id: true,
          version: true,
          checksum: true,
          status: true,
          attempts: true,
          createdAt: true,
          indexedAt: true,
          failureCode: true,
        },
        orderBy: { version: 'desc' },
        take: 100,
      });
    },
    async chunks(workspaceId: string, id: string, versionId: string, readyOnly: boolean) {
      const doc = await find(workspaceId, id, readyOnly, true);
      const version = await prisma.knowledgeDocumentVersion.findFirst({
        where: { id: versionId, documentId: doc.id, status: 'READY' },
      });
      if (!version) throw new NotFoundError('Version not found');
      return prisma.knowledgeChunk.findMany({
        where: { versionId },
        select: {
          id: true,
          chunkIndex: true,
          heading: true,
          hierarchy: true,
          text: true,
          tokenCount: true,
          checksum: true,
          embeddingModel: true,
          embeddingDimensions: true,
          metadata: true,
        },
        orderBy: { chunkIndex: 'asc' },
        take: 512,
      });
    },
    async version(workspaceId: string, id: string, versionId: string, readyOnly: boolean) {
      const doc = await find(workspaceId, id, readyOnly, true);
      const version = await prisma.knowledgeDocumentVersion.findFirst({
        where: { id: versionId, documentId: doc.id, ...(readyOnly ? { status: 'READY' } : {}) },
        select: { id: true, version: true, content: true, status: true },
      });
      if (!version) throw new NotFoundError('Version not found');
      return version;
    },
    async replace(workspaceId: string, id: string, actor: string, raw?: string) {
      const doc = await find(workspaceId, id);
      const latest = await prisma.knowledgeDocumentVersion.findFirstOrThrow({
        where: { documentId: id, version: doc.latestVersion },
      });
      const content = normalizeDocument(raw ?? latest.content);
      const hash = checksum(content);
      if (raw !== undefined && hash === latest.checksum) return doc;
      const result = await prisma.$transaction(async (tx) => {
        const changed = await tx.knowledgeDocument.updateMany({
          where: {
            id,
            workspaceId,
            latestVersion: doc.latestVersion,
            archivedAt: null,
            status: { notIn: ['PENDING', 'PROCESSING'] },
          },
          data: {
            latestVersion: { increment: 1 },
            status: 'PENDING',
            checksum: hash,
            dedupKey: checksum(JSON.stringify([workspaceId, doc.projectId, doc.serviceId, hash])),
            updatedBy: actor,
            failureCode: null,
          },
        });
        if (!changed.count) throw new ConflictError('Document is busy or changed');
        const version = await tx.knowledgeDocumentVersion.create({
          data: { documentId: id, version: doc.latestVersion + 1, content, checksum: hash },
        });
        await auditService.record(tx, {
          workspaceId,
          actorUserId: actor,
          action: 'KNOWLEDGE_VERSION_CREATED',
          resourceType: 'KNOWLEDGE_DOCUMENT',
          resourceId: id,
        });
        return version;
      });
      await submit(result.id);
      return find(workspaceId, id);
    },
    async archive(workspaceId: string, id: string, actor: string) {
      await find(workspaceId, id);
      return prisma.$transaction(async (tx) => {
        await tx.knowledgeDocument.updateMany({
          where: { id, workspaceId, archivedAt: null },
          data: { status: 'ARCHIVED', archivedAt: new Date(), updatedBy: actor },
        });
        await tx.knowledgeDocumentVersion.updateMany({
          where: { documentId: id, status: { in: ['PENDING', 'PROCESSING'] } },
          data: { status: 'ARCHIVED' },
        });
        await auditService.record(tx, {
          workspaceId,
          actorUserId: actor,
          action: 'KNOWLEDGE_ARCHIVED',
          resourceType: 'KNOWLEDGE_DOCUMENT',
          resourceId: id,
        });
      });
    },
    async process(id: string, retry: boolean) {
      const version = await prisma.knowledgeDocumentVersion.findUnique({ where: { id } });
      if (!version) return;
      const startedAt = new Date();
      const claimed = await prisma.$transaction(async (tx) => {
        const doc = await tx.knowledgeDocument.updateMany({
          where: {
            id: version.documentId,
            archivedAt: null,
            latestVersion: version.version,
            status: 'PENDING',
          },
          data: { status: 'PROCESSING' },
        });
        if (!doc.count) return false;
        const row = await tx.knowledgeDocumentVersion.updateMany({
          where: { id, status: 'PENDING' },
          data: { status: 'PROCESSING', startedAt, attempts: { increment: 1 } },
        });
        if (!row.count) throw new ConflictError('Version already claimed');
        return true;
      });
      if (!claimed) return;
      try {
        const result = indexResponse.parse(await client('index', version.content));
        await prisma.$transaction(
          async (tx) => {
            const doc = await tx.knowledgeDocument.updateMany({
              where: {
                id: version.documentId,
                latestVersion: version.version,
                status: 'PROCESSING',
                archivedAt: null,
              },
              data: {
                status: 'READY',
                activeVersionId: id,
                indexedAt: new Date(),
                failureCode: null,
              },
            });
            if (!doc.count) return;
            const active = await tx.knowledgeDocumentVersion.updateMany({
              where: { id, status: 'PROCESSING', startedAt },
              data: { status: 'READY', indexedAt: new Date(), failureCode: null },
            });
            if (!active.count) throw new ConflictError('Index lease expired');
            for (const c of result.chunks)
              await tx.$executeRaw`INSERT INTO knowledge_chunks(version_id,chunk_index,heading,hierarchy,text,token_count,checksum,embedding_model,embedding_dimensions,embedding) VALUES (${id}::uuid,${c.index},${c.heading},${c.hierarchy}::text[],${normalizeDocument(c.text)},${c.tokenCount},${c.checksum},${result.model},384,${JSON.stringify(c.embedding)}::vector)`;
            const indexed = await tx.knowledgeDocument.findUniqueOrThrow({
              where: { id: version.documentId },
            });
            await auditService.record(tx, {
              workspaceId: indexed.workspaceId,
              actorUserId: indexed.updatedBy,
              action: 'KNOWLEDGE_INDEXED',
              resourceType: 'KNOWLEDGE_DOCUMENT',
              resourceId: indexed.id,
              metadata: { version: version.version, chunkCount: result.chunks.length },
            });
          },
          { timeout: 30000 },
        );
      } catch (error) {
        const invalid = error instanceof ValidationError || error instanceof ZodError;
        const status = retry && !invalid ? 'PENDING' : 'FAILED';
        const failureCode = invalid ? 'INVALID_INDEX_INPUT' : 'INDEXING_FAILED';
        await prisma.$transaction(async (tx) => {
          // Match the document then the claimed version, in the same lock order as indexing.
          const document = await tx.knowledgeDocument.updateMany({
            where: {
              id: version.documentId,
              latestVersion: version.version,
              status: 'PROCESSING',
              archivedAt: null,
            },
            data: { status, failureCode },
          });
          if (!document.count) return;
          const changed = await tx.knowledgeDocumentVersion.updateMany({
            where: { id, status: 'PROCESSING', startedAt },
            data: { status, failureCode },
          });
          if (!changed.count) throw new ConflictError('Index lease expired');
          if (status === 'FAILED') {
            const failed = await tx.knowledgeDocument.findUniqueOrThrow({
              where: { id: version.documentId },
            });
            await auditService.record(tx, {
              workspaceId: failed.workspaceId,
              actorUserId: failed.updatedBy,
              action: 'KNOWLEDGE_INDEX_FAILED',
              resourceType: 'KNOWLEDGE_DOCUMENT',
              resourceId: failed.id,
              metadata: { version: version.version, failureCode },
            });
          }
        });
        if (invalid) throw new ValidationError('Knowledge indexing failed');
        throw new Error('Knowledge indexing failed');
      }
    },
    async recover() {
      const cutoff = new Date(Date.now() - deps.timeoutMs - 60000);
      const expirePending = new Date(Date.now() - 2 * 60 * 60 * 1000);
      const stale = await prisma.knowledgeDocumentVersion.findMany({
        where: {
          OR: [
            { status: 'PROCESSING', startedAt: { lt: cutoff } },
            { status: 'PENDING', createdAt: { lt: expirePending } },
          ],
        },
        take: 25,
      });
      for (const row of stale)
        await prisma.$transaction(async (tx) => {
          const doc = await tx.knowledgeDocument.updateMany({
            where: {
              id: row.documentId,
              latestVersion: row.version,
              status: row.status,
              archivedAt: null,
            },
            data: { status: 'FAILED', failureCode: 'STALE_INDEX' },
          });
          if (!doc.count) return;
          const changed = await tx.knowledgeDocumentVersion.updateMany({
            where: { id: row.id, status: row.status, startedAt: row.startedAt },
            data: { status: 'FAILED', failureCode: 'STALE_INDEX' },
          });
          if (!changed.count) throw new ConflictError('Index lease changed');
          const failed = await tx.knowledgeDocument.findUniqueOrThrow({
            where: { id: row.documentId },
          });
          await auditService.record(tx, {
            workspaceId: failed.workspaceId,
            actorUserId: failed.updatedBy,
            action: 'KNOWLEDGE_INDEX_FAILED',
            resourceType: 'KNOWLEDGE_DOCUMENT',
            resourceId: failed.id,
            metadata: { version: row.version, failureCode: 'STALE_INDEX' },
          });
        });
      const pending = await prisma.knowledgeDocumentVersion.findMany({
        where: { status: 'PENDING' },
        take: 25,
        orderBy: { createdAt: 'asc' },
      });
      for (const row of pending) await submit(row.id);
    },
    async search(workspaceId: string, input: SearchInput, timeoutMs = deps.timeoutMs) {
      if (!(await repo.validateScope(workspaceId, input.projectId, input.serviceId)))
        throw new NotFoundError('Scope not found');
      const query = normalizeDocument(input.query);
      const filters = { ...input, query };
      const start = performance.now();
      const vector =
        input.mode === 'keyword'
          ? undefined
          : embedResponse.parse(await client('embed', query, timeoutMs)).embedding;
      const [semantic, keyword] = await Promise.all([
        vector
          ? repo.rank(workspaceId, filters, vector, deps.candidateLimit, deps.minSimilarity)
          : [],
        input.mode === 'semantic'
          ? []
          : repo.rank(workspaceId, filters, undefined, deps.candidateLimit, deps.minSimilarity),
      ]);
      const rawRanked =
        input.mode === 'hybrid'
          ? fuseRanks(semantic, keyword, Math.max(input.limit * 2, input.limit), deps.rrfConstant)
          : (input.mode === 'semantic' ? semantic : keyword)
              .slice(0, Math.max(input.limit * 2, input.limit))
              .map((item, index) => ({
                ...item,
                rank: index + 1,
                semanticSimilarity: input.mode === 'semantic' ? item.score : null,
                keywordScore: input.mode === 'keyword' ? item.score : null,
              }));
      // Apply heading-level diversity so diagnostic and recovery sections aren't crowded out
      // by duplicate chunks from the same section heading.
      const seenHeadings = new Set<string>();
      const diverse: typeof rawRanked = [];
      const overflow: typeof rawRanked = [];
      for (const item of rawRanked) {
        const key = `${item.documentId}:${(item.heading ?? '').toLowerCase()}`;
        if (!seenHeadings.has(key) && diverse.length < input.limit) {
          seenHeadings.add(key);
          diverse.push(item);
        } else {
          overflow.push(item);
        }
      }
      const items = [...diverse, ...overflow].slice(0, input.limit);
      return {
        query,
        mode: input.mode,
        items,
        semanticCandidates: semantic.length,
        keywordCandidates: keyword.length,
        durationMs: Math.round(performance.now() - start),
      };
    },
    async incidentQuery(workspaceId: string, incidentId: string) {
      const inc = await prisma.incident.findFirst({ where: { workspaceId, id: incidentId } });
      if (!inc) throw new NotFoundError('Incident not found');
      const previous = await prisma.incidentInvestigation.findFirst({
        where: {
          workspaceId,
          projectId: inc.projectId,
          environmentId: inc.environmentId,
          incidentId,
          status: 'COMPLETED',
        },
        orderBy: { createdAt: 'desc' },
        select: { evidenceSnapshot: true },
      });
      const schema = z.object({
        items: z.array(z.object({ type: z.string(), content: z.string() })).max(40),
      });
      const preserved = schema.safeParse(previous?.evidenceSnapshot);
      const fallback = preserved.success
        ? null
        : await buildIncidentEvidencePacket(
            prisma,
            { workspaceId, projectId: inc.projectId, environmentId: inc.environmentId },
            incidentId,
          );
      const items = preserved.success ? preserved.data.items : (fallback?.packet.items ?? []);
      const errors = items.filter((i) => i.type === 'LOG_ERROR' || i.type === 'LOG_WARN');
      const useful = errors.length
        ? errors
        : items.filter(
            (i) =>
              i.type === 'TRIGGER' ||
              i.type === 'METRIC' ||
              (i.type === 'HEALTH_CHECK' && !i.content.includes('SUCCESS')),
          );
      const observations = [
        ...new Set(
          useful.map((i) =>
            safe(i.content)
              .replace(/\s*\((?:req|trace):[^)]*\)/gi, '')
              .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27,36}\b/gi, '')
              .replace(/^\[(?:ERROR|WARN|FATAL)\]\s*/, '')
              .trim(),
          ),
        ),
      ].slice(0, 3);
      const query = safe(
        [inc.title, inc.ruleType?.replaceAll('_', ' '), ...observations].filter(Boolean).join(' '),
      ).slice(0, 550);
      return { query, projectId: inc.projectId, serviceId: inc.serviceId };
    },
  };
}
export type KnowledgeService = ReturnType<typeof createKnowledgeService>;
