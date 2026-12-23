import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';
import pino from 'pino';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

import { createDatabaseClient } from '../../src/config/database.js';
import { createAuditRepository } from '../../src/modules/audit/audit.repository.js';
import { createAuditService } from '../../src/modules/audit/audit.service.js';
import {
  assistantClientError,
  createAssistantService,
} from '../../src/modules/assistant/assistant.service.js';

const rawTestUrl = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || '';
if (!rawTestUrl) throw new Error('DATABASE_URL or TEST_DATABASE_URL is required');
const parsed = new URL(rawTestUrl);
parsed.pathname = '/tracepilot_test';
if (parsed.port !== '5434' || parsed.pathname !== '/tracepilot_test') {
  throw new Error(`Refusing unsafe test DB target: ${parsed.port}${parsed.pathname}`);
}

describe('Phase 12 Assistant Conversations Service Integration (Real PG)', () => {
  const db = createDatabaseClient(
    {
      DATABASE_URL: parsed.toString(),
      DATABASE_POOL_MAX: 4,
      DATABASE_POOL_IDLE_TIMEOUT_MS: 5000,
    },
    pino({ level: 'silent' }),
  );
  const auditService = createAuditService(createAuditRepository(db.prisma));
  const stamp = `${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;

  let userId = '';
  let wsAId = '';
  let projAId = '';
  let envAId = '';
  let wsBId = '';
  let projBId = '';
  let envBId = '';

  beforeAll(async () => {
    const user = await db.prisma.user.create({
      data: {
        email: `assistant-${stamp}@example.com`,
        emailNormalized: `assistant-${stamp}@example.com`,
        fullName: 'Assistant Tester',
        passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$fakehash$fakehash',
        emailVerifiedAt: new Date(),
      },
    });
    userId = user.id;

    const wsA = await db.prisma.workspace.create({
      data: { name: 'Asst WS A', slug: `asst-ws-a-${stamp}`, createdById: userId },
    });
    wsAId = wsA.id;
    const projA = await db.prisma.project.create({
      data: { workspaceId: wsAId, name: 'Proj A', slug: `asst-pa-${stamp}`, createdById: userId },
    });
    projAId = projA.id;
    const envA = await db.prisma.environment.create({
      data: { workspaceId: wsAId, projectId: projAId, name: 'Production', slug: 'production' },
    });
    envAId = envA.id;

    const wsB = await db.prisma.workspace.create({
      data: { name: 'Asst WS B', slug: `asst-ws-b-${stamp}`, createdById: userId },
    });
    wsBId = wsB.id;
    const projB = await db.prisma.project.create({
      data: { workspaceId: wsBId, name: 'Proj B', slug: `asst-pb-${stamp}`, createdById: userId },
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
        await db.prisma.assistantConversation.deleteMany({
          where: { workspaceId: { in: wsIds } },
        });
        await db.prisma.environment.deleteMany({ where: { workspaceId: { in: wsIds } } });
        await db.prisma.project.deleteMany({ where: { workspaceId: { in: wsIds } } });
        await db.prisma.workspace.deleteMany({ where: { id: { in: wsIds } } });
      }
      if (userId) await db.prisma.user.deleteMany({ where: { id: userId } });
    } finally {
      await db.close();
    }
  });

  it('persists conversation lifecycle, messages, follow-up history, and enforces workspace isolation', async () => {
    const chatClient = vi.fn().mockResolvedValue({
      success: true,
      answer: '**Observed Facts**\nOrders API is healthy.',
      intent: 'SERVICE_HEALTH',
      insufficientEvidence: false,
      citations: [{ id: 'S001', type: 'SERVICE', label: 'Orders API (HEALTHY)' }],
      toolSummaries: [{ tool: 'list_services', status: 'OK', durationMs: 12, resultChars: 120 }],
      followUpSuggestions: ['Show recent errors'],
      metadata: {
        requestId: 'req-1',
        provider: 'ollama',
        model: 'qwen3:4b',
        workflowVersion: 'lg-chat-v1.0.0',
        durationMs: 150,
        promptTokens: 80,
        outputTokens: 40,
        retries: 0,
      },
    });
    const service = createAssistantService({ prisma: db.prisma, auditService, chatClient });
    const scopeA = { workspaceId: wsAId, projectId: projAId, environmentId: envAId };
    const scopeB = { workspaceId: wsBId, projectId: projBId, environmentId: envBId };

    const conv = await service.createConversation(scopeA, userId, {});
    const turn1 = await service.sendMessage(scopeA, conv.id, userId, 'Why is Orders API healthy?');
    expect(turn1.assistantMessage.status).toBe('COMPLETED');
    expect(chatClient).toHaveBeenCalledTimes(1);

    const turn2 = await service.sendMessage(scopeA, conv.id, userId, 'Any errors?');
    expect(turn2.assistantMessage.status).toBe('COMPLETED');
    expect(chatClient.mock.calls[1]?.[0].history.length).toBeGreaterThanOrEqual(2);

    // Cross-workspace read/rename/archive MUST fail with NotFoundError
    await expect(service.getConversation(scopeB, conv.id)).rejects.toThrow();
    await expect(service.renameConversation(scopeB, conv.id, 'Hack')).rejects.toThrow();
    await expect(service.archiveConversation(scopeB, conv.id, userId)).rejects.toThrow();

    await service.renameConversation(scopeA, conv.id, 'Orders Health Check');
    const fetched = await service.getConversation(scopeA, conv.id);
    expect(fetched.title).toBe('Orders Health Check');
    expect(fetched.messages).toHaveLength(4);

    await service.archiveConversation(scopeA, conv.id, userId);
    const activeList = await service.listConversations(scopeA, { limit: 10 });
    expect(activeList.find((c) => c.id === conv.id)).toBeUndefined();
  });

  it('persists FAILED message and audit record when AI service is unavailable', async () => {
    const failingClient = vi
      .fn()
      .mockRejectedValue(assistantClientError('PROVIDER_UNAVAILABLE', 'Ollama offline'));
    const service = createAssistantService({
      prisma: db.prisma,
      auditService,
      chatClient: failingClient,
    });
    const scopeA = { workspaceId: wsAId, projectId: projAId, environmentId: envAId };
    const conv = await service.createConversation(scopeA, userId, { title: 'Outage test' });
    const res = await service.sendMessage(scopeA, conv.id, userId, 'Status?');
    expect(res.assistantMessage.status).toBe('FAILED');
    expect(res.assistantMessage.errorCode).toBe('PROVIDER_UNAVAILABLE');

    const failAudit = await db.prisma.auditLog.findFirst({
      where: { workspaceId: wsAId, action: 'ASSISTANT_MESSAGE_FAILED', resourceId: conv.id },
    });
    expect(failAudit).not.toBeNull();
  });
});
