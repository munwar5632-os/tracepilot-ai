import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';
import pino from 'pino';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

import { createApp } from '../../src/app.js';
import { createDatabaseClient } from '../../src/config/database.js';
import { createAuditRepository } from '../../src/modules/audit/audit.repository.js';
import { createAuditService } from '../../src/modules/audit/audit.service.js';
import { createHealthCheckRepository } from '../../src/modules/health-checks/health-check.repository.js';
import { createIncidentService } from '../../src/modules/incidents/incident.service.js';
import { createInvestigationService } from '../../src/modules/investigations/investigation.service.js';
import { createKnowledgeService } from '../../src/modules/knowledge/knowledge.service.js';
import { createLogRepository } from '../../src/modules/logs/log.repository.js';
import { createMcpRouter } from '../../src/modules/mcp/mcp.routes.js';
import { createMcpService } from '../../src/modules/mcp/mcp.service.js';
import { createMetricsRepository } from '../../src/modules/metrics/metrics.repository.js';
import { createServiceRepository } from '../../src/modules/services/service.repository.js';

const rawTestUrl = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || '';
if (!rawTestUrl) throw new Error('DATABASE_URL or TEST_DATABASE_URL is required');
const parsed = new URL(rawTestUrl);
parsed.pathname = '/tracepilot_test';
if (parsed.port !== '5434' || parsed.pathname !== '/tracepilot_test') {
  throw new Error(`Refusing unsafe test DB target: ${parsed.port}${parsed.pathname}`);
}

