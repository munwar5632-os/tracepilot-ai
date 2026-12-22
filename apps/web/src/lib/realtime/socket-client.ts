import { io, type Socket } from 'socket.io-client';
import { webEnv } from '@/lib/env';
import type {
  MonitoringRealtimeEvent,
  MonitoringSubscriptionScope,
  RealtimeConnectionState,
} from '@/lib/realtime/socket.types';

const MAX_SEEN_EVENTS = 500;

export function resolveSocketUrl(): string {
  const apiBase = webEnv.apiUrl;
  if (!apiBase) return window.location.origin;
  try {
    return new URL(apiBase).origin;
  } catch {
    return window.location.origin;
  }
}

export function scopeKey(scope: MonitoringSubscriptionScope): string {
  return scope.serviceId
    ? `${scope.workspaceId}:${scope.projectId}:${scope.environmentId}:${scope.serviceId}`
    : `${scope.workspaceId}:${scope.projectId}:${scope.environmentId}`;
}

export type EventListener = (event: MonitoringRealtimeEvent) => void;
export type LogEventListener = (event: LogRealtimeEventDto) => void;
export type MetricEventListener = (event: MetricRealtimeEventDto) => void;
export type StateListener = (state: RealtimeConnectionState) => void;
export type RevokedListener = (info: { reason: string; workspaceId?: string }) => void;

export interface MetricRealtimeEventDto {
  eventId: string;
  type: 'metric.interval.ingested';
  occurredAt: string;
  workspaceId: string;
  projectId: string;
  environmentId: string;
  serviceId: string;
  instanceId: string;
  intervalEnd: string;
}

export interface LogRealtimeEventDto {
  eventId: string;
  type: 'log.ingested';
  occurredAt: string;
  workspaceId: string;
  projectId: string;
  environmentId: string;
  serviceId: string;
  payload: {
    id: string;
    workspaceId: string;
    projectId: string;
    environmentId: string;
    serviceId: string;
    serviceName: string;
    eventId: string | null;
    timestamp: string;
    ingestedAt: string;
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
    metadata: Record<string, unknown> | null;
  };
}

/**
 * Single managed Socket.IO connection per browser tab.
 * Uses in-memory access token via handshake auth payload (never query params).
 */
class MonitoringSocketManager {
  private socket: Socket | null = null;
  private state: RealtimeConnectionState = 'offline';
  private activeToken: string | null = null;
  private subscriptions = new Map<string, { scope: MonitoringSubscriptionScope; refs: number }>();
  private logSubscriptions = new Map<
    string,
    { scope: MonitoringSubscriptionScope; refs: number }
  >();
  private metricSubscriptions = new Map<
    string,
    { scope: MonitoringSubscriptionScope; refs: number }
  >();
  private eventListeners = new Set<EventListener>();
  private logEventListeners = new Set<LogEventListener>();
  private metricEventListeners = new Set<MetricEventListener>();
  private stateListeners = new Set<StateListener>();
  private revokedListeners = new Set<RevokedListener>();
  private seenEventIds: string[] = [];
  private seenSet = new Set<string>();
  private hasConnectedOnce = false;

  getState(): RealtimeConnectionState {
    return this.state;
  }

  private setState(next: RealtimeConnectionState) {
    if (this.state === next) return;
    this.state = next;
    for (const listener of this.stateListeners) {
      listener(next);
    }
  }

