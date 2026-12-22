import { useQuery } from '@tanstack/react-query';
import type { DependencyCheck } from '@tracepilot/shared-types';
import {
  Activity,
  Cpu,
  Database,
  Layers,
  RefreshCw,
  Server,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { StatusBadge, type OperationalStatus } from '@/components/data-display/StatusBadge';
import { ErrorState } from '@/components/feedback/ErrorState';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { fetchReadiness } from '@/lib/api/readiness';
import { webEnv } from '@/lib/env';
import { queryKeys } from '@/lib/query/query-client';
import { cn } from '@/lib/utils';

const isDev = import.meta.env.DEV;

function toOperationalStatus(check?: DependencyCheck): OperationalStatus {
  if (!check) return 'unknown';
  if (check.status === 'up') return 'healthy';
  if (check.status === 'disabled') return 'unknown';
  if (!check.required) return 'degraded';
  return check.status === 'down' ? 'unhealthy' : 'critical';
}

interface DependencyCardProps {
  title: string;
  description: string;
  icon: typeof Database;
  check?: DependencyCheck;
  isLoading: boolean;
  isDisconnected: boolean;
  accent?: 'default' | 'ai';
}

function DependencyCard({
  title,
  description,
  icon: Icon,
  check,
  isLoading,
  isDisconnected,
  accent = 'default',
}: DependencyCardProps) {
  const status: OperationalStatus = isDisconnected ? 'critical' : toOperationalStatus(check);
  const label = isDisconnected
    ? 'Unreachable'
    : check?.status === 'disabled'
      ? 'Disabled'
      : check && !check.required && check.status !== 'up'
        ? 'Unavailable (Optional)'
        : check?.status === 'up'
          ? 'Operational'
          : undefined;

  return (
    <Card className={cn('p-5', accent === 'ai' && 'border-ai-purple/30')}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div
            className={cn(
              'flex h-9 w-9 shrink-0 items-center justify-center rounded-md border',
              accent === 'ai'
                ? 'border-ai-purple/30 bg-ai-purple/12 text-ai-purple'
                : 'border-border-subtle bg-elevated text-brand-mint',
            )}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-fg">{title}</h2>
            <p className="truncate text-xs text-fg-secondary">{description}</p>
          </div>
        </div>
        {isLoading ? (
          <Skeleton className="h-5 w-20 shrink-0" />
        ) : (
          <StatusBadge status={status} label={label} className="shrink-0" />
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-3 text-xs text-fg-secondary">
        {isLoading ? (
          <Skeleton className="h-4 w-32" />
        ) : isDisconnected || !check ? (
          <span className="text-status-critical">Waiting for backend response</span>
        ) : (
          <>
            <span className="font-mono tabular-nums">Latency: {check.latencyMs} ms</span>
            {check.version ? (
              <span className="font-mono text-brand-mint">v{check.version}</span>
            ) : isDev && check.message ? (
              <span className="max-w-[240px] truncate text-fg-secondary" title={check.message}>
                {check.message}
              </span>
            ) : (
              <span>{check.required ? 'Required' : 'Optional'}</span>
            )}
          </>
        )}
      </div>
    </Card>
  );
}

export default function SystemStatusPage() {
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [recovered, setRecovered] = useState(false);
  const hadFailureRef = useRef(false);

  const { data, isLoading, isFetching, isError, error, refetch } = useQuery({
    queryKey: queryKeys.systemReadiness,
    queryFn: fetchReadiness,
    refetchInterval: autoRefresh ? 15000 : false,
    retry: 0,
  });

  const coreReady = data?.httpStatus === 200 && data.data.status === 'ok';
  const deps = data?.data.dependencies;
  const modelState = deps?.aiService.modelState;
  const ollamaCheck: DependencyCheck | undefined =
    deps && (modelState || deps.aiService.status !== 'up')
      ? {
          status:
            deps.aiService.status === 'disabled' || modelState === 'ai_disabled'
              ? 'disabled'
              : modelState === 'model_ready' || modelState === 'model_missing'
                ? 'up'
                : 'unavailable',
          required: false,
          latencyMs: deps.aiService.latencyMs,
        }
      : undefined;

  useEffect(() => {
    if (isError || (data && !coreReady)) {
      hadFailureRef.current = true;
      setRecovered(false);
    } else if (coreReady && hadFailureRef.current) {
      hadFailureRef.current = false;
      setRecovered(true);
    }
  }, [isError, data, coreReady]);

  const lastChecked = data?.fetchedAt
    ? new Date(data.fetchedAt).toLocaleString()
    : 'Not yet checked';

  return (
    <div className="space-y-6">
      <PageHeader
        title="System Status"
        description={
          isDev
            ? `Real-time readiness monitor connected to ${webEnv.apiUrl}/readyz.`
            : 'Real-time platform health across required and optional dependencies.'
        }
        badge={
          <Badge variant="neutral" className="font-mono uppercase">
            {webEnv.appEnv}
          </Badge>
        }
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <Switch
                id="auto-refresh-toggle"
                checked={autoRefresh}
                onCheckedChange={setAutoRefresh}
              />
              <Label htmlFor="auto-refresh-toggle" className="cursor-pointer text-fg-secondary">
                Auto-refresh (15s)
              </Label>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                void refetch();
              }}
              disabled={isFetching}
              aria-label="Refresh system status"
            >
              <RefreshCw
                className={cn('h-3.5 w-3.5', isFetching && 'animate-spin')}
                aria-hidden="true"
              />
              {isFetching ? 'Checking…' : 'Refresh'}
            </Button>
          </div>
        }
      />

      {/* Overall status banner */}
      <section aria-live="polite">
        {isLoading ? (
          <Card className="space-y-2 p-5">
            <Skeleton className="h-5 w-60" />
            <Skeleton className="h-4 w-96 max-w-full" />
          </Card>
        ) : isError ? (
          <ErrorState
            title="Backend API Disconnected"
            description={
              isDev
                ? `Could not reach ${webEnv.apiUrl}/readyz. ${error instanceof Error ? error.message : 'Ensure apps/api is running.'}`
                : 'The platform API is currently unreachable. Please try again shortly.'
            }
            retryLabel="Retry connection"
            onRetry={() => {
              void refetch();
            }}
          />
        ) : coreReady ? (
          <Card className="border-status-healthy/30 bg-status-healthy/10 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status="healthy" label="Core Platform Ready" />
                  {recovered ? <Badge variant="mint">Recovered</Badge> : null}
                  {isDev ? <Badge variant="neutral">HTTP 200</Badge> : null}
                </div>
                <p className="text-xs leading-relaxed text-fg-secondary">
                  Express API, PostgreSQL, pgvector, and Redis passed live readiness checks.
                  {deps?.aiService.status !== 'up'
                    ? ' Optional AI service is currently unavailable; core monitoring remains operational.'
                    : ' Optional FastAPI AI service is also online.'}
                </p>
              </div>
              <span className="font-mono text-xs tabular-nums text-fg-secondary">
                Uptime: {data.data.uptimeSeconds.toFixed(1)}s
              </span>
            </div>
          </Card>
        ) : (
          <Card className="border-status-critical/35 bg-status-critical/10 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status="critical" label="Core Dependencies Degraded" />
                  <Badge variant="critical">HTTP {data?.httpStatus}</Badge>
                </div>
                <p className="text-xs leading-relaxed text-fg-secondary">
                  One or more required dependencies failed readiness checks. Inspect the dependency
                  cards below and retry after resolving the outage.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-mono text-xs tabular-nums text-fg-secondary">
                  Uptime: {data?.data.uptimeSeconds.toFixed(1)}s
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    void refetch();
                  }}
                >
                  Retry
                </Button>
              </div>
            </div>
          </Card>
        )}
      </section>

      {/* Dependency grid */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <DependencyCard
          title="Express Backend API"
          description={isDev ? webEnv.apiUrl : 'Core REST & WebSocket API'}
          icon={isError ? WifiOff : Server}
          check={
            data
              ? {
                  status: 'up',
                  required: true,
                  latencyMs: 0,
                  message: `HTTP ${data.httpStatus}`,
                }
              : isError
                ? {
                    status: 'down',
                    required: true,
                    latencyMs: 0,
                    message: 'Connection failed',
                  }
                : undefined
          }
          isLoading={isLoading}
          isDisconnected={isError}
        />

        <DependencyCard
          title="PostgreSQL"
          description="Primary relational database (SELECT 1)"
          icon={Database}
          check={deps?.postgresql}
          isLoading={isLoading}
          isDisconnected={isError}
        />

        <DependencyCard
          title="pgvector Extension"
          description="Vector storage readiness for RAG"
          icon={Layers}
          check={deps?.pgvector}
          isLoading={isLoading}
          isDisconnected={isError}
        />

        <DependencyCard
          title="Redis"
          description="BullMQ queues & rate limiting (PING)"
          icon={Cpu}
          check={deps?.redis}
          isLoading={isLoading}
          isDisconnected={isError}
        />

        <DependencyCard
          title="FastAPI AI Service"
          description="Optional Python 3.12 runtime (non-blocking)"
          icon={Sparkles}
          check={deps?.aiService}
          isLoading={isLoading}
          isDisconnected={isError}
          accent="ai"
        />

        {/* Render Ollama ONLY if the backend actually includes an Ollama check */}
        {ollamaCheck ? (
          <DependencyCard
            title="Ollama Runtime"
            description={
              deps?.aiService.model
                ? `${deps.aiService.model} - ${modelState === 'ai_disabled' ? 'AI disabled' : modelState === 'model_ready' ? 'AI enabled - Model ready' : (modelState?.replaceAll('_', ' ') ?? 'readiness unknown')}`
                : 'Local model readiness unavailable'
            }
            icon={Activity}
            check={ollamaCheck}
            isLoading={isLoading}
            isDisconnected={isError}
            accent="ai"
          />
        ) : null}
      </section>

      <footer className="flex flex-col gap-2 border-t border-border-subtle pt-4 text-xs text-fg-muted sm:flex-row sm:items-center sm:justify-between">
        <span>Last checked: {lastChecked}</span>
        <span className="font-mono">
          {autoRefresh ? 'Auto-refresh: ON (15s)' : 'Auto-refresh: OFF'} · Live backend probes only
        </span>
      </footer>
    </div>
  );
}