describe('Phase 11 Internal Read-Only MCP Gateway Integration (Real PG)', () => {
  const internalToken = crypto.randomBytes(24).toString('hex');
  const db = createDatabaseClient(
    {
      DATABASE_URL: parsed.toString(),
      DATABASE_POOL_MAX: 4,
      DATABASE_POOL_IDLE_TIMEOUT_MS: 5000,
    },
    pino({ level: 'silent' }),
  );
  const auditService = createAuditService(createAuditRepository(db.prisma));
  const knowledgeService = createKnowledgeService({
    prisma: db.prisma,
    auditService,
    url: 'http://127.0.0.1:9',
    token: internalToken,
    enqueue: async () => undefined,
    timeoutMs: 2000,
  });
  const incidentService = createIncidentService({ prisma: db.prisma, auditService });
  const investigationService = createInvestigationService({ prisma: db.prisma, auditService });
  const mcpService = createMcpService({
    prisma: db.prisma,
    auditService,
    serviceRepository: createServiceRepository(),
    healthCheckRepository: createHealthCheckRepository(),
    logRepository: createLogRepository(db.prisma),
    metricsRepository: createMetricsRepository(db.prisma),
    incidentService,
    investigationService,
    knowledgeService,
    knowledgeMinSimilarity: 0.35,
  });

  const app = createApp({
    env: { NODE_ENV: 'test', corsOriginsList: [], REQUEST_BODY_LIMIT: '1mb' },
    logger: pino({ level: 'silent' }),
    healthProviders: {
      checkDatabase: async () => ({ status: 'up', required: true, latencyMs: 1 }),
      checkRedis: async () => ({ status: 'up', required: true, latencyMs: 1 }),
      checkAiService: async () => ({ status: 'up', required: false, latencyMs: 1 }),
    },
    mcpRouter: createMcpRouter({ mcpService, internalApiKey: internalToken }),
  });

  const stamp = `${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  let userAId = '';
  let wsAId = '';
  let projAId = '';
  let envAId = '';
  let serviceAId = '';
  let incidentAId = '';

  let wsBId = '';
  let projBId = '';
  let envBId = '';

  beforeAll(async () => {
    const userA = await db.prisma.user.create({
      data: {
        email: `mcp-a-${stamp}@example.com`,
        emailNormalized: `mcp-a-${stamp}@example.com`,
        fullName: 'MCP Tester A',
        passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$fakehash$fakehash',
        emailVerifiedAt: new Date(),
      },
    });
    userAId = userA.id;

    const wsA = await db.prisma.workspace.create({
      data: { name: 'MCP WS A', slug: `mcp-ws-a-${stamp}`, createdById: userAId },
    });
    wsAId = wsA.id;
    const projA = await db.prisma.project.create({
      data: { workspaceId: wsAId, name: 'Proj A', slug: `proj-a-${stamp}`, createdById: userAId },
    });
    projAId = projA.id;
    const envA = await db.prisma.environment.create({
      data: { workspaceId: wsAId, projectId: projAId, name: 'Production', slug: 'production' },
    });
    envAId = envA.id;

    const svcA = await db.prisma.monitoredService.create({
      data: {
        workspaceId: wsAId,
        projectId: projAId,
        environmentId: envAId,
        name: 'Orders API',
        slug: `orders-api-${stamp}`,
        serviceType: 'HTTP_API',
        targetUrl: 'http://127.0.0.1:4200/health',
        expectedStatusCode: 200,
        timeoutMs: 3000,
        checkIntervalSeconds: 30,
        createdById: userAId,
      },
    });
    serviceAId = svcA.id;

    await db.prisma.logEntry.create({
      data: {
        workspaceId: wsAId,
        projectId: projAId,
        environmentId: envAId,
        serviceId: serviceAId,
        eventId: `evt-${stamp}`,
        level: 'ERROR',
        message: 'DB failure Bearer secret-jwt-value password=supersecret',
        source: 'db-pool',
        timestamp: new Date(),
        metadata: { apiKey: 'raw-key-should-redact', safe: 'ok' },
      },
    });

    const incA = await db.prisma.incident.create({
      data: {
        workspaceId: wsAId,
        projectId: projAId,
        environmentId: envAId,
        serviceId: serviceAId,
        title: 'Orders DB Timeout',
        description: 'Timeout acquiring connection',
        status: 'OPEN',
        severity: 'HIGH',
        source: 'SYSTEM',
        openedAt: new Date(),
      },
    });
    incidentAId = incA.id;

    const wsB = await db.prisma.workspace.create({
      data: { name: 'MCP WS B', slug: `mcp-ws-b-${stamp}`, createdById: userAId },
    });
    wsBId = wsB.id;
    const projB = await db.prisma.project.create({
      data: { workspaceId: wsBId, name: 'Proj B', slug: `proj-b-${stamp}`, createdById: userAId },
    });
    projBId = projB.id;
    const envB = await db.prisma.environment.create({
      data: { workspaceId: wsBId, projectId: projBId, name: 'Production', slug: 'production' },
    });
    envBId = envB.id;
  });

  afterAll(async () => {
    const wsIds = [wsAId, wsBId].filter(Boolean);
    try {
      if (wsIds.length > 0) {
        await db.prisma.auditLog.deleteMany({ where: { workspaceId: { in: wsIds } } });
        await db.prisma.incident.deleteMany({ where: { workspaceId: { in: wsIds } } });
        await db.prisma.logEntry.deleteMany({ where: { workspaceId: { in: wsIds } } });
        await db.prisma.monitoredService.deleteMany({ where: { workspaceId: { in: wsIds } } });
        await db.prisma.environment.deleteMany({ where: { workspaceId: { in: wsIds } } });
        await db.prisma.project.deleteMany({ where: { workspaceId: { in: wsIds } } });
        await db.prisma.workspace.deleteMany({ where: { id: { in: wsIds } } });
      }
      if (userAId) {
        await db.prisma.user.deleteMany({ where: { id: userAId } });
      }
    } finally {
      await db.close();
    }
  });

  const headersFor = (ws: string, proj: string, env: string, rid = `req-${stamp}`) => ({
    'X-Internal-Service-Token': internalToken,
    'X-Workspace-Id': ws,
    'X-Project-Id': proj,
    'X-Environment-Id': env,
    'X-Request-Id': rid,
  });

  it('rejects missing or invalid internal token and missing scope headers', async () => {
    const noToken = await request(app).post('/api/v1/internal/mcp/tools/list_services').send({});
    expect(noToken.status).toBe(401);

    const badScope = await request(app)
      .post('/api/v1/internal/mcp/tools/list_services')
      .set('X-Internal-Service-Token', internalToken)
      .send({});
    expect(badScope.status).toBe(400);
  });

  it('executes authorized tools, redacts secrets, and persists audit entries', async () => {
    const servicesRes = await request(app)
      .post('/api/v1/internal/mcp/tools/list_services')
      .set(headersFor(wsAId, projAId, envAId, `req-svc-${stamp}`))
      .send({ limit: 10 });
    expect(servicesRes.status).toBe(200);
    expect(servicesRes.body.data.services).toHaveLength(1);
    expect(servicesRes.body.data.services[0].id).toBe(serviceAId);

    const logsRes = await request(app)
      .post('/api/v1/internal/mcp/tools/search_logs')
      .set(headersFor(wsAId, projAId, envAId, `req-logs-${stamp}`))
      .send({ levels: ['ERROR'], limit: 10 });
    expect(logsRes.status).toBe(200);
    const logsJson = JSON.stringify(logsRes.body.data);
    expect(logsJson).not.toContain('secret-jwt-value');
    expect(logsJson).not.toContain('supersecret');
    expect(logsJson).not.toContain('raw-key-should-redact');
    expect(logsJson).toContain('[REDACTED]');

    const incRes = await request(app)
      .post('/api/v1/internal/mcp/tools/get_incident_details')
      .set(headersFor(wsAId, projAId, envAId, `req-inc-${stamp}`))
      .send({ incidentId: incidentAId });
    expect(incRes.status).toBe(200);
    expect(incRes.body.data.incident.id).toBe(incidentAId);

    const invRes = await request(app)
      .post('/api/v1/internal/mcp/tools/list_previous_investigations')
      .set(headersFor(wsAId, projAId, envAId, `req-inv-${stamp}`))
      .send({ incidentId: incidentAId, limit: 5 });
    expect(invRes.status).toBe(200);
    expect(invRes.body.data.count).toBe(0);

    const audits = await db.prisma.auditLog.findMany({
      where: { workspaceId: wsAId, action: 'MCP_TOOL_EXECUTED' },
    });
    expect(audits.length).toBeGreaterThanOrEqual(4);
  });

  it('denies cross-workspace access and invalid arguments', async () => {
    const crossIncident = await request(app)
      .post('/api/v1/internal/mcp/tools/get_incident_details')
      .set(headersFor(wsBId, projBId, envBId, `req-cross-${stamp}`))
      .send({ incidentId: incidentAId });
    expect(crossIncident.status).toBe(404);

    const deniedAudit = await db.prisma.auditLog.findFirst({
      where: { workspaceId: wsBId, action: 'MCP_TOOL_DENIED' },
    });
    expect(deniedAudit).not.toBeNull();

    const extraArg = await request(app)
      .post('/api/v1/internal/mcp/tools/list_services')
      .set(headersFor(wsAId, projAId, envAId))
      .send({ workspaceId: wsBId, limit: 5 });
    expect(extraArg.status).toBe(400);
  });
});
