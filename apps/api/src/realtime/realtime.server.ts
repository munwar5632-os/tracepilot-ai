import type http from 'node:http';
import {
  buildEnvironmentRoom,
  buildIncidentEnvironmentRoom,
  buildLogEnvironmentRoom,
  buildLogServiceRoom,
  buildMetricEnvironmentRoom,
  buildMetricServiceRoom,
  buildServiceRoom,
  INCIDENT_EVENTS_CHANNEL,
  LOG_EVENTS_CHANNEL,
  METRIC_EVENTS_CHANNEL,
  MONITORING_EVENTS_CHANNEL,
  type IncidentRealtimeEvent,
  type LogRealtimeEvent,
  type MetricRealtimeEvent,
  type MonitoringRealtimeEvent,
} from '@tracepilot/monitoring';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import { z } from 'zod';
import type { AuthorizationService } from '../authorization/authorization.service.js';
import { PERMISSIONS } from '../authorization/permissions.js';
import type { JwtService } from '../lib/jwt.js';
import type { PrismaClient } from '../lib/prisma.js';
import type { SessionRepository } from '../modules/sessions/session.repository.js';

const subscribePayloadSchema = z.object({
  workspaceId: z.string().uuid(),
  projectId: z.string().uuid(),
  environmentId: z.string().uuid(),
  serviceId: z.string().uuid().optional(),
});

const refreshPayloadSchema = z.object({
  token: z.string().min(16),
});

interface SubscribedScope {
  workspaceId: string;
  projectId: string;
  environmentId: string;
  serviceId?: string;
  kind?: 'monitoring' | 'logs' | 'metrics' | 'incidents';
}

interface SocketAuthData {
  userId: string;
  sessionId: string;
  tokenExpMs: number;
  subscriptions: Map<string, SubscribedScope>;
}

export interface MonitoringRealtimeServerOptions {
  httpServer: http.Server;
  allowedOrigins: string[];
  redis: Redis;
  prisma: PrismaClient;
  jwtService: JwtService;
  sessionRepository: SessionRepository;
  authorizationService: AuthorizationService;
  logger: Logger;
  channel?: string;
  revalidateIntervalMs?: number;
}

export interface MonitoringRealtimeServerHandle {
  io: SocketIOServer;
  close: () => Promise<void>;
}

