import { useQuery } from '@tanstack/react-query';
import { Eye, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { EmptyState } from '@/components/feedback/EmptyState';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { PermissionDenied } from '@/components/feedback/PermissionDenied';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { auditApi } from '@/features/audit/api/audit.api';
import { AuditEventDrawer } from '@/features/audit/components/AuditEventDrawer';
import {
  AUDIT_ACTION_OPTIONS,
  AUDIT_RESOURCE_OPTIONS,
  formatAuditAction,
  formatResourceType,
} from '@/features/audit/utils/audit-format';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { useWorkspaceContext } from '@/features/workspaces/hooks/useWorkspaceContext';
import { getDomainErrorMessage } from '@/lib/api/error-messages';
import { PERMISSIONS } from '@/lib/permissions/permissions';
import { queryKeys } from '@/lib/query/query-client';
import { formatDateTime } from '@/lib/utils/format';
import type { AuditLogDto } from '@/types/domain';

function toIsoBoundary(dateStr: string, endOfDay: boolean): string | undefined {
  if (!dateStr) return undefined;
  return `${dateStr}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`;
}

export default function AuditLogsPage() {
  const { workspaceId = '' } = useParams();
  const { user, isVerified } = useAuth();
  const userId = user?.id ?? null;
  const { activeWorkspace, workspacesQuery, can } = useWorkspaceContext();

  const [actionFilter, setActionFilter] = useState('ALL');
  const [resourceFilter, setResourceFilter] = useState('ALL');
  const [actorFilter, setActorFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [cursorStack, setCursorStack] = useState<(string | null)[]>([null]);
  const [selectedEvent, setSelectedEvent] = useState<AuditLogDto | null>(null);

  const canRead = can(PERMISSIONS.AUDIT_LOG_READ);
  const currentCursor = cursorStack[cursorStack.length - 1] ?? null;

  useEffect(() => {
    setCursorStack([null]);
  }, [workspaceId, actionFilter, resourceFilter, actorFilter, fromDate, toDate]);

  // Never request admin-only audit logs when the current role lacks AUDIT_LOG_READ.
  const query = useQuery({
    queryKey:
      userId && workspaceId
        ? queryKeys.workspaces.auditLogList(userId, workspaceId, {
            limit: 20,
            cursor: currentCursor,
            action: actionFilter === 'ALL' ? undefined : actionFilter,
            resourceType: resourceFilter === 'ALL' ? undefined : resourceFilter,
            actorUserId: actorFilter.trim() || undefined,
            from: toIsoBoundary(fromDate, false),
            to: toIsoBoundary(toDate, true),
          })
        : ['audit', 'none'],
    queryFn: ({ signal }) =>
      auditApi.listForWorkspace(workspaceId, {
        limit: 20,
        cursor: currentCursor,
        action: actionFilter === 'ALL' ? undefined : actionFilter,
        resourceType: resourceFilter === 'ALL' ? undefined : resourceFilter,
        actorUserId: actorFilter.trim() || undefined,
        from: toIsoBoundary(fromDate, false),
        to: toIsoBoundary(toDate, true),
        signal,
      }),
    enabled: Boolean(userId && isVerified && workspaceId && canRead),
  });

  if (workspacesQuery.isLoading) {
    return <LoadingState label="Checking permissions…" rows={3} />;
  }

  if (!canRead) {
    return (
      <PermissionDenied
        title="Admin access required"
        description="Workspace activity logs are restricted to workspace Admins."
      />
    );
  }

  const events = query.data?.data ?? [];
  const pagination = query.data?.pagination;
  const hasFilters = Boolean(
    actionFilter !== 'ALL' || resourceFilter !== 'ALL' || actorFilter.trim() || fromDate || toDate,
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit logs"
        description={
          activeWorkspace
            ? `Chronological activity history for ${activeWorkspace.name}.`
            : 'Review workspace activity events.'
        }
      />

      <Card className="p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-6">
          <div className="space-y-1">
            <Label htmlFor="audit-action-filter" className="text-xs text-fg-secondary">
              Action
            </Label>
            <Select value={actionFilter} onValueChange={setActionFilter}>
              <SelectTrigger id="audit-action-filter">
                <SelectValue placeholder="All actions" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All actions</SelectItem>
                {AUDIT_ACTION_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label htmlFor="audit-resource-filter" className="text-xs text-fg-secondary">
              Resource
            </Label>
            <Select value={resourceFilter} onValueChange={setResourceFilter}>
              <SelectTrigger id="audit-resource-filter">
                <SelectValue placeholder="All resources" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All resources</SelectItem>
                {AUDIT_RESOURCE_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label htmlFor="audit-actor-filter" className="text-xs text-fg-secondary">
              Actor ID
            </Label>
            <Input
              id="audit-actor-filter"
              placeholder="User UUID…"
              value={actorFilter}
              onChange={(e) => setActorFilter(e.target.value)}
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="audit-from-date" className="text-xs text-fg-secondary">
              From date
            </Label>
            <Input
              id="audit-from-date"
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="audit-to-date" className="text-xs text-fg-secondary">
              To date
            </Label>
            <Input
              id="audit-to-date"
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
          </div>

          <div className="flex items-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-10 w-full"
              disabled={!hasFilters}
              onClick={() => {
                setActionFilter('ALL');
                setResourceFilter('ALL');
                setFromDate('');
                setToDate('');
              }}
            >
              Clear filters
            </Button>
          </div>
        </div>
      </Card>

      {query.isLoading ? (
        <LoadingState label="Loading activity logs…" rows={5} />
      ) : query.isError ? (
        <ErrorState
          title="Could not load audit logs"
          description={getDomainErrorMessage(query.error)}
          onRetry={() => {
            void query.refetch();
          }}
        />
      ) : events.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title={hasFilters ? 'No matching events' : 'No audit events yet'}
          description={
            hasFilters
              ? 'No workspace activity matched the active filters.'
              : 'Changes to workspace settings, members, projects, and environments appear here.'
          }
          action={
            hasFilters ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setActionFilter('ALL');
                  setResourceFilter('ALL');
                  setFromDate('');
                  setToDate('');
                }}
              >
                Clear filters
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead className="border-b border-border-subtle bg-elevated/50 text-xs font-medium text-fg-secondary">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Actor</th>
                    <th className="px-4 py-3">Action</th>
                    <th className="px-4 py-3">Resource</th>
                    <th className="px-4 py-3 text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {events.map((event) => (
                    <tr
                      key={event.id}
                      className="transition-colors duration-100 hover:bg-elevated/35"
                    >
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-fg-secondary">
                        <span title={event.createdAt}>{formatDateTime(event.createdAt)}</span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="max-w-[200px] truncate text-[13px] font-medium text-fg">
                          {event.actor?.fullName ?? 'System'}
                        </div>
                        {event.actor?.email ? (
                          <div className="max-w-[200px] truncate text-xs text-fg-muted">
                            {event.actor.email}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-[13px] font-medium text-fg">
                        {formatAuditAction(event.action)}
                      </td>
                      <td className="px-4 py-3 text-xs text-fg-secondary">
                        {formatResourceType(event.resourceType)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setSelectedEvent(event)}
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          View
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {cursorStack.length > 1 || pagination?.hasMore ? (
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={cursorStack.length <= 1}
                onClick={() => setCursorStack((prev) => prev.slice(0, -1))}
              >
                Previous
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!pagination?.hasMore || !pagination?.nextCursor}
                onClick={() => {
                  if (pagination?.nextCursor) {
                    setCursorStack((prev) => [...prev, pagination.nextCursor]);
                  }
                }}
              >
                Next
              </Button>
            </div>
          ) : null}
        </>
      )}

      <AuditEventDrawer
        event={selectedEvent}
        open={Boolean(selectedEvent)}
        onOpenChange={(open) => {
          if (!open) setSelectedEvent(null);
        }}
      />
    </div>
  );
}
