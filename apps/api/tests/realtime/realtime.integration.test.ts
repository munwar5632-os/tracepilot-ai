import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { Redis } from 'ioredis';
import pino from 'pino';
import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { MonitoringRealtimeEvent } from '@tracepilot/monitoring';
import { createAuthorizationService } from '../../src/authorization/authorization.service.js';
import { createDatabaseClient } from '../../src/config/database.js';
import { parseApiEnv } from '../../src/config/env.js';
import { createJwtService } from '../../src/lib/jwt.js';
import { createAuditRepository } from '../../src/modules/audit/audit.repository.js';
import { createAuditService } from '../../src/modules/audit/audit.service.js';
import { createSessionRepository } from '../../src/modules/sessions/session.repository.js';
import { createMonitoringEventPublisher } from '../../src/realtime/realtime.publisher.js';
import {
  attachMonitoringRealtimeServer,
  type MonitoringRealtimeServerHandle,
} from '../../src/realtime/realtime.server.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

function resolveTestDatabaseUrl(): string {
  const base = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
  if (!base) throw new Error('DATABASE_URL missing');
  const parsed = new URL(base);
  parsed.pathname = '/tracepilot_test';
  if (parsed.port !== '5434' || parsed.pathname !== '/tracepilot_test') {
    throw new Error(`Refusing unsafe test DB: ${parsed.port}${parsed.pathname}`);
  }
  return parsed.toString();
}

function connectClient(url: string, token: string): Promise<ClientSocket> {
  return new Promise((resolve, reject) => {
    const socket = ioClient(url, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false,
      timeout: 5000,
    });
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', (err) => {
      socket.disconnect();
      reject(err);
    });
  });
}

