import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ScrollText } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { logsApi, type LogScope } from '@/features/logs/api/logs.api';
import { IngestionCredentialsPanel } from '@/features/logs/components/IngestionCredentialsPanel';
import { LogLevelBadge } from '@/features/logs/components/LogLevelBadge';
import { formatLogTimestamp } from '@/features/logs/utils/log-format';
import type { LogFiltersState } from '@/features/logs/types/log.types';

export function ServiceLogsSection({
  scope,
  serviceId,
  serviceName,
  canReadLogs,
  canReadCredentials,
  canManageCredentials,
}: {
  scope: LogScope;
  serviceId: string;
  serviceName: string;
  canReadLogs: boolean;
  canReadCredentials: boolean;
  canManageCredentials: boolean;
}) {
  const { user } = useAuth();
  const userId = user?.id ?? '';

  const filters: LogFiltersState = {
    range: '1h',
    serviceId,
    levels: [],
    search: '',
    source: '',
    requestId: '',
    traceId: '',
    httpStatusCode: '',
  };

  const logsQuery = useQuery({
    queryKey: ['u', userId, 'svc-logs-preview', scope, serviceId],
    queryFn: ({ signal }) => logsApi.list(scope, filters, null, 8, signal),
    enabled: Boolean(userId && canReadLogs && serviceId),
  });

  const summaryQuery = useQuery({
    queryKey: ['u', userId, 'svc-logs-summary', scope, serviceId],
    queryFn: ({ signal }) => logsApi.summary(scope, filters, signal),
    enabled: Boolean(userId && canReadLogs && serviceId),
  });

  const recentLogs = logsQuery.data?.data.items ?? [];
  const counts = summaryQuery.data?.data.counts;
  const allLogsHref = `/workspaces/${scope.workspaceId}/projects/${scope.projectId}/environments/${scope.environmentId}/logs?serviceId=${serviceId}`;

  return (
    <div className="space-y-4">
      {canReadLogs ? (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <ScrollText className="h-4 w-4 text-brand-mint" />
                Recent structured logs
              </CardTitle>
              <CardDescription>
                Last hour:{' '}
                <span className="font-mono text-status-critical">
                  {(counts?.ERROR ?? 0) + (counts?.FATAL ?? 0)} errors
                </span>{' '}
                ·{' '}
                <span className="font-mono text-status-degraded">{counts?.WARN ?? 0} warnings</span>{' '}
                · <span className="font-mono text-fg-secondary">{counts?.total ?? 0} total</span>
              </CardDescription>
            </div>
            <Link
              to={allLogsHref}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-subtle bg-surface px-3 text-xs font-medium text-fg transition-colors hover:bg-elevated"
            >
              View all logs
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardHeader>
          <CardContent>
            {logsQuery.isLoading ? (
              <div className="h-24 animate-pulse rounded-md bg-elevated/50" />
            ) : recentLogs.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border-subtle px-4 py-6 text-center text-xs text-fg-muted">
                No logs received from this service in the last hour. Generate an ingestion
                credential below to start shipping structured logs.
              </div>
            ) : (
              <div className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
                {recentLogs.map((log) => (
                  <div
                    key={log.id}
                    className="flex flex-col gap-1.5 px-3 py-2 text-xs sm:flex-row sm:items-center sm:gap-3"
                  >
                    <span className="shrink-0 font-mono text-[11px] text-fg-muted">
                      {formatLogTimestamp(log.timestamp)}
                    </span>
                    <LogLevelBadge level={log.level} className="w-fit shrink-0" />
                    <span className="min-w-0 flex-1 truncate font-mono text-fg">{log.message}</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      {canReadCredentials || canManageCredentials ? (
        <IngestionCredentialsPanel
          scope={scope}
          serviceId={serviceId}
          serviceName={serviceName}
          canManage={canManageCredentials}
        />
      ) : null}
    </div>
  );
}
