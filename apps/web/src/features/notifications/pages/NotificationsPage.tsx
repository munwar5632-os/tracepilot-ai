import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Check, CheckCheck, ExternalLink, Settings } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { LoadingState } from '@/components/feedback/LoadingState';
import { EmptyState } from '@/components/feedback/EmptyState';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  notificationsApi,
  type NotificationSeverity,
} from '@/features/notifications/api/notifications.api';

function severityVariant(
  severity: NotificationSeverity,
): 'critical' | 'warning' | 'info' | 'neutral' {
  switch (severity) {
    case 'CRITICAL':
    case 'HIGH':
      return 'critical';
    case 'MEDIUM':
      return 'warning';
    case 'LOW':
      return 'info';
    default:
      return 'neutral';
  }
}

const PAGE_SIZE = 15;

export default function NotificationsPage() {
  const queryClient = useQueryClient();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [offset, setOffset] = useState(0);

  const listQuery = useQuery({
    queryKey: ['notifications', 'page', { unreadOnly, offset }],
    queryFn: ({ signal }) =>
      notificationsApi.list({ limit: PAGE_SIZE, offset, unreadOnly }, signal),
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => notificationsApi.markRead(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const markAllMutation = useMutation({
    mutationFn: () => notificationsApi.markAllRead(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const items = listQuery.data?.data?.items ?? [];
  const total = listQuery.data?.data?.total ?? 0;
  const unreadCount = listQuery.data?.data?.unreadCount ?? 0;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Notifications"
        description="Incident lifecycle alerts and AI investigation status updates."
        actions={
          <div className="flex items-center gap-2">
            <Link
              to="/settings/security"
              className="inline-flex h-8 items-center rounded-md border border-border-subtle bg-canvas px-3 text-xs font-medium text-fg transition-colors hover:bg-elevated"
            >
              <Settings className="mr-1.5 h-3.5 w-3.5" />
              Preferences
            </Link>
            <Button
              variant="outline"
              size="sm"
              disabled={unreadCount === 0 || markAllMutation.isPending}
              onClick={() => markAllMutation.mutate()}
            >
              <CheckCheck className="mr-1.5 h-3.5 w-3.5" />
              Mark all read
            </Button>
          </div>
        }
      />

      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant={!unreadOnly ? 'default' : 'outline'}
          onClick={() => {
            setUnreadOnly(false);
            setOffset(0);
          }}
        >
          All ({total})
        </Button>
        <Button
          size="sm"
          variant={unreadOnly ? 'default' : 'outline'}
          onClick={() => {
            setUnreadOnly(true);
            setOffset(0);
          }}
        >
          Unread ({unreadCount})
        </Button>
      </div>

      {listQuery.isLoading ? (
        <LoadingState label="Loading notifications…" rows={5} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Bell}
          title={unreadOnly ? 'No unread notifications' : 'No notifications yet'}
          description="Alerts from incidents and AI investigations will appear here as they occur."
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-border-subtle bg-surface">
          <div className="divide-y divide-border-subtle">
            {items.map((item) => (
              <div
                key={item.id}
                className={`flex items-start justify-between gap-4 px-4 py-3.5 ${
                  !item.readAt ? 'bg-brand-mint/5' : ''
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={severityVariant(item.severity)}>{item.severity}</Badge>
                    <span className="text-sm font-medium text-fg">{item.title}</span>
                    {!item.readAt ? <Badge variant="ai">Unread</Badge> : null}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-fg-secondary">{item.message}</p>
                  <p className="mt-1 text-[11px] text-fg-muted">
                    {new Date(item.createdAt).toLocaleString()}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {item.linkUrl ? (
                    <Link
                      to={item.linkUrl}
                      className="inline-flex h-8 items-center rounded-md border border-border-subtle bg-canvas px-3 text-xs font-medium text-fg transition-colors hover:bg-elevated"
                    >
                      Open
                      <ExternalLink className="ml-1 h-3 w-3" />
                    </Link>
                  ) : null}
                  {!item.readAt ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={markReadMutation.isPending}
                      onClick={() => markReadMutation.mutate(item.id)}
                    >
                      <Check className="mr-1 h-3.5 w-3.5" />
                      Mark read
                    </Button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {total > PAGE_SIZE ? (
        <div className="flex items-center justify-between text-xs text-fg-secondary">
          <span>
            Showing {offset + 1}–{Math.min(offset + PAGE_SIZE, total)} of {total}
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={offset === 0}
              onClick={() => setOffset((v) => Math.max(0, v - PAGE_SIZE))}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={offset + PAGE_SIZE >= total}
              onClick={() => setOffset((v) => v + PAGE_SIZE)}
            >
              Next
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
