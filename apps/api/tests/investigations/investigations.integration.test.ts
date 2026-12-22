import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';
import request from 'supertest';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import pino from 'pino';
import { createApp } from '../../src/app.js';
import { createDatabaseClient } from '../../src/config/database.js';
import { createAuditRepository } from '../../src/modules/audit/audit.repository.js';
import { createAuditService } from '../../src/modules/audit/audit.service.js';
import {
  createDefaultAnalyzeClient,
  createInvestigationService,
} from '../../src/modules/investigations/investigation.service.js';
import { createWorkspaceRouter } from '../../src/modules/workspaces/workspace.routes.js';

// Guard: strictly run ONLY against isolated tracepilot_test on port 5434.
const rawTestUrl = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || '';
if (!rawTestUrl) {
  throw new Error('DATABASE_URL or TEST_DATABASE_URL is required');
}
const parsed = new URL(rawTestUrl);
parsed.pathname = '/tracepilot_test';
if (parsed.port !== '5434' || parsed.pathname !== '/tracepilot_test') {
  throw new Error(`Refusing unsafe test DB target: ${parsed.port}${parsed.pathname}`);
}

describe('Phase 8A AI Incident Investigations Integration (Real PG, mocked Ollama)', () => {
  const db = createDatabaseClient(
    {
      DATABASE_URL: parsed.toString(),
      DB_POOL_MAX: 4,
      DB_CONNECTION_TIMEOUT_MS: 5000,
      DB_IDLE_TIMEOUT_MS: 5000,
    },
    pino({ level: 'silent' }),
  );
  const auditService = createAuditService(createAuditRepository(db.prisma));
  const stamp = `${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;

  let adminId = '';
  let viewerId = '';
  let outsiderId = '';
  let wsId = '';
  let otherWsId = '';
  let projectId = '';
  let envId = '';
  let serviceId = '';
  let incidentId = '';
  const createdEmails: string[] = [];

  beforeAll(async () => {
    const mkUser = async (tag: string) => {
      const email = `inv-int-${tag}-${stamp}@example.com`;
      createdEmails.push(email);
      return db.prisma.user.create({
        data: {
          email,
          emailNormalized: email.toLowerCase(),
          fullName: `Inv ${tag}`,
          passwordHash: 'not-used-in-direct-test',
          status: 'ACTIVE',
          emailVerifiedAt: new Date(),
        },
      });
    };

    const [admin, viewer, outsider] = await Promise.all([
      mkUser('admin'),
      mkUser('viewer'),
      mkUser('outsider'),
    ]);
    adminId = admin.id;
    viewerId = viewer.id;
    outsiderId = outsider.id;

    const ws = await db.prisma.workspace.create({
      data: { name: `Inv WS ${stamp}`, slug: `inv-ws-${stamp}`, createdById: adminId },
    });
    wsId = ws.id;
    const otherWs = await db.prisma.workspace.create({
      data: { name: `Other WS ${stamp}`, slug: `other-ws-${stamp}`, createdById: outsiderId },
    });
    otherWsId = otherWs.id;

    await db.prisma.workspaceMember.createMany({
      data: [
        { workspaceId: wsId, userId: adminId, role: 'ADMIN' },
        { workspaceId: wsId, userId: viewerId, role: 'VIEWER' },
        { workspaceId: otherWsId, userId: outsiderId, role: 'ADMIN' },
      ],
    });

    const project = await db.prisma.project.create({
      data: { workspaceId: wsId, name: 'Orders', slug: `orders-${stamp}` },
    });
    projectId = project.id;
    const env = await db.prisma.environment.create({
      data: { workspaceId: wsId, projectId, name: 'Development', slug: 'development' },
    });
    envId = env.id;
    const svc = await db.prisma.monitoredService.create({
      data: {
        workspaceId: wsId,
        projectId,
        environmentId: envId,
        name: 'Orders API',
        slug: `orders-api-${stamp}`,
        serviceType: 'HTTP_API',
        targetUrl: 'http://127.0.0.1:4200/health',
        httpMethod: 'GET',
        expectedStatusCode: 200,
        checkIntervalSeconds: 30,
        timeoutMs: 3000,
        failureThreshold: 2,
        recoveryThreshold: 2,
      },
    });
    serviceId = svc.id;

    await db.prisma.logEntry.create({
      data: {
        workspaceId: wsId,
        projectId,
        environmentId: envId,
        serviceId,
        eventId: `inv-log-${stamp}`,
        timestamp: new Date(),
        level: 'ERROR',
        message: 'DB timeout authorization: Bearer top-secret-jwt-value',
        traceId: 'tr-inv-1',
      },
    });

    const incident = await db.prisma.incident.create({
      data: {
        workspaceId: wsId,
        projectId,
        environmentId: envId,
        serviceId,
        ruleType: 'HIGH_SERVER_ERROR_RATE',
        title: 'High HTTP 5xx error rate: Orders API',
        description: 'Observed 45% 5xx with DB timeouts',
        severity: 'HIGH',
        status: 'OPEN',
        source: 'SYSTEM',
        triggerValue: 45,
        thresholdValue: 10,
      },
    });
    incidentId = incident.id;
  });

  afterAll(async () => {
    const wsIds = [wsId, otherWsId].filter(Boolean);
    if (wsIds.length > 0) {
      await db.prisma.incidentInvestigation.deleteMany({ where: { workspaceId: { in: wsIds } } });
      await db.prisma.incidentTimelineEvent.deleteMany({ where: { workspaceId: { in: wsIds } } });
      await db.prisma.incident.deleteMany({ where: { workspaceId: { in: wsIds } } });
      await db.prisma.logEntry.deleteMany({ where: { workspaceId: { in: wsIds } } });
      await db.prisma.monitoredService.deleteMany({ where: { workspaceId: { in: wsIds } } });
      await db.prisma.environment.deleteMany({ where: { workspaceId: { in: wsIds } } });
      await db.prisma.project.deleteMany({ where: { workspaceId: { in: wsIds } } });
      await db.prisma.auditLog.deleteMany({ where: { workspaceId: { in: wsIds } } });
      await db.prisma.workspaceMember.deleteMany({ where: { workspaceId: { in: wsIds } } });
      await db.prisma.workspace.deleteMany({ where: { id: { in: wsIds } } });
    }
    if (createdEmails.length > 0) {
      await db.prisma.user.deleteMany({ where: { email: { in: createdEmails } } });
    }
    await db.close();
  });

  it('deduplicates active jobs, redacts secrets, enforces RBAC/isolation, persists completion and failure', async () => {
    const enqueued: string[] = [];
    let shouldFail = false;

    const investigationService = createInvestigationService({
      prisma: db.prisma,
      auditService,
      retrieveKnowledge: async () => ({
        status: 'RETRIEVED',
        sources: [
          {
            id: 'K001',
            documentId: 'doc',
            versionId: 'version',
            chunkId: 'chunk',
            title: 'Pool diagnostics',
            heading: 'Check',
            text: 'Inspect pool metrics.',
          },
        ],
      }),
      enqueueJob: async (id) => {
        enqueued.push(id);
      },
      analyzeClient: async (packet, reqId) => {
        expect(packet).toMatchObject({
          knowledge: { status: 'RETRIEVED', sources: [{ id: 'K001' }] },
        });
        if (shouldFail) {
          const err = new Error('Ollama timed out');
          (err as { code?: string }).code = 'PROVIDER_TIMEOUT';
          throw err;
        }
        return {
          result: {
            summary: 'DB connection timeouts coincided with HTTP 5xx responses.',
            observed_facts: [{ statement: '5xx reached 45%.', evidence_ids: ['E001'] }],
            probable_causes: [],
            alternative_explanations: [],
            recommended_checks: [],
            missing_information: ['Pool saturation'],
            insufficient_evidence: false,
            limitations: [],
          },
          metadata: {
            requestId: reqId,
            provider: 'ollama',
            model: 'qwen3:4b',
            promptVersion: 'v1.0.0',
            evidenceContractVersion: 'v1.0.0',
            durationMs: 320,
            promptTokens: 250,
            outputTokens: 120,
            retries: 0,
          },
        };
      },
    });

    // 1. Admin creates investigation (QUEUED) & secret is redacted in snapshot
    const first = await investigationService.requestInvestigation(
      { workspaceId: wsId, projectId, environmentId: envId },
      incidentId,
      adminId,
    );
    expect(first.deduplicated).toBe(false);
    expect(first.investigation.status).toBe('QUEUED');
    expect(JSON.stringify(first.investigation.evidenceSnapshot)).not.toContain(
      'top-secret-jwt-value',
    );
    expect(enqueued).toHaveLength(1);

    // 2. Duplicate active request returns existing job without re-enqueueing
    const second = await investigationService.requestInvestigation(
      { workspaceId: wsId, projectId, environmentId: envId },
      incidentId,
      adminId,
    );
    expect(second.deduplicated).toBe(true);
    expect(second.investigation.id).toBe(first.investigation.id);
    expect(enqueued).toHaveLength(1);

    // 3. Viewer cannot see QUEUED investigations
    const viewerQueued = await investigationService.listInvestigations(
      { workspaceId: wsId, projectId, environmentId: envId },
      incidentId,
      true,
    );
    expect(viewerQueued).toHaveLength(0);

    // 4. Worker executes job -> COMPLETED
    const completed = await investigationService.executeInvestigation(first.investigation.id);
    expect(completed?.status).toBe('COMPLETED');
    expect(completed?.evidenceSnapshot).toMatchObject({
      knowledge: {
        status: 'RETRIEVED',
        sources: [{ id: 'K001', versionId: 'version', chunkId: 'chunk' }],
      },
    });
    expect(completed?.promptTokens).toBe(250);

    // 5. Viewer CAN read COMPLETED investigation
    const viewerCompleted = await investigationService.listInvestigations(
      { workspaceId: wsId, projectId, environmentId: envId },
      incidentId,
      true,
    );
    expect(viewerCompleted).toHaveLength(1);

    // 6. Cross-workspace scope is rejected with NotFoundError
    await expect(
      investigationService.listInvestigations(
        { workspaceId: otherWsId, projectId, environmentId: envId },
        incidentId,
        false,
      ),
    ).rejects.toThrow();

    // 7. Failed inference persists FAILED + errorCode cleanly
    shouldFail = true;
    const failedReq = await investigationService.requestInvestigation(
      { workspaceId: wsId, projectId, environmentId: envId },
      incidentId,
      adminId,
    );
    await expect(
      investigationService.executeInvestigation(failedReq.investigation.id, undefined, true),
    ).rejects.toThrow('Ollama timed out');
    expect(
      (
        await db.prisma.incidentInvestigation.findUniqueOrThrow({
          where: { id: failedReq.investigation.id },
        })
      ).status,
    ).toBe('QUEUED');
    const failed = await investigationService.executeInvestigation(failedReq.investigation.id);
    expect(failed?.status).toBe('FAILED');
    expect(failed?.errorCode).toBe('PROVIDER_TIMEOUT');
    const scope = { workspaceId: wsId, projectId, environmentId: envId };
    expect(
      (await investigationService.listHistory(scope, { limit: 50 }, false)).map(
        (row) => row.status,
      ),
    ).toEqual(['FAILED', 'COMPLETED']);
    expect(
      await investigationService.listHistory(scope, { status: 'FAILED', limit: 50 }, true),
    ).toEqual([]);
    expect(
      (await investigationService.listHistory(scope, { serviceId, limit: 50 }, true)).map(
        (row) => row.status,
      ),
    ).toEqual(['COMPLETED']);
    await expect(
      investigationService.listHistory({ ...scope, workspaceId: otherWsId }, { limit: 50 }, false),
    ).rejects.toThrow();

    // 8. Audit trail recorded
    const audits = await db.prisma.auditLog.findMany({
      where: { workspaceId: wsId, resourceType: 'INCIDENT_INVESTIGATION' },
    });
    expect(audits.length).toBeGreaterThanOrEqual(4);

    // Ensure unused imports don't warn
    void createApp;
    void createWorkspaceRouter;
    void request;
  });

  it('recovers a deferred submission and atomically claims only one concurrent execution', async () => {
    let executions = 0;
    const service = createInvestigationService({
      prisma: db.prisma,
      auditService,
      enqueueJob: async () => {
        throw new Error('Redis unavailable');
      },
      retrieveKnowledge: async () => {
        throw new Error('Embedding provider unavailable');
      },
      analyzeClient: async (packet) => {
        expect(packet).toMatchObject({ knowledge: { status: 'UNAVAILABLE', sources: [] } });
        executions++;
        throw Object.assign(new Error('Disabled'), { code: 'AI_DISABLED' });
      },
    });
    const scope = { workspaceId: wsId, projectId, environmentId: envId };
    const created = await service.requestInvestigation(scope, incidentId, adminId);
    expect(created.investigation.status).toBe('QUEUED');
    await db.prisma.incidentInvestigation.update({
      where: { id: created.investigation.id },
      data: { updatedAt: new Date(Date.now() - 20_000) },
    });
    const recovered: string[] = [];
    await service.recoverInvestigations({
      runningTimeoutMs: 60000,
      queuedTimeoutMs: 60000,
      ensureQueued: async (id) => {
        recovered.push(id);
      },
    });
    expect(recovered).toContain(created.investigation.id);
    await Promise.all([
      service.executeInvestigation(created.investigation.id, undefined, true),
      service.executeInvestigation(created.investigation.id, undefined, true),
    ]);
    expect(executions).toBe(1);
    const terminal = await db.prisma.incidentInvestigation.findUniqueOrThrow({
      where: { id: created.investigation.id },
    });
    expect(terminal.status).toBe('FAILED');
    expect(terminal.errorCode).toBe('AI_DISABLED');

    const stale = await service.requestInvestigation(scope, incidentId, adminId);
    await db.prisma.incidentInvestigation.update({
      where: { id: stale.investigation.id },
      data: {
        status: 'RUNNING',
        startedAt: new Date(Date.now() - 120_000),
        updatedAt: new Date(Date.now() - 120_000),
      },
    });
    await service.recoverInvestigations({
      runningTimeoutMs: 60_000,
      queuedTimeoutMs: 60_000,
      ensureQueued: async () => {},
    });
    const expired = await db.prisma.incidentInvestigation.findUniqueOrThrow({
      where: { id: stale.investigation.id },
    });
    expect(expired.status).toBe('FAILED');
    expect(expired.errorCode).toBe('STALE_JOB');
    expect((await service.executeInvestigation(stale.investigation.id))?.status).toBe('FAILED');
    expect(executions).toBe(1);
  });

  it('rejects malformed successful AI responses at the HTTP boundary', async () => {
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(
          JSON.stringify({ success: true, result: { summary: 'invalid' }, metadata: {} }),
        ),
    );
    try {
      const analyze = createDefaultAnalyzeClient({
        baseUrl: 'http://127.0.0.1:8100',
        internalApiKey: 'test-key',
      });
      await expect(analyze({ items: [{ id: 'E001' }] }, 'test-request')).rejects.toMatchObject({
        code: 'INVALID_MODEL_OUTPUT',
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('rejects fabricated documentary citations even when incident references are valid', async () => {
    const response = {
      success: true,
      result: {
        summary: 'Pool pressure',
        observed_facts: [{ statement: 'Trigger observed', evidence_ids: ['E001'] }],
        probable_causes: [],
        alternative_explanations: [],
        recommended_checks: [
          {
            action: 'Inspect pool',
            reason: 'Runbook guidance',
            priority: 'HIGH',
            evidence_ids: ['E001'],
            runbook_ids: ['K999'],
          },
        ],
        missing_information: [],
        insufficient_evidence: true,
        limitations: [],
      },
      metadata: {
        requestId: 'test',
        provider: 'ollama',
        model: 'qwen3:4b',
        promptVersion: 'v1.1.0',
        evidenceContractVersion: 'v1.0.0',
        durationMs: 100,
        promptTokens: null,
        outputTokens: null,
        retries: 0,
        evidenceCountUsed: 1,
        evidenceTruncated: false,
      },
    };
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(response)));
    try {
      const analyze = createDefaultAnalyzeClient({
        baseUrl: 'http://127.0.0.1:8100',
        internalApiKey: 'test-key',
      });
      const packet = {
        contractVersion: 'v1.0.0',
        items: [{ id: 'E001' }],
        knowledge: { status: 'RETRIEVED', sources: [{ id: 'K001' }] },
      };
      await expect(analyze(packet, 'test')).rejects.toMatchObject({
        code: 'INVALID_EVIDENCE_REFERENCE',
      });
      response.result.recommended_checks[0]!.runbook_ids = ['K001'];
      await expect(analyze(packet, 'test')).resolves.toMatchObject({
        result: { recommended_checks: [{ runbook_ids: ['K001'] }] },
      });
      await expect(
        analyze({ ...packet, knowledge: { status: 'NO_MATCH', sources: [] } }, 'test'),
      ).rejects.toMatchObject({ code: 'INVALID_EVIDENCE_REFERENCE' });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
