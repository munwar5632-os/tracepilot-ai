import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createDatabaseClient } from '../../src/config/database.js';
import { getEnv } from '../../src/config/env.js';
import { createAuditRepository } from '../../src/modules/audit/audit.repository.js';
import { createAuditService } from '../../src/modules/audit/audit.service.js';
import { createKnowledgeService } from '../../src/modules/knowledge/knowledge.service.js';
import {
  documentInput,
  searchInput,
  indexResponse,
} from '../../src/modules/knowledge/knowledge.validation.js';
import { normalizeDocument, fuseRanks } from '../../src/modules/knowledge/knowledge.text.js';
import { hasPermission } from '../../src/authorization/role-permissions.js';
import { PERMISSIONS } from '../../src/authorization/permissions.js';

describe('Knowledge validation and ranking', () => {
  it('rejects unsupported, empty, oversized and unsafe documents', () => {
    for (const patch of [
      { content: ' ' },
      { content: 'x'.repeat(60001) },
      { originalFilename: '../secret.md' },
      { originalFilename: 'x.pdf' },
      { content: 'bad\u0000' },
    ])
      expect(documentInput.safeParse({ title: 'Demo', content: 'text', ...patch }).success).toBe(
        false,
      );
    expect(searchInput.safeParse({ query: '', limit: 99 }).success).toBe(false);
  });
  it('normalizes Unicode and redacts secrets without flattening technical lines', () => {
    const result = normalizeDocument('# Test\r\n1. Step\r\npassword=testing-secret\r\nCafe\u0301');
    expect(result).toContain('# Test\n1. Step');
    expect(result).toContain('Caf\u00e9');
    expect(result).not.toContain('testing-secret');
  });
  it('validates vector dimensions and norm', () => {
    expect(
      indexResponse.safeParse({
        model: 'sentence-transformers/all-MiniLM-L6-v2',
        dimensions: 384,
        chunks: [
          {
            index: 0,
            heading: null,
            hierarchy: [],
            text: 'a',
            tokenCount: 1,
            checksum: 'a'.repeat(64),
            embedding: [1],
          },
        ],
      }).success,
    ).toBe(false);
  });
  it('fuses reciprocal ranks deterministically and deduplicates chunks', () => {
    const ranked = fuseRanks(
      [{ chunkId: 'a' }, { chunkId: 'b' }],
      [{ chunkId: 'b' }, { chunkId: 'c' }],
      5,
    );
    expect(ranked.map((r) => r.chunkId)).toEqual(['b', 'a', 'c']);
    expect(ranked[0]?.rrfScore).toBeCloseTo(1 / 61 + 1 / 62);
    expect(fuseRanks([], [], 5)).toEqual([]);
  });
  it('enforces role grants', () => {
    expect(hasPermission('ADMIN', PERMISSIONS.KNOWLEDGE_ARCHIVE)).toBe(true);
    expect(hasPermission('DEVELOPER', PERMISSIONS.KNOWLEDGE_CREATE)).toBe(true);
    expect(hasPermission('VIEWER', PERMISSIONS.KNOWLEDGE_SEARCH)).toBe(true);
    expect(hasPermission('VIEWER', PERMISSIONS.KNOWLEDGE_CREATE)).toBe(false);
  });
});

