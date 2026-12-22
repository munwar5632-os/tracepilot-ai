import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ChevronDown,
  ChevronUp,
  Copy,
  Pause,
  Play,
  RefreshCw,
  ScrollText,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { EmptyState } from '@/components/feedback/EmptyState';
import { ErrorState } from '@/components/feedback/ErrorState';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { logsApi } from '@/features/logs/api/logs.api';
import { LogDetailDrawer } from '@/features/logs/components/LogDetailDrawer';
import { LogLevelBadge } from '@/features/logs/components/LogLevelBadge';
import { formatLogTimestamp } from '@/features/logs/utils/log-format';
import { LogVolumeChart } from '@/features/logs/components/LogVolumeChart';
import {
  ALL_LOG_LEVELS,
  type LogEntryDto,
  type LogFiltersState,
  type LogLevel,
  type LogTimeRange,
} from '@/features/logs/types/log.types';
import { servicesApi } from '@/features/services/api/services.api';
import { useWorkspaceContext } from '@/features/workspaces/hooks/useWorkspaceContext';
import { getDomainErrorMessage } from '@/lib/api/error-messages';
import { monitoringSocket, type LogRealtimeEventDto } from '@/lib/realtime/socket-client';
import { cn } from '@/lib/utils';
import { useUiStore } from '@/stores/ui-store';

const TIME_RANGES: Array<{ value: LogTimeRange; label: string }> = [
  { value: '5m', label: '5m' },
  { value: '15m', label: '15m' },
  { value: '1h', label: '1h' },
  { value: '6h', label: '6h' },
  { value: '24h', label: '24h' },
  { value: '7d', label: '7d' },
];

const MAX_LIVE_BUFFER = 300;

function matchesFilters(log: LogEntryDto, filters: LogFiltersState): boolean {
  if (filters.serviceId && log.serviceId !== filters.serviceId) return false;
  if (filters.levels.length > 0 && !filters.levels.includes(log.level)) return false;
  if (
    filters.search.trim() &&
    !log.message.toLowerCase().includes(filters.search.trim().toLowerCase())
  ) {
    return false;
  }
  if (
    filters.source.trim() &&
    !(log.source ?? '').toLowerCase().includes(filters.source.trim().toLowerCase())
  ) {
    return false;
  }
  if (filters.requestId.trim() && log.requestId !== filters.requestId.trim()) return false;
  if (filters.traceId.trim() && log.traceId !== filters.traceId.trim()) return false;
  if (
    filters.httpStatusCode.trim() &&
    String(log.httpStatusCode ?? '') !== filters.httpStatusCode.trim()
  ) {
    return false;
  }
  return true;
}

