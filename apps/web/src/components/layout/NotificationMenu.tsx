import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useAuth } from '@/features/auth/hooks/useAuth';
import {
  notificationsApi,
  type NotificationDto,
  type NotificationSeverity,
} from '@/features/notifications/api/notifications.api';

function severityDotClass(severity: NotificationSeverity): string {
  switch (severity) {
    case 'CRITICAL':
      return 'bg-red-500';
    case 'HIGH':
      return 'bg-orange-500';
    case 'MEDIUM':
      return 'bg-amber-400';
    case 'LOW':
      return 'bg-sky-400';
    default:
      return 'bg-emerald-500';
  }
}

export function NotificationMenu() {
  const { isVerified } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const listQuery = useQuery({
    queryKey: ['notifications', 'menu'],
    enabled: isVerified,
    refetchInterval: 20_000,
    queryFn: ({ signal }) => notificationsApi.list({ limit: 6 }, signal),
  });

  const unreadCount = listQuery.data?.data?.unreadCount ?? 0;
  const items = listQuery.data?.data?.items ?? [];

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

  const handleOpenItem = (item: NotificationDto) => {
    if (!item.readAt) markReadMutation.mutate(item.id);
    if (item.linkUrl) navigate(item.linkUrl);
  };

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Notifications"
              className="relative"
            >
              <Bell className="h-4 w-4 text-fg-secondary" aria-hidden="true" />
              {unreadCount > 0 ? (
                <span
                  data-testid="notification-unread-badge"
                  className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-semibold text-white"
                >
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              ) : null}
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Notifications</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-80">
        <div className="flex items-center justify-between px-2.5 py-1.5">
          <DropdownMenuLabel className="p-0">
            Notifications{unreadCount > 0 ? ` (${unreadCount})` : ''}
          </DropdownMenuLabel>
          {unreadCount > 0 ? (
            <button
              type="button"
              onClick={() => markAllMutation.mutate()}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-brand-mint hover:underline"
            >
              <CheckCheck className="h-3 w-3" />
              Mark all read
            </button>
          ) : null}
        </div>
        <DropdownMenuSeparator />

        {items.length === 0 ? (
          <div className="px-2.5 py-5 text-center">
            <p className="text-xs font-medium text-fg">No notifications</p>
            <p className="mt-1 text-[11px] leading-relaxed text-fg-secondary">
              Incident and AI investigation alerts will appear here.
            </p>
          </div>
        ) : (
          <div className="max-h-72 divide-y divide-border-subtle overflow-y-auto">
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleOpenItem(item)}
                className={`flex w-full items-start gap-2.5 px-2.5 py-2.5 text-left transition-colors hover:bg-elevated ${
                  !item.readAt ? 'bg-brand-mint/5' : ''
                }`}
              >
                <span
                  className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${severityDotClass(item.severity)}`}
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-1 text-xs font-medium text-fg">{item.title}</p>
                  <p className="mt-0.5 line-clamp-2 text-[11px] text-fg-secondary">
                    {item.message}
                  </p>
                  <p className="mt-1 text-[10px] text-fg-muted">
                    {new Date(item.createdAt).toLocaleString()}
                  </p>
                </div>
              </button>
            ))}
          </div>
        )}

        <DropdownMenuSeparator />
        <button
          type="button"
          onClick={() => navigate('/notifications')}
          className="w-full py-2 text-center text-xs font-medium text-brand-mint hover:bg-elevated"
        >
          View all notifications
        </button>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