  onStateChange(listener: StateListener): () => void {
    this.stateListeners.add(listener);
    listener(this.state);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  onEvent(listener: EventListener): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  onLogEvent(listener: LogEventListener): () => void {
    this.logEventListeners.add(listener);
    return () => {
      this.logEventListeners.delete(listener);
    };
  }

  onMetricEvent(listener: MetricEventListener): () => void {
    this.metricEventListeners.add(listener);
    return () => {
      this.metricEventListeners.delete(listener);
    };
  }

  onRevoked(listener: RevokedListener): () => void {
    this.revokedListeners.add(listener);
    return () => {
      this.revokedListeners.delete(listener);
    };
  }

  connect(accessToken: string): void {
    if (!accessToken) {
      this.disconnect();
      return;
    }

    if (this.socket) {
      if (this.activeToken !== accessToken) {
        this.activeToken = accessToken;
        this.socket.auth = { token: accessToken };
        if (this.socket.connected) {
          this.socket.emit('auth:refresh', { token: accessToken });
        } else {
          this.socket.connect();
        }
      }
      return;
    }

    this.activeToken = accessToken;
    this.hasConnectedOnce = false;
    this.setState('connecting');

    const socket = io(resolveSocketUrl(), {
      auth: { token: accessToken },
      transports: ['websocket', 'polling'],
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 15_000,
      randomizationFactor: 0.3,
    });

    socket.on('connect', () => {
      const wasReconnect = this.hasConnectedOnce;
      this.hasConnectedOnce = true;
      this.setState('live');
      // Re-subscribe all active scopes after connect / reconnect.
      for (const entry of this.subscriptions.values()) {
        socket.emit('monitoring:subscribe', entry.scope);
      }
      for (const entry of this.logSubscriptions.values()) {
        socket.emit('logs:subscribe', entry.scope);
      }
      for (const entry of this.metricSubscriptions.values()) {
        socket.emit('metrics:subscribe', entry.scope);
      }
      if (wasReconnect) {
        // Trigger reconciliation listener via synthetic notification
        for (const listener of this.stateListeners) {
          listener('live');
        }
      }
    });

    socket.on('disconnect', (reason) => {
      if (reason === 'io client disconnect') {
        this.setState('offline');
      } else {
        this.setState('reconnecting');
      }
    });

    socket.io.on('reconnect_attempt', () => {
      this.setState('reconnecting');
    });

    socket.on('connect_error', () => {
      this.setState(this.hasConnectedOnce ? 'reconnecting' : 'connecting');
    });

    socket.on('monitoring:event', (event: MonitoringRealtimeEvent) => {
      if (!event?.eventId) return;
      if (this.seenSet.has(event.eventId)) return;
      this.seenSet.add(event.eventId);
      this.seenEventIds.push(event.eventId);
      if (this.seenEventIds.length > MAX_SEEN_EVENTS) {
        const oldest = this.seenEventIds.shift();
        if (oldest) this.seenSet.delete(oldest);
      }
      for (const listener of this.eventListeners) {
        listener(event);
      }
    });

    socket.on('logs:event', (event: LogRealtimeEventDto) => {
      if (!event?.eventId) return;
      if (this.seenSet.has(event.eventId)) return;
      this.seenSet.add(event.eventId);
      this.seenEventIds.push(event.eventId);
      if (this.seenEventIds.length > MAX_SEEN_EVENTS) {
        const oldest = this.seenEventIds.shift();
        if (oldest) this.seenSet.delete(oldest);
      }
      for (const listener of this.logEventListeners) {
        listener(event);
      }
    });

    socket.on('metrics:event', (event: MetricRealtimeEventDto) => {
      if (!event?.eventId) return;
      if (this.seenSet.has(event.eventId)) return;
      this.seenSet.add(event.eventId);
      this.seenEventIds.push(event.eventId);
      if (this.seenEventIds.length > MAX_SEEN_EVENTS) {
        const oldest = this.seenEventIds.shift();
        if (oldest) this.seenSet.delete(oldest);
      }
      for (const listener of this.metricEventListeners) {
        listener(event);
      }
    });

    socket.on('monitoring:revoked', (info: { reason: string; workspaceId?: string }) => {
      for (const listener of this.revokedListeners) {
        listener(info);
      }
    });

    this.socket = socket;
  }

  disconnect(): void {
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.io.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
    this.activeToken = null;
    this.hasConnectedOnce = false;
    this.seenSet.clear();
    this.seenEventIds = [];
    this.setState('offline');
  }

  subscribe(scope: MonitoringSubscriptionScope): () => void {
    const key = scopeKey(scope);
    const existing = this.subscriptions.get(key);
    if (existing) {
      existing.refs += 1;
    } else {
      this.subscriptions.set(key, { scope, refs: 1 });
      if (this.socket?.connected) {
        this.socket.emit('monitoring:subscribe', scope);
      }
    }

    return () => {
      const current = this.subscriptions.get(key);
      if (!current) return;
      current.refs -= 1;
      if (current.refs <= 0) {
        this.subscriptions.delete(key);
        if (this.socket?.connected) {
          this.socket.emit('monitoring:unsubscribe', scope);
        }
      }
    };
  }

  subscribeLogs(scope: MonitoringSubscriptionScope): () => void {
    const key = `log:${scopeKey(scope)}`;
    const existing = this.logSubscriptions.get(key);
    if (existing) {
      existing.refs += 1;
    } else {
      this.logSubscriptions.set(key, { scope, refs: 1 });
      if (this.socket?.connected) {
        this.socket.emit('logs:subscribe', scope);
      }
    }

    return () => {
      const current = this.logSubscriptions.get(key);
      if (!current) return;
      current.refs -= 1;
      if (current.refs <= 0) {
        this.logSubscriptions.delete(key);
        if (this.socket?.connected) {
          this.socket.emit('logs:unsubscribe', scope);
        }
      }
    };
  }

  subscribeMetrics(scope: MonitoringSubscriptionScope): () => void {
    const key = `met:${scopeKey(scope)}`;
    const existing = this.metricSubscriptions.get(key);
    if (existing) {
      existing.refs += 1;
    } else {
      this.metricSubscriptions.set(key, { scope, refs: 1 });
      if (this.socket?.connected) {
        this.socket.emit('metrics:subscribe', scope);
      }
    }

    return () => {
      const current = this.metricSubscriptions.get(key);
      if (!current) return;
      current.refs -= 1;
      if (current.refs <= 0) {
        this.metricSubscriptions.delete(key);
        if (this.socket?.connected) {
          this.socket.emit('metrics:unsubscribe', scope);
        }
      }
    };
  }
}

export const monitoringSocket = new MonitoringSocketManager();