export async function attachMonitoringRealtimeServer(
  options: MonitoringRealtimeServerOptions,
): Promise<MonitoringRealtimeServerHandle> {
  const {
    httpServer,
    allowedOrigins,
    redis,
    prisma,
    jwtService,
    sessionRepository,
    authorizationService,
    logger,
    channel = MONITORING_EVENTS_CHANNEL,
    revalidateIntervalMs = 30_000,
  } = options;

  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (allowedOrigins.includes(origin)) return callback(null, true);
        return callback(new Error('Origin not allowed'));
      },
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  // Handshake auth: accepts ONLY socket.handshake.auth.token (never URL query strings).
  io.use(async (socket, next) => {
    try {
      const authObj = socket.handshake.auth as Record<string, unknown> | undefined;
      const rawToken = typeof authObj?.token === 'string' ? authObj.token.trim() : '';
      if (!rawToken || rawToken.length < 16) {
        return next(new Error('UNAUTHORIZED'));
      }

      const claims = await jwtService.verifyAccessToken(rawToken);
      const session = await sessionRepository.findSessionWithUser(claims.sid);
      const now = new Date();
      if (
        !session ||
        session.userId !== claims.sub ||
        session.revokedAt !== null ||
        session.expiresAt <= now ||
        session.user.status !== 'ACTIVE'
      ) {
        return next(new Error('UNAUTHORIZED'));
      }
      if (session.user.emailVerifiedAt === null) {
        return next(new Error('EMAIL_NOT_VERIFIED'));
      }

      const data: SocketAuthData = {
        userId: session.user.id,
        sessionId: session.id,
        tokenExpMs: claims.exp * 1000,
        subscriptions: new Map(),
      };
      socket.data.auth = data;
      next();
    } catch {
      next(new Error('UNAUTHORIZED'));
    }
  });

  async function validateScopeAccess(
    userId: string,
    scope: SubscribedScope,
    permission: (typeof PERMISSIONS)[keyof typeof PERMISSIONS] = PERMISSIONS.SERVICE_READ,
  ): Promise<boolean> {
    try {
      const access = await authorizationService.resolveWorkspaceAccess(userId, scope.workspaceId);
      authorizationService.assertPermission(access.role, permission);
      const env = await prisma.environment.findFirst({
        where: {
          id: scope.environmentId,
          projectId: scope.projectId,
          workspaceId: scope.workspaceId,
          workspace: { archivedAt: null },
          project: { archivedAt: null },
        },
        select: { id: true },
      });
      if (!env) return false;
      if (scope.serviceId) {
        const svc = await prisma.monitoredService.findFirst({
          where: {
            id: scope.serviceId,
            environmentId: scope.environmentId,
            projectId: scope.projectId,
            workspaceId: scope.workspaceId,
            archivedAt: null,
          },
          select: { id: true },
        });
        if (!svc) return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  function computeRoom(scope: SubscribedScope): string {
    if (scope.kind === 'logs') {
      return scope.serviceId
        ? buildLogServiceRoom(
            scope.workspaceId,
            scope.projectId,
            scope.environmentId,
            scope.serviceId,
          )
        : buildLogEnvironmentRoom(scope.workspaceId, scope.projectId, scope.environmentId);
    }
    if (scope.kind === 'incidents') {
      return buildIncidentEnvironmentRoom(scope.workspaceId, scope.projectId, scope.environmentId);
    }
    if (scope.kind === 'metrics') {
      return scope.serviceId
        ? buildMetricServiceRoom(
            scope.workspaceId,
            scope.projectId,
            scope.environmentId,
            scope.serviceId,
          )
        : buildMetricEnvironmentRoom(scope.workspaceId, scope.projectId, scope.environmentId);
    }
    return scope.serviceId
      ? buildServiceRoom(scope.workspaceId, scope.projectId, scope.environmentId, scope.serviceId)
      : buildEnvironmentRoom(scope.workspaceId, scope.projectId, scope.environmentId);
  }

  io.on('connection', (socket: Socket) => {
    const getAuth = () => socket.data.auth as SocketAuthData | undefined;

    socket.on(
      'monitoring:subscribe',
      async (
        rawPayload: unknown,
        ack?: (res: { ok: boolean; room?: string; error?: string }) => void,
      ) => {
        const auth = getAuth();
        if (!auth || Date.now() >= auth.tokenExpMs) {
          ack?.({ ok: false, error: 'UNAUTHORIZED' });
          socket.emit('monitoring:revoked', { reason: 'TOKEN_EXPIRED' });
          socket.disconnect(true);
          return;
        }
        const parsed = subscribePayloadSchema.safeParse(rawPayload);
        if (!parsed.success) {
          ack?.({ ok: false, error: 'INVALID_SCOPE' });
          return;
        }
        const allowed = await validateScopeAccess(auth.userId, parsed.data);
        if (!allowed) {
          ack?.({ ok: false, error: 'FORBIDDEN' });
          return;
        }
        const room = computeRoom(parsed.data);
        await socket.join(room);
        auth.subscriptions.set(room, parsed.data);
        ack?.({ ok: true, room });
      },
    );

    socket.on('monitoring:unsubscribe', async (rawPayload: unknown) => {
      const auth = getAuth();
      if (!auth) return;
      const parsed = subscribePayloadSchema.safeParse(rawPayload);
      if (!parsed.success) return;
      const room = computeRoom({ ...parsed.data, kind: 'monitoring' });
      auth.subscriptions.delete(room);
      await socket.leave(room);
    });

    socket.on(
      'logs:subscribe',
      async (
        rawPayload: unknown,
        ack?: (res: { ok: boolean; room?: string; error?: string }) => void,
      ) => {
        const auth = getAuth();
        if (!auth || Date.now() >= auth.tokenExpMs) {
          ack?.({ ok: false, error: 'UNAUTHORIZED' });
          socket.emit('monitoring:revoked', { reason: 'TOKEN_EXPIRED' });
          socket.disconnect(true);
          return;
        }
        const parsed = subscribePayloadSchema.safeParse(rawPayload);
        if (!parsed.success) {
          ack?.({ ok: false, error: 'INVALID_SCOPE' });
          return;
        }
        const scope: SubscribedScope = { ...parsed.data, kind: 'logs' };
        const allowed = await validateScopeAccess(auth.userId, scope, PERMISSIONS.LOG_READ);
        if (!allowed) {
          ack?.({ ok: false, error: 'FORBIDDEN' });
          return;
        }
        const room = computeRoom(scope);
        await socket.join(room);
        auth.subscriptions.set(room, scope);
        ack?.({ ok: true, room });
      },
    );

    socket.on('logs:unsubscribe', async (rawPayload: unknown) => {
      const auth = getAuth();
      if (!auth) return;
      const parsed = subscribePayloadSchema.safeParse(rawPayload);
      if (!parsed.success) return;
      const room = computeRoom({ ...parsed.data, kind: 'logs' });
      auth.subscriptions.delete(room);
      await socket.leave(room);
    });

    socket.on(
      'metrics:subscribe',
      async (
        rawPayload: unknown,
        ack?: (res: { ok: boolean; room?: string; error?: string }) => void,
      ) => {
        const auth = getAuth();
        if (!auth || Date.now() >= auth.tokenExpMs) {
          ack?.({ ok: false, error: 'UNAUTHORIZED' });
          socket.emit('monitoring:revoked', { reason: 'TOKEN_EXPIRED' });
          socket.disconnect(true);
          return;
        }
        const parsed = subscribePayloadSchema.safeParse(rawPayload);
        if (!parsed.success) {
          ack?.({ ok: false, error: 'INVALID_SCOPE' });
          return;
        }
        const scope: SubscribedScope = { ...parsed.data, kind: 'metrics' };
        const allowed = await validateScopeAccess(auth.userId, scope, PERMISSIONS.METRIC_READ);
        if (!allowed) {
          ack?.({ ok: false, error: 'FORBIDDEN' });
          return;
        }
        const room = computeRoom(scope);
        await socket.join(room);
        auth.subscriptions.set(room, scope);
        ack?.({ ok: true, room });
      },
    );

    socket.on('metrics:unsubscribe', async (rawPayload: unknown) => {
      const auth = getAuth();
      if (!auth) return;
      const parsed = subscribePayloadSchema.safeParse(rawPayload);
      if (!parsed.success) return;
      const room = computeRoom({ ...parsed.data, kind: 'metrics' });
      auth.subscriptions.delete(room);
      await socket.leave(room);
    });

    socket.on(
      'incidents:subscribe',
      async (
        rawPayload: unknown,
        ack?: (res: { ok: boolean; room?: string; error?: string }) => void,
      ) => {
        const auth = getAuth();
        if (!auth || Date.now() >= auth.tokenExpMs) {
          ack?.({ ok: false, error: 'UNAUTHORIZED' });
          socket.emit('monitoring:revoked', { reason: 'TOKEN_EXPIRED' });
          socket.disconnect(true);
          return;
        }
        const parsed = subscribePayloadSchema.safeParse(rawPayload);
        if (!parsed.success) {
          ack?.({ ok: false, error: 'INVALID_SCOPE' });
          return;
        }
        const scope: SubscribedScope = { ...parsed.data, kind: 'incidents' };
        const allowed = await validateScopeAccess(auth.userId, scope, PERMISSIONS.INCIDENT_READ);
        if (!allowed) {
          ack?.({ ok: false, error: 'FORBIDDEN' });
          return;
        }
        const room = computeRoom(scope);
        await socket.join(room);
        auth.subscriptions.set(room, scope);
        ack?.({ ok: true, room });
      },
    );

    socket.on('incidents:unsubscribe', async (rawPayload: unknown) => {
      const auth = getAuth();
      if (!auth) return;
      const parsed = subscribePayloadSchema.safeParse(rawPayload);
      if (!parsed.success) return;
      const room = computeRoom({ ...parsed.data, kind: 'incidents' });
      auth.subscriptions.delete(room);
      await socket.leave(room);
    });

    socket.on(
      'auth:refresh',
      async (rawPayload: unknown, ack?: (res: { ok: boolean; error?: string }) => void) => {
        const auth = getAuth();
        if (!auth) {
          ack?.({ ok: false, error: 'UNAUTHORIZED' });
          return;
        }
        const parsed = refreshPayloadSchema.safeParse(rawPayload);
        if (!parsed.success) {
          ack?.({ ok: false, error: 'UNAUTHORIZED' });
          return;
        }
        try {
          const claims = await jwtService.verifyAccessToken(parsed.data.token);
          if (claims.sub !== auth.userId || claims.sid !== auth.sessionId) {
            ack?.({ ok: false, error: 'UNAUTHORIZED' });
            socket.disconnect(true);
            return;
          }
          auth.tokenExpMs = claims.exp * 1000;
          ack?.({ ok: true });
        } catch {
          ack?.({ ok: false, error: 'UNAUTHORIZED' });
          socket.emit('monitoring:revoked', { reason: 'TOKEN_INVALID' });
          socket.disconnect(true);
        }
      },
    );
  });

  // Periodic bounded revalidation of connected sessions, token expiries, and memberships.
  const revalidateTimer = setInterval(() => {
    void (async () => {
      const now = Date.now();
      for (const [, socket] of io.sockets.sockets) {
        const auth = socket.data.auth as SocketAuthData | undefined;
        if (!auth || now >= auth.tokenExpMs) {
          socket.emit('monitoring:revoked', { reason: 'TOKEN_EXPIRED' });
          socket.disconnect(true);
          continue;
        }

        const session = await sessionRepository
          .findSessionWithUser(auth.sessionId)
          .catch(() => null);
        if (
          !session ||
          session.revokedAt !== null ||
          session.expiresAt.getTime() <= now ||
          session.user.status !== 'ACTIVE' ||
          session.user.emailVerifiedAt === null
        ) {
          socket.emit('monitoring:revoked', { reason: 'SESSION_REVOKED' });
          socket.disconnect(true);
          continue;
        }

        for (const [room, scope] of auth.subscriptions.entries()) {
          const perm =
            scope.kind === 'logs'
              ? PERMISSIONS.LOG_READ
              : scope.kind === 'metrics'
                ? PERMISSIONS.METRIC_READ
                : scope.kind === 'incidents'
                  ? PERMISSIONS.INCIDENT_READ
                  : PERMISSIONS.SERVICE_READ;
          const stillAllowed = await validateScopeAccess(auth.userId, scope, perm);
          if (!stillAllowed) {
            auth.subscriptions.delete(room);
            await socket.leave(room);
            socket.emit('monitoring:revoked', {
              reason: 'ACCESS_REVOKED',
              workspaceId: scope.workspaceId,
            });
          }
        }
      }
    })();
  }, revalidateIntervalMs);
  revalidateTimer.unref();

  // Dedicated Redis Pub/Sub subscriber connection (must allow offline queue until connected).
  const subscriber = redis.duplicate({ enableOfflineQueue: true, maxRetriesPerRequest: null });
  await subscriber.subscribe(
    channel,
    LOG_EVENTS_CHANNEL,
    METRIC_EVENTS_CHANNEL,
    INCIDENT_EVENTS_CHANNEL,
  );
  subscriber.on('message', (chan, message) => {
    try {
      if (chan === INCIDENT_EVENTS_CHANNEL) {
        const incEvent = JSON.parse(message) as IncidentRealtimeEvent;
        if (
          !incEvent?.workspaceId ||
          !incEvent?.projectId ||
          !incEvent?.environmentId ||
          !incEvent?.incidentId
        ) {
          return;
        }
        const envRoom = buildIncidentEnvironmentRoom(
          incEvent.workspaceId,
          incEvent.projectId,
          incEvent.environmentId,
        );
        if ((incEvent as { type: string }).type === 'INVESTIGATION_UPDATED') {
          const status = (incEvent as unknown as { status: string }).status;
          const permission =
            status === 'COMPLETED'
              ? PERMISSIONS.AI_INVESTIGATION_READ
              : PERMISSIONS.AI_INVESTIGATION_CREATE;
          const scope = {
            workspaceId: incEvent.workspaceId,
            projectId: incEvent.projectId,
            environmentId: incEvent.environmentId,
          };
          void io
            .in(envRoom)
            .fetchSockets()
            .then(async (sockets) => {
              for (const socket of sockets) {
                const auth = socket.data.auth as SocketAuthData | undefined;
                if (
                  auth &&
                  Date.now() < auth.tokenExpMs &&
                  (await validateScopeAccess(auth.userId, scope, permission))
                ) {
                  socket.emit('investigations:event', scope);
                }
              }
            })
            .catch(() => logger.warn('Investigation notification delivery failed'));
          return;
        }
        io.to(envRoom).emit('incidents:event', incEvent);
        return;
      }

      if (chan === METRIC_EVENTS_CHANNEL) {
        const metricEvent = JSON.parse(message) as MetricRealtimeEvent;
        if (
          !metricEvent?.workspaceId ||
          !metricEvent?.projectId ||
          !metricEvent?.environmentId ||
          !metricEvent?.serviceId
        ) {
          return;
        }
        const envRoom = buildMetricEnvironmentRoom(
          metricEvent.workspaceId,
          metricEvent.projectId,
          metricEvent.environmentId,
        );
        const svcRoom = buildMetricServiceRoom(
          metricEvent.workspaceId,
          metricEvent.projectId,
          metricEvent.environmentId,
          metricEvent.serviceId,
        );
        io.to(envRoom).to(svcRoom).emit('metrics:event', metricEvent);
        return;
      }

      if (chan === LOG_EVENTS_CHANNEL) {
        const logEvent = JSON.parse(message) as LogRealtimeEvent;
        if (
          !logEvent?.workspaceId ||
          !logEvent?.projectId ||
          !logEvent?.environmentId ||
          !logEvent?.serviceId
        ) {
          return;
        }
        const envRoom = buildLogEnvironmentRoom(
          logEvent.workspaceId,
          logEvent.projectId,
          logEvent.environmentId,
        );
        const svcRoom = buildLogServiceRoom(
          logEvent.workspaceId,
          logEvent.projectId,
          logEvent.environmentId,
          logEvent.serviceId,
        );
        io.to(envRoom).to(svcRoom).emit('logs:event', logEvent);
        return;
      }

      const event = JSON.parse(message) as MonitoringRealtimeEvent;
      if (!event?.workspaceId || !event?.projectId || !event?.environmentId || !event?.serviceId) {
        return;
      }
      const envRoom = buildEnvironmentRoom(event.workspaceId, event.projectId, event.environmentId);
      const svcRoom = buildServiceRoom(
        event.workspaceId,
        event.projectId,
        event.environmentId,
        event.serviceId,
      );
      io.to(envRoom).to(svcRoom).emit('monitoring:event', event);
    } catch (err) {
      logger.warn(
        { err: err instanceof Error ? err.message : String(err), channel: chan },
        'Failed to parse realtime event from Redis Pub/Sub',
      );
    }
  });

  logger.info(
    { channel, logChannel: LOG_EVENTS_CHANNEL },
    'Socket.IO monitoring & logs realtime server attached',
  );

  return {
    io,
    async close() {
      clearInterval(revalidateTimer);
      await subscriber
        .unsubscribe(channel, LOG_EVENTS_CHANNEL, METRIC_EVENTS_CHANNEL, INCIDENT_EVENTS_CHANNEL)
        .catch(() => {});
      await subscriber.quit().catch(() => {});
      await new Promise<void>((resolve) => {
        io.close(() => resolve());
      });
    },
  };
}