describe('Phase 4C Socket.IO Auth, Workspace Isolation, Redis Pub/Sub & Revocation', () => {
  const testDbUrl = resolveTestDatabaseUrl();
  const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6380';
  const jwtSecret = crypto.randomBytes(32).toString('hex');
  const channel = `tp:mon:events:test:${Date.now()}`;
  const logger = pino({ level: 'silent' });

  let db: ReturnType<typeof createDatabaseClient>;
  let redis: Redis;
  let jwtService: ReturnType<typeof createJwtService>;
  let httpServer: http.Server;
  let realtime: MonitoringRealtimeServerHandle;
  let publisher: ReturnType<typeof createMonitoringEventPublisher>;
  let baseUrl = '';
  const wsIds: string[] = [];
  const userIds: string[] = [];

  beforeAll(async () => {
    const env = parseApiEnv({
      NODE_ENV: 'test',
      DATABASE_URL: testDbUrl,
      REDIS_URL: redisUrl,
      JWT_ACCESS_SECRET: jwtSecret,
    });
    db = createDatabaseClient(env);
    redis = new Redis(redisUrl, { maxRetriesPerRequest: 2 });
    jwtService = createJwtService({
      secret: jwtSecret,
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
      ttlSeconds: 900,
    });
    const auditService = createAuditService(createAuditRepository());
    const sessionRepository = createSessionRepository({ prisma: db.prisma, auditService });
    const authorizationService = createAuthorizationService(db.prisma);

    httpServer = http.createServer();
    realtime = await attachMonitoringRealtimeServer({
      httpServer,
      allowedOrigins: ['http://127.0.0.1:5174'],
      redis,
      prisma: db.prisma,
      jwtService,
      sessionRepository,
      authorizationService,
      logger,
      channel,
      revalidateIntervalMs: 300,
    });
    publisher = createMonitoringEventPublisher(redis, logger, channel);

    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        const addr = httpServer.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    for (const wsId of wsIds) {
      await db.prisma.monitoredService.deleteMany({ where: { workspaceId: wsId } });
      await db.prisma.environment.deleteMany({ where: { workspaceId: wsId } });
      await db.prisma.project.deleteMany({ where: { workspaceId: wsId } });
      await db.prisma.workspaceMember.deleteMany({ where: { workspaceId: wsId } });
      await db.prisma.workspace.deleteMany({ where: { id: wsId } });
    }
    if (userIds.length > 0) {
      await db.prisma.session.deleteMany({ where: { userId: { in: userIds } } });
      await db.prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await realtime.close();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    await Promise.allSettled([db.close(), redis.quit()]);
  });

  async function seedUserAndScope(label: string) {
    const email = `rt-${label}-${crypto.randomBytes(3).toString('hex')}@tracepilot.test`;
    const user = await db.prisma.user.create({
      data: {
        fullName: `RT ${label}`,
        email,
        emailNormalized: email.toLowerCase(),
        passwordHash: 'not-used',
        emailVerifiedAt: new Date(),
      },
    });
    userIds.push(user.id);
    const session = await db.prisma.session.create({
      data: { userId: user.id, expiresAt: new Date(Date.now() + 86400_000) },
    });
    const signed = await jwtService.signAccessToken({ userId: user.id, sessionId: session.id });
    const ws = await db.prisma.workspace.create({
      data: {
        name: `RTWS ${label}`,
        slug: `rtws-${label}-${crypto.randomBytes(2).toString('hex')}`,
        createdById: user.id,
      },
    });
    wsIds.push(ws.id);
    await db.prisma.workspaceMember.create({
      data: { workspaceId: ws.id, userId: user.id, role: 'ADMIN' },
    });
    const proj = await db.prisma.project.create({
      data: { workspaceId: ws.id, name: 'RT Proj', slug: 'rt-proj', createdById: user.id },
    });
    const env = await db.prisma.environment.create({
      data: {
        workspaceId: ws.id,
        projectId: proj.id,
        name: 'Development',
        slug: 'development',
        type: 'DEVELOPMENT',
      },
    });
    return { user, session, token: signed.token, ws, proj, env };
  }

  it('rejects unauthenticated and invalid-token socket connections', async () => {
    await expect(connectClient(baseUrl, '')).rejects.toThrow('UNAUTHORIZED');
    await expect(connectClient(baseUrl, 'invalid-token-value-123456')).rejects.toThrow(
      'UNAUTHORIZED',
    );
  });

  it('enforces scoped subscriptions, isolates workspaces, and delivers Redis Pub/Sub events only to authorized rooms', async () => {
    const a = await seedUserAndScope('alpha');
    const b = await seedUserAndScope('beta');

    const sockA = await connectClient(baseUrl, a.token);
    const sockB = await connectClient(baseUrl, b.token);

    try {
      // A subscribes to own env -> allowed
      const subA = await sockA.emitWithAck('monitoring:subscribe', {
        workspaceId: a.ws.id,
        projectId: a.proj.id,
        environmentId: a.env.id,
      });
      expect(subA.ok).toBe(true);

      // B tries to subscribe to A's env -> FORBIDDEN
      const subBUnauthorized = await sockB.emitWithAck('monitoring:subscribe', {
        workspaceId: a.ws.id,
        projectId: a.proj.id,
        environmentId: a.env.id,
      });
      expect(subBUnauthorized.ok).toBe(false);
      expect(subBUnauthorized.error).toBe('FORBIDDEN');

      const receivedByA: MonitoringRealtimeEvent[] = [];
      const receivedByB: MonitoringRealtimeEvent[] = [];
      sockA.on('monitoring:event', (e: MonitoringRealtimeEvent) => receivedByA.push(e));
      sockB.on('monitoring:event', (e: MonitoringRealtimeEvent) => receivedByB.push(e));

      await publisher.publish({
        type: 'health.check.completed',
        workspaceId: a.ws.id,
        projectId: a.proj.id,
        environmentId: a.env.id,
        serviceId: crypto.randomUUID(),
        payload: { outcome: 'SUCCESS', latencyMs: 12, httpStatusCode: 200 },
      });

      await new Promise((r) => setTimeout(r, 250));
      expect(receivedByA).toHaveLength(1);
      expect(receivedByA[0]!.payload.outcome).toBe('SUCCESS');
      expect(receivedByB).toHaveLength(0);
    } finally {
      sockA.disconnect();
      sockB.disconnect();
    }
  });

  it('delivers investigation invalidations only to authorized roles and excludes pending status from viewers', async () => {
    const admin = await seedUserAndScope('inv-admin');
    const viewer = await seedUserAndScope('inv-viewer');
    const outsider = await seedUserAndScope('inv-outsider');
    const scope = {
      workspaceId: admin.ws.id,
      projectId: admin.proj.id,
      environmentId: admin.env.id,
    };
    await db.prisma.workspaceMember.create({
      data: { workspaceId: admin.ws.id, userId: viewer.user.id, role: 'VIEWER' },
    });
    const sockets = await Promise.all(
      [admin, viewer, outsider].map((user) => connectClient(baseUrl, user.token)),
    );
    const received = sockets.map(() => [] as unknown[]);
    try {
      for (const [i, socket] of sockets.entries()) {
        const ack = await socket.emitWithAck('incidents:subscribe', scope);
        expect(ack.ok).toBe(i !== 2);
        socket.on('investigations:event', (event) => received[i]!.push(event));
      }
      const publish = (status: string) =>
        redis.publish(
          'tracepilot:incidents:events',
          JSON.stringify({
            ...scope,
            incidentId: crypto.randomUUID(),
            type: 'INVESTIGATION_UPDATED',
            status,
          }),
        );
      await publish('RUNNING');
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(received.map((items) => items.length)).toEqual([1, 0, 0]);
      await publish('COMPLETED');
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(received.map((items) => items.length)).toEqual([2, 1, 0]);
      expect(received[1]![0]).toEqual(scope);
      await db.prisma.workspaceMember.deleteMany({
        where: { workspaceId: admin.ws.id, userId: viewer.user.id },
      });
      await publish('COMPLETED');
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(received.map((items) => items.length)).toEqual([3, 1, 0]);
    } finally {
      sockets.forEach((socket) => socket.disconnect());
    }
  });

  it('disconnects socket promptly when session is revoked', async () => {
    const u = await seedUserAndScope('revoke');
    const sock = await connectClient(baseUrl, u.token);

    const revokedReason = new Promise<string>((resolve) => {
      sock.once('monitoring:revoked', (payload: { reason: string }) => resolve(payload.reason));
    });

    await db.prisma.session.update({
      where: { id: u.session.id },
      data: { revokedAt: new Date(), revocationReason: 'test_revoke' },
    });

    const reason = await revokedReason;
    expect(reason).toBe('SESSION_REVOKED');
    sock.disconnect();
  });
});