export default function LiveLogsPage() {
  const { workspaceId = '', projectId = '', environmentId = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const { activeProject, activeEnvironment } = useWorkspaceContext();
  const pushToast = useUiStore((s) => s.pushToast);
  const queryClient = useQueryClient();

  const scope = useMemo(
    () => ({ workspaceId, projectId, environmentId }),
    [workspaceId, projectId, environmentId],
  );

  const [filters, setFilters] = useState<LogFiltersState>(() => ({
    range: (searchParams.get('range') as LogTimeRange) || '1h',
    from: searchParams.get('from') || undefined,
    to: searchParams.get('to') || undefined,
    serviceId: searchParams.get('serviceId') || undefined,
    levels: [],
    search: searchParams.get('search') || '',
    source: '',
    requestId: searchParams.get('requestId') || '',
    traceId: searchParams.get('traceId') || '',
    httpStatusCode: '',
  }));
  const [searchDraft, setSearchDraft] = useState(filters.search);
  const [showAdvanced, setShowAdvanced] = useState(
    Boolean(filters.source || filters.requestId || filters.traceId || filters.httpStatusCode),
  );
  const [isPaused, setIsPaused] = useState(filters.range === 'custom');
  const [connState, setConnState] = useState(() => monitoringSocket.getState());
  const [selectedLog, setSelectedLog] = useState<LogEntryDto | null>(null);
  const [liveBuffer, setLiveBuffer] = useState<LogEntryDto[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [olderItems, setOlderItems] = useState<LogEntryDto[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const filtersRef = useRef(filters);
  const pausedRef = useRef(isPaused);
  filtersRef.current = filters;
  pausedRef.current = isPaused;

  useEffect(() => {
    const t = setTimeout(() => {
      setFilters((prev) => (prev.search === searchDraft ? prev : { ...prev, search: searchDraft }));
    }, 250);
    return () => clearTimeout(t);
  }, [searchDraft]);

  const servicesQuery = useQuery({
    queryKey: [
      'u',
      userId,
      'workspaces',
      workspaceId,
      'projects',
      projectId,
      'environments',
      environmentId,
      'services',
      'filter-list',
    ],
    queryFn: ({ signal }) => servicesApi.list(scope, { limit: 100, signal }),
    enabled: Boolean(userId && workspaceId && projectId && environmentId),
  });

  const logsQueryKey = ['u', userId, 'logs', scope, filters] as const;
  const summaryQueryKey = ['u', userId, 'logs-summary', scope, filters] as const;

  const logsQuery = useQuery({
    queryKey: logsQueryKey,
    queryFn: ({ signal }) => logsApi.list(scope, filters, null, 50, signal),
    enabled: Boolean(userId && workspaceId && projectId && environmentId),
  });

  const summaryQuery = useQuery({
    queryKey: summaryQueryKey,
    queryFn: ({ signal }) => logsApi.summary(scope, filters, signal),
    enabled: Boolean(userId && workspaceId && projectId && environmentId),
  });

  // Reset live buffer / pagination when scope or filters change.
  useEffect(() => {
    setLiveBuffer([]);
    setOlderItems([]);
    setPendingCount(0);
    setNextCursor(null);
  }, [workspaceId, projectId, environmentId, filters]);

  useEffect(() => {
    if (logsQuery.data?.data) {
      setNextCursor(logsQuery.data.data.nextCursor);
    }
  }, [logsQuery.data]);

  // Subscribe to authorized Socket.IO logs stream.
  useEffect(() => {
    if (!workspaceId || !projectId || !environmentId) return;
    const offState = monitoringSocket.onStateChange((state) => {
      setConnState(state);
      if (state === 'live') {
        void queryClient.invalidateQueries({ queryKey: ['u', userId, 'logs', scope] });
        void queryClient.invalidateQueries({ queryKey: ['u', userId, 'logs-summary', scope] });
      }
    });
    const unsubscribe = monitoringSocket.subscribeLogs({
      workspaceId,
      projectId,
      environmentId,
      ...(filters.serviceId ? { serviceId: filters.serviceId } : {}),
    });
    const offLog = monitoringSocket.onLogEvent((event: LogRealtimeEventDto) => {
      if (
        event.workspaceId !== workspaceId ||
        event.projectId !== projectId ||
        event.environmentId !== environmentId
      ) {
        return;
      }
      const entry: LogEntryDto = {
        ...event.payload,
      };
      if (filtersRef.current.range === 'custom') return;
      if (!matchesFilters(entry, filtersRef.current)) return;

      if (pausedRef.current) {
        setPendingCount((c) => c + 1);
        return;
      }
      setLiveBuffer((prev) => {
        if (prev.some((p) => p.id === entry.id)) return prev;
        const next = [entry, ...prev];
        return next.length > MAX_LIVE_BUFFER ? next.slice(0, MAX_LIVE_BUFFER) : next;
      });
      void queryClient.invalidateQueries({ queryKey: ['u', userId, 'logs-summary', scope] });
    });

    return () => {
      offState();
      offLog();
      unsubscribe();
    };
  }, [workspaceId, projectId, environmentId, filters.serviceId, userId, scope, queryClient]);

  const mergedLogs = useMemo(() => {
    const base = logsQuery.data?.data.items ?? [];
    const seen = new Set<string>();
    const out: LogEntryDto[] = [];
    for (const item of [...liveBuffer, ...base, ...olderItems]) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
    }
    return out;
  }, [liveBuffer, logsQuery.data, olderItems]);

  const counts = summaryQuery.data?.data.counts ?? {
    total: 0,
    TRACE: 0,
    DEBUG: 0,
    INFO: 0,
    WARN: 0,
    ERROR: 0,
    FATAL: 0,
  };

  const hasActiveFilters = Boolean(
    filters.serviceId ||
    filters.levels.length > 0 ||
    filters.search.trim() ||
    filters.source.trim() ||
    filters.requestId.trim() ||
    filters.traceId.trim() ||
    filters.httpStatusCode.trim(),
  );

  const toggleLevel = (lvl: LogLevel) => {
    setFilters((prev) => ({
      ...prev,
      levels: prev.levels.includes(lvl)
        ? prev.levels.filter((x) => x !== lvl)
        : [...prev.levels, lvl],
    }));
  };

  const clearFilters = () => {
    setSearchDraft('');
    setFilters((prev) => ({
      ...prev,
      serviceId: undefined,
      levels: [],
      search: '',
      source: '',
      requestId: '',
      traceId: '',
      httpStatusCode: '',
    }));
    setSearchParams({});
  };

  const loadOlder = useCallback(async () => {
    if (!nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const res = await logsApi.list(scope, filters, nextCursor, 50);
      setOlderItems((prev) => [...prev, ...res.data.items]);
      setNextCursor(res.data.nextCursor);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to load older logs',
        description: getDomainErrorMessage(err),
      });
    } finally {
      setLoadingOlder(false);
    }
  }, [nextCursor, loadingOlder, scope, filters, pushToast]);

  const handleRefresh = () => {
    setPendingCount(0);
    setLiveBuffer([]);
    setOlderItems([]);
    void logsQuery.refetch();
    void summaryQuery.refetch();
  };

  const handleTogglePause = () => {
    if (isPaused) {
      setIsPaused(false);
      setPendingCount(0);
      void logsQuery.refetch();
      void summaryQuery.refetch();
    } else {
      setIsPaused(true);
    }
  };

  const services = servicesQuery.data?.data ?? [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Live Logs"
        description={
          activeProject && activeEnvironment
            ? `${activeProject.name} · ${activeEnvironment.name}`
            : 'Structured application logs with real-time streaming and trace correlation.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant={isPaused ? 'warning' : connState === 'live' ? 'mint' : 'neutral'}
              className="h-8 gap-1.5 px-2.5 text-xs"
            >
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  isPaused
                    ? 'bg-status-degraded'
                    : connState === 'live'
                      ? 'bg-brand-mint animate-pulse'
                      : 'bg-fg-muted',
                )}
              />
              {isPaused ? 'Paused' : connState === 'live' ? 'Live' : 'Connecting'}
            </Badge>

            <div className="inline-flex rounded-md border border-border-subtle bg-surface p-0.5">
              {TIME_RANGES.map((r) => (
                <button
                  key={r.value}
                  type="button"
                  onClick={() =>
                    setFilters((prev) => ({
                      ...prev,
                      range: r.value,
                      from: undefined,
                      to: undefined,
                    }))
                  }
                  className={cn(
                    'rounded px-2 py-1 text-xs font-medium transition-colors',
                    filters.range === r.value
                      ? 'bg-brand-mint/15 text-brand-mint'
                      : 'text-fg-secondary hover:text-fg',
                  )}
                >
                  {r.label}
                </button>
              ))}
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5"
              onClick={handleTogglePause}
            >
              {isPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
              {isPaused ? 'Resume' : 'Pause'}
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5"
              onClick={handleRefresh}
              disabled={logsQuery.isFetching}
            >
              <RefreshCw className={cn('h-3.5 w-3.5', logsQuery.isFetching && 'animate-spin')} />
              Refresh
            </Button>
          </div>
        }
      />

      {/* Summary Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <div className="text-xs text-fg-muted">Total logs</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-fg">{counts.total}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-xs text-status-critical">Errors & Fatal</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-status-critical">
              {counts.ERROR + counts.FATAL}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-xs text-status-degraded">Warnings</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-status-degraded">
              {counts.WARN}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-xs text-brand-mint">Informational</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-brand-mint">
              {counts.INFO}
            </div>
          </CardContent>
        </Card>
      </div>

      {filters.range === 'custom' && (
        <p className="text-xs text-fg-secondary">
          Historical evidence window: {filters.from} to {filters.to}
        </p>
      )}
      <LogVolumeChart
        series={summaryQuery.data?.data.series ?? []}
        range={filters.range}
        loading={summaryQuery.isLoading}
      />

      {/* Filter Toolbar */}
      <Card>
        <CardContent className="space-y-3 p-3.5">
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
            <div className="min-w-0 flex-1">
              <Input
                placeholder="Search log messages…"
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                aria-label="Search log messages"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={filters.serviceId ?? 'ALL'}
                onValueChange={(v) =>
                  setFilters((prev) => ({ ...prev, serviceId: v === 'ALL' ? undefined : v }))
                }
              >
                <SelectTrigger className="h-9 w-[170px] text-xs" aria-label="Filter by service">
                  <SelectValue placeholder="All services" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All services</SelectItem>
                  {services.map((svc) => (
                    <SelectItem key={svc.id} value={svc.id}>
                      {svc.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 gap-1.5 text-xs"
                onClick={() => setShowAdvanced((s) => !s)}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Filters
                {showAdvanced ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </Button>

              {hasActiveFilters ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-9 gap-1 text-xs text-fg-secondary"
                  onClick={clearFilters}
                >
                  <X className="h-3.5 w-3.5" />
                  Clear
                </Button>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {ALL_LOG_LEVELS.map((lvl) => {
              const active = filters.levels.includes(lvl);
              return (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => toggleLevel(lvl)}
                  className={cn(
                    'rounded-md border px-2 py-1 font-mono text-[11px] font-medium transition-colors',
                    active
                      ? 'border-brand-mint bg-brand-mint/15 text-brand-mint'
                      : 'border-border-subtle bg-elevated/40 text-fg-secondary hover:text-fg',
                  )}
                >
                  {lvl}
                </button>
              );
            })}
          </div>

          {showAdvanced ? (
            <div className="grid grid-cols-1 gap-2.5 border-t border-border-subtle pt-3 sm:grid-cols-2 lg:grid-cols-4">
              <Input
                placeholder="Source / logger"
                value={filters.source}
                onChange={(e) => setFilters((prev) => ({ ...prev, source: e.target.value }))}
                aria-label="Filter by source"
              />
              <Input
                placeholder="Request ID"
                value={filters.requestId}
                onChange={(e) => setFilters((prev) => ({ ...prev, requestId: e.target.value }))}
                aria-label="Filter by request ID"
              />
              <Input
                placeholder="Trace ID"
                value={filters.traceId}
                onChange={(e) => setFilters((prev) => ({ ...prev, traceId: e.target.value }))}
                aria-label="Filter by trace ID"
              />
              <Input
                placeholder="HTTP status (e.g. 500)"
                value={filters.httpStatusCode}
                onChange={(e) =>
                  setFilters((prev) => ({ ...prev, httpStatusCode: e.target.value }))
                }
                aria-label="Filter by HTTP status"
              />
            </div>
          ) : null}
        </CardContent>
      </Card>

      {isPaused && pendingCount > 0 ? (
        <div className="flex items-center justify-between rounded-lg border border-status-degraded/35 bg-status-degraded/10 px-4 py-2 text-xs text-status-degraded">
          <span>
            Live stream paused — {pendingCount} new {pendingCount === 1 ? 'log' : 'logs'} buffered
            on the server.
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 gap-1 text-xs"
            onClick={handleTogglePause}
          >
            <ArrowDown className="h-3 w-3" />
            Show new logs
          </Button>
        </div>
      ) : null}

      {/* Log Stream Table (Desktop) & Cards (Mobile) */}
      {logsQuery.isError ? (
        <ErrorState
          title="Unable to load logs"
          description={getDomainErrorMessage(logsQuery.error)}
          onRetry={() => void logsQuery.refetch()}
        />
      ) : logsQuery.isLoading ? (
        <Card>
          <CardContent className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-9 animate-pulse rounded bg-elevated/60" />
            ))}
          </CardContent>
        </Card>
      ) : mergedLogs.length === 0 ? (
        <EmptyState
          icon={ScrollText}
          title={hasActiveFilters ? 'No matching log entries' : 'No logs received yet'}
          description={
            hasActiveFilters
              ? 'Try clearing or widening your severity, search, or time range filters.'
              : 'Generate an ingestion credential on a monitored service to start streaming structured logs.'
          }
          action={
            hasActiveFilters ? (
              <Button variant="outline" size="sm" onClick={clearFilters}>
                Clear filters
              </Button>
            ) : null
          }
        />
      ) : (
        <Card>
          {/* Desktop Table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full table-fixed border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border-subtle text-[11px] uppercase tracking-wider text-fg-muted">
                  <th className="w-[104px] px-3 py-2.5 font-medium">Time</th>
                  <th className="w-[74px] px-2 py-2.5 font-medium">Level</th>
                  <th className="w-[150px] px-2 py-2.5 font-medium">Service</th>
                  <th className="w-[120px] px-2 py-2.5 font-medium">Source</th>
                  <th className="px-2 py-2.5 font-medium">Message</th>
                  <th className="w-[72px] px-2 py-2.5 text-right font-medium">Dur.</th>
                  <th className="w-[68px] px-3 py-2.5 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle/70">
                {mergedLogs.map((log) => (
                  <tr
                    key={log.id}
                    onClick={() => setSelectedLog(log)}
                    className="cursor-pointer transition-colors hover:bg-elevated/50"
                  >
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-fg-secondary">
                      {formatLogTimestamp(log.timestamp)}
                    </td>
                    <td className="px-2 py-2">
                      <LogLevelBadge level={log.level} />
                    </td>
                    <td className="truncate px-2 py-2 text-fg">{log.serviceName}</td>
                    <td className="truncate px-2 py-2 font-mono text-[11px] text-fg-muted">
                      {log.source ?? '—'}
                    </td>
                    <td className="truncate px-2 py-2 font-mono text-[12px] text-fg">
                      {log.message}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 text-right font-mono text-[11px] text-fg-secondary">
                      {typeof log.durationMs === 'number' ? `${log.durationMs}ms` : '—'}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        aria-label="Copy log message"
                        onClick={(e) => {
                          e.stopPropagation();
                          void navigator.clipboard?.writeText(log.message);
                          pushToast({ variant: 'success', title: 'Message copied' });
                        }}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="divide-y divide-border-subtle md:hidden">
            {mergedLogs.map((log) => (
              <button
                key={log.id}
                type="button"
                onClick={() => setSelectedLog(log)}
                className="block w-full space-y-1.5 px-3.5 py-3 text-left transition-colors hover:bg-elevated/40"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <LogLevelBadge level={log.level} />
                    <span className="truncate text-xs font-medium text-fg">{log.serviceName}</span>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-fg-muted">
                    {formatLogTimestamp(log.timestamp)}
                  </span>
                </div>
                <p className="line-clamp-2 break-words font-mono text-xs text-fg-secondary">
                  {log.message}
                </p>
              </button>
            ))}
          </div>

          {nextCursor ? (
            <div className="border-t border-border-subtle p-3 text-center">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={loadingOlder}
                onClick={() => void loadOlder()}
              >
                {loadingOlder ? 'Loading…' : 'Load older logs'}
              </Button>
            </div>
          ) : null}
        </Card>
      )}

      <LogDetailDrawer
        log={selectedLog}
        open={Boolean(selectedLog)}
        onOpenChange={(open) => {
          if (!open) setSelectedLog(null);
        }}
        onFilterByRequestId={(requestId) => {
          setShowAdvanced(true);
          setFilters((prev) => ({ ...prev, requestId, traceId: '' }));
        }}
        onFilterByTraceId={(traceId) => {
          setShowAdvanced(true);
          setFilters((prev) => ({ ...prev, traceId, requestId: '' }));
        }}
      />
    </div>
  );
}