describe('Knowledge real PostgreSQL lifecycle with deterministic embedding fixture', () => {
  const env = getEnv();
  const url = new URL(process.env.TEST_DATABASE_URL || env.DATABASE_URL);
  url.pathname = '/tracepilot_test';
  if (url.port !== '5434') throw Error('Unsafe test db');
  const db = createDatabaseClient({ ...env, DATABASE_URL: url.toString() });
  const auditService = createAuditService(createAuditRepository(db.prisma));
  const queue: string[] = [];
  const vector = [1, ...Array<number>(383).fill(0)];
  const service = createKnowledgeService({
    prisma: db.prisma,
    auditService,
    url: 'http://127.0.0.1:8101',
    token: 'fixture',
    enqueue: async (id) => {
      queue.push(id);
    },
    timeoutMs: 10000,
    candidateLimit: 20,
    rrfConstant: 60,
    minSimilarity: 0.35,
  });
  let workspaceId = '',
    actor = '',
    otherId = '',
    projectId = '',
    serviceId = '';
  beforeAll(async () => {
    const stamp = crypto.randomUUID();
    const user = await db.prisma.user.create({
      data: {
        email: 'kb-test-' + stamp + '@example.com',
        emailNormalized: 'kb-test-' + stamp + '@example.com',
        fullName: 'KB test',
        passwordHash: 'fixture',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
      },
    });
    actor = user.id;
    workspaceId = (
      await db.prisma.workspace.create({
        data: { name: 'KB test', slug: 'kb-' + stamp, createdById: actor },
      })
    ).id;
    otherId = (
      await db.prisma.workspace.create({
        data: { name: 'KB other', slug: 'kb-other-' + stamp, createdById: actor },
      })
    ).id;
    projectId = (
      await db.prisma.project.create({
        data: { workspaceId, name: 'KB project', slug: 'kb-project' },
      })
    ).id;
    const environment = await db.prisma.environment.create({
      data: { workspaceId, projectId, name: 'KB test', slug: 'kb-test' },
    });
    serviceId = (
      await db.prisma.monitoredService.create({
        data: {
          workspaceId,
          projectId,
          environmentId: environment.id,
          name: 'KB service',
          slug: 'kb-service',
          targetUrl: 'http://127.0.0.1:4200/health',
          isEnabled: false,
        },
      })
    ).id;
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    if (!workspaceId || !otherId) {
      await db.close();
      return;
    }
    await db.prisma
      .$executeRaw`UPDATE knowledge_documents SET active_version_id=NULL WHERE workspace_id IN (${workspaceId}::uuid,${otherId}::uuid)`;
    await db.prisma
      .$executeRaw`DELETE FROM knowledge_chunks WHERE version_id IN (SELECT v.id FROM knowledge_document_versions v JOIN knowledge_documents d ON d.id=v.document_id WHERE d.workspace_id IN (${workspaceId}::uuid,${otherId}::uuid))`;
    await db.prisma
      .$executeRaw`DELETE FROM knowledge_document_versions WHERE document_id IN (SELECT id FROM knowledge_documents WHERE workspace_id IN (${workspaceId}::uuid,${otherId}::uuid))`;
    await db.prisma.knowledgeDocument.deleteMany({
      where: { workspaceId: { in: [workspaceId, otherId] } },
    });
    await db.prisma.auditLog.deleteMany({ where: { workspaceId: { in: [workspaceId, otherId] } } });
    await db.prisma.monitoredService.deleteMany({ where: { workspaceId } });
    await db.prisma.environment.deleteMany({ where: { workspaceId } });
    await db.prisma.project.deleteMany({ where: { workspaceId } });
    await db.prisma.workspace.deleteMany({ where: { id: { in: [workspaceId, otherId] } } });
    await db.prisma.user.deleteMany({ where: { id: actor } });
    await db.close();
  });
  it('deduplicates, indexes atomically, fences tenants, retrieves and retains previous version on failure', async () => {
    let fail = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, options: RequestInit) => {
        if (fail) return new Response('{}', { status: 503 });
        const body = JSON.parse(options.body as string);
        return new Response(
          JSON.stringify(
            url.endsWith('/embed')
              ? {
                  model: 'sentence-transformers/all-MiniLM-L6-v2',
                  dimensions: 384,
                  embedding: vector,
                }
              : {
                  model: 'sentence-transformers/all-MiniLM-L6-v2',
                  dimensions: 384,
                  chunks: [
                    {
                      index: 0,
                      heading: 'Pool',
                      hierarchy: ['Pool'],
                      text: body.text,
                      tokenCount: 10,
                      checksum: 'a'.repeat(64),
                      embedding: vector,
                    },
                  ],
                },
          ),
        );
      }),
    );
    const input = documentInput.parse({
      projectId,
      serviceId,
      title: 'Pool troubleshooting',
      content: 'PostgreSQL pool exhaustion and connection timeout',
      tags: ['db'],
    });
    const doc = await service.create(workspaceId, actor, input);
    expect((await service.create(workspaceId, actor, input)).id).toBe(doc.id);
    expect(queue).toHaveLength(1);
    expect(await service.list(workspaceId, true)).toEqual([]);
    const first = queue[0]!;
    await Promise.all([service.process(first, false), service.process(first, false)]);
    expect(fetch).toHaveBeenCalledTimes(1);
    const ready = await service.find(workspaceId, doc.id);
    expect(ready.activeVersionId).toBe(first);
    expect(ready.status).toBe('READY');
    expect(await service.chunks(workspaceId, doc.id, first, true)).toHaveLength(1);
    expect((await service.version(workspaceId, doc.id, first, true)).content).toBe(input.content);
    await expect(service.version(otherId, doc.id, first, true)).rejects.toThrow();
    await expect(service.find(otherId, doc.id)).rejects.toThrow();
    await expect(service.create(otherId, actor, input)).rejects.toThrow();
    await expect(
      service.search(
        workspaceId,
        searchInput.parse({
          query: 'pool',
          projectId,
          serviceId: crypto.randomUUID(),
          mode: 'keyword',
        }),
      ),
    ).rejects.toThrow();
    for (const mode of ['semantic', 'keyword', 'hybrid'] as const) {
      const result = await service.search(
        workspaceId,
        searchInput.parse({ query: 'PostgreSQL pool', projectId, serviceId, mode }),
      );
      expect(result.items[0]?.documentId).toBe(doc.id);
    }
    expect(
      (await service.search(otherId, searchInput.parse({ query: 'pool', mode: 'keyword' }))).items,
    ).toEqual([]);
    await service.replace(workspaceId, doc.id, actor, 'PostgreSQL database pool replacement');
    const second = queue[1]!;
    expect((await service.find(workspaceId, doc.id)).activeVersionId).toBe(first);
    expect((await service.find(workspaceId, doc.id, true)).status).toBe('READY');
    expect((await service.find(workspaceId, doc.id, true)).latestVersion).toBe(1);
    fail = true;
    await expect(service.process(second, false)).rejects.toThrow('Knowledge indexing failed');
    expect((await service.find(workspaceId, doc.id)).activeVersionId).toBe(first);
    expect((await service.find(workspaceId, doc.id)).status).toBe('FAILED');
    await service.replace(workspaceId, doc.id, actor);
    fail = false;
    await service.process(queue[2]!, false);
    expect((await service.find(workspaceId, doc.id)).activeVersionId).toBe(queue[2]);
    await service.archive(workspaceId, doc.id, actor);
    expect(await service.chunks(workspaceId, doc.id, first, true)).toHaveLength(1);
    expect((await service.version(workspaceId, doc.id, first, true)).content).toBe(input.content);
    expect(
      (await service.search(workspaceId, searchInput.parse({ query: 'pool', mode: 'keyword' })))
        .items,
    ).toEqual([]);
    vi.unstubAllGlobals();
  });
});
