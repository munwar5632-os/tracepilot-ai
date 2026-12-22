import crypto from 'node:crypto';
import { LOG_EVENTS_CHANNEL, type LogRealtimeEvent } from '@tracepilot/monitoring';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';

export interface LogEventPublisher {
  publishIngested: (events: LogRealtimeEvent[]) => Promise<void>;
}

export function createLogEventPublisher(
  redis: Redis,
  logger: Logger,
  channel = LOG_EVENTS_CHANNEL,
): LogEventPublisher {
  return {
    async publishIngested(events) {
      if (events.length === 0) return;
      try {
        const pipeline = redis.pipeline();
        for (const event of events) {
          pipeline.publish(channel, JSON.stringify(event));
        }
        await pipeline.exec();
      } catch (err) {
        logger.warn(
          { err: err instanceof Error ? err.message : String(err), count: events.length },
          'Failed to publish realtime log events to Redis Pub/Sub',
        );
      }
    },
  };
}

export function createLogRealtimeEvent(
  row: {
    id: string;
    workspaceId: string;
    projectId: string;
    environmentId: string;
    serviceId: string;
    eventId: string | null;
    timestamp: Date;
    ingestedAt: Date;
    level: 'TRACE' | 'DEBUG' | 'INFO' | 'WARN' | 'ERROR' | 'FATAL';
    message: string;
    source: string | null;
    requestId: string | null;
    traceId: string | null;
    spanId: string | null;
    httpMethod: string | null;
    httpRoute: string | null;
    httpStatusCode: number | null;
    durationMs: number | null;
    errorType: string | null;
    stackTrace: string | null;
    metadata: unknown;
  },
  serviceName: string,
): LogRealtimeEvent {
  return {
    eventId: crypto.randomUUID(),
    type: 'log.ingested',
    occurredAt: new Date().toISOString(),
    workspaceId: row.workspaceId,
    projectId: row.projectId,
    environmentId: row.environmentId,
    serviceId: row.serviceId,
    payload: {
      id: row.id,
      workspaceId: row.workspaceId,
      projectId: row.projectId,
      environmentId: row.environmentId,
      serviceId: row.serviceId,
      serviceName,
      eventId: row.eventId,
      timestamp: row.timestamp.toISOString(),
      ingestedAt: row.ingestedAt.toISOString(),
      level: row.level,
      message: row.message,
      source: row.source,
      requestId: row.requestId,
      traceId: row.traceId,
      spanId: row.spanId,
      httpMethod: row.httpMethod,
      httpRoute: row.httpRoute,
      httpStatusCode: row.httpStatusCode,
      durationMs: row.durationMs,
      errorType: row.errorType,
      stackTrace: row.stackTrace,
      metadata:
        row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
          ? (row.metadata as Record<string, unknown>)
          : null,
    },
  };
}
