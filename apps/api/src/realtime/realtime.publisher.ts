import crypto from 'node:crypto';
import {
  MONITORING_EVENTS_CHANNEL,
  type MonitoringEventPayload,
  type MonitoringEventType,
  type MonitoringRealtimeEvent,
} from '@tracepilot/monitoring';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';

export interface PublishMonitoringEventInput {
  type: MonitoringEventType;
  workspaceId: string;
  projectId: string;
  environmentId: string;
  serviceId: string;
  payload: MonitoringEventPayload;
}

export interface MonitoringEventPublisher {
  publish: (input: PublishMonitoringEventInput) => Promise<void>;
}

/**
 * Publishes compact, secret-free monitoring events to Redis Pub/Sub AFTER
 * PostgreSQL transactions commit. Non-blocking on publish failure so DB
 * persistence remains authoritative.
 */
export function createMonitoringEventPublisher(
  redis: Redis,
  logger: Logger,
  channel = MONITORING_EVENTS_CHANNEL,
): MonitoringEventPublisher {
  return {
    async publish(input) {
      const event: MonitoringRealtimeEvent = {
        eventId: crypto.randomUUID(),
        type: input.type,
        occurredAt: new Date().toISOString(),
        workspaceId: input.workspaceId,
        projectId: input.projectId,
        environmentId: input.environmentId,
        serviceId: input.serviceId,
        payload: input.payload,
      };
      try {
        await redis.publish(channel, JSON.stringify(event));
      } catch (err) {
        logger.warn(
          {
            type: input.type,
            serviceId: input.serviceId,
            err: err instanceof Error ? err.message : String(err),
          },
          'Failed to publish monitoring realtime event',
        );
      }
    },
  };
}
