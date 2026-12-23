import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';
import pino from 'pino';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

import { createDatabaseClient } from '../../src/config/database.js';
import { createAuditRepository } from '../../src/modules/audit/audit.repository.js';
import { createAuditService } from '../../src/modules/audit/audit.service.js';
import { createNotificationService } from '../../src/modules/notifications/notification.service.js';

const rawTestUrl = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || '';
if (!rawTestUrl) throw new Error('DATABASE_URL or TEST_DATABASE_URL is required');
const parsed = new URL(rawTestUrl);
parsed.pathname = '/tracepilot_test';
if (parsed.port !== '5434' || parsed.pathname !== '/tracepilot_test') {
  throw new Error(`Refusing unsafe test DB target: ${parsed.port}${parsed.pathname}`);
}

describe('Phase 13 Notifications & Preferences Integration (Real PG)', () => {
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

  let userAId = '';
  let userBId = '';
  let wsId = '';

  beforeAll(async () => {
    const userA = await db.prisma.user.create({
      data: {
        email: `notif-a-${stamp}@example.com`,
        emailNormalized: `notif-a-${stamp}@example.com`,
        fullName: 'Notif User A',
        passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$fakehash$fakehash',
        emailVerifiedAt: new Date(),
      },
    });
    userAId = userA.id;

    const userB = await db.prisma.user.create({
      data: {
        email: `notif-b-${stamp}@example.com`,
        emailNormalized: `notif-b-${stamp}@example.com`,
        fullName: 'Notif User B',
        passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$fakehash$fakehash',
        emailVerifiedAt: new Date(),
      },
    });
    userBId = userB.id;

    const ws = await db.prisma.workspace.create({
      data: { name: 'Notif WS', slug: `notif-ws-${stamp}`, createdById: userAId },
    });
    wsId = ws.id;

    await db.prisma.workspaceMember.createMany({
      data: [
        { workspaceId: wsId, userId: userAId, role: 'ADMIN' },
        { workspaceId: wsId, userId: userBId, role: 'VIEWER' },
      ],
    });
  });

  afterAll(async () => {
    try {
      if (wsId) {
        await db.prisma.auditLog.deleteMany({ where: { workspaceId: wsId } });
        await db.prisma.notification.deleteMany({ where: { workspaceId: wsId } });
        await db.prisma.workspaceMember.deleteMany({ where: { workspaceId: wsId } });
        await db.prisma.workspace.deleteMany({ where: { id: wsId } });
      }
      const userIds = [userAId, userBId].filter(Boolean);
      if (userIds.length > 0) {
        await db.prisma.emailDelivery.deleteMany({ where: { userId: { in: userIds } } });
        await db.prisma.userNotificationPreference.deleteMany({
          where: { userId: { in: userIds } },
        });
        await db.prisma.user.deleteMany({ where: { id: { in: userIds } } });
      }
    } finally {
      await db.close();
    }
  });

  it('fans out notifications, deduplicates repeats, queues email, and enforces ownership', async () => {
    const enqueue = vi.fn().mockResolvedValue(undefined);
    const service = createNotificationService({
      prisma: db.prisma,
      auditService,
      emailQueueProducer: { enqueue, close: async () => undefined },
    });

    // User B sets minSeverity = CRITICAL and disables email
    await service.updatePreferences(
      userBId,
      { minSeverity: 'CRITICAL', emailEnabled: false },
      wsId,
    );

    // HIGH incident notifies A (in-app + email) and skips B (minSeverity=CRITICAL)
    const first = await service.notify({
      workspaceId: wsId,
      type: 'INCIDENT_CREATED',
      severity: 'HIGH',
      title: 'Orders API Down',
      message: 'Service failed health check with password=supersecret.',
      linkUrl: '/incidents',
      resourceType: 'INCIDENT',
      resourceId: 'inc-1',
      dedupeKey: `inc-1-created-${stamp}`,
    });
    expect(first.created).toBe(1);
    expect(first.emailed).toBe(1);
    expect(enqueue).toHaveBeenCalledTimes(1);

    // Duplicate dedupeKey must NOT create another row or queue another email
    const dup = await service.notify({
      workspaceId: wsId,
      type: 'INCIDENT_CREATED',
      severity: 'HIGH',
      title: 'Orders API Down',
      message: 'Duplicate event',
      linkUrl: '/incidents',
      resourceType: 'INCIDENT',
      resourceId: 'inc-1',
      dedupeKey: `inc-1-created-${stamp}`,
    });
    expect(dup.created).toBe(0);
    expect(dup.emailed).toBe(0);
    expect(enqueue).toHaveBeenCalledTimes(1);

    const listA = await service.listForUser(userAId, { limit: 10, offset: 0 });
    expect(listA.unreadCount).toBe(1);
    expect(listA.items[0]?.message).not.toContain('supersecret');
    expect(listA.items[0]?.message).toContain('[REDACTED]');

    // Ownership isolation: User B cannot mark User A's notification read
    const notifAId = listA.items[0]!.id;
    await expect(service.markRead(userBId, notifAId)).rejects.toThrow();

    // User A marks read
    await service.markRead(userAId, notifAId);
    const afterRead = await service.listForUser(userAId, { limit: 10, offset: 0 });
    expect(afterRead.unreadCount).toBe(0);

    // CRITICAL incident notifies both A and B, but emails only A (B has emailEnabled=false)
    const crit = await service.notify({
      workspaceId: wsId,
      type: 'INCIDENT_SEVERITY_CHANGED',
      severity: 'CRITICAL',
      title: 'Critical DB Outage',
      message: 'Escalated to CRITICAL',
      resourceType: 'INCIDENT',
      resourceId: 'inc-1',
      dedupeKey: `inc-1-crit-${stamp}`,
    });
    expect(crit.created).toBe(2);
    expect(crit.emailed).toBe(1);
  });
});
