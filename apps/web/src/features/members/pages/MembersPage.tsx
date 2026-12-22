import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MoreHorizontal, Plus, Shield, Trash2, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { EmptyState } from '@/components/feedback/EmptyState';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { SearchInput } from '@/components/forms/SearchInput';
import { PageHeader } from '@/components/layout/PageHeader';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { membersApi } from '@/features/members/api/members.api';
import { AddMemberDialog } from '@/features/members/components/AddMemberDialog';
import { ChangeRoleDialog } from '@/features/members/components/ChangeRoleDialog';
import { useWorkspaceContext } from '@/features/workspaces/hooks/useWorkspaceContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { getDomainErrorMessage } from '@/lib/api/error-messages';
import { getRoleBadgeClass, PERMISSIONS, ROLE_LABELS } from '@/lib/permissions/permissions';
import { queryKeys } from '@/lib/query/query-client';
import { formatDate, getInitials } from '@/lib/utils/format';
import { cn } from '@/lib/utils';
import { useUiStore } from '@/stores/ui-store';
import type { WorkspaceMemberDto, WorkspaceRole } from '@/types/domain';

export default function MembersPage() {
  const { workspaceId = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const pushToast = useUiStore((s) => s.pushToast);
  const { user, isVerified } = useAuth();
  const userId = user?.id ?? null;
  const { activeWorkspace, workspaces, selectWorkspace, can } = useWorkspaceContext();

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);
  const [roleFilter, setRoleFilter] = useState<'ALL' | WorkspaceRole>('ALL');
  const [cursorStack, setCursorStack] = useState<(string | null)[]>([null]);
  const [addOpen, setAddOpen] = useState(false);
  const [roleTarget, setRoleTarget] = useState<WorkspaceMemberDto | null>(null);
  const [removeTarget, setRemoveTarget] = useState<WorkspaceMemberDto | null>(null);

  const currentCursor = cursorStack[cursorStack.length - 1] ?? null;

  useEffect(() => {
    setCursorStack([null]);
  }, [workspaceId, debouncedSearch, roleFilter]);

  const query = useQuery({
    queryKey:
      userId && workspaceId
        ? queryKeys.workspaces.memberList(userId, workspaceId, {
            limit: 20,
            cursor: currentCursor,
            search: debouncedSearch,
            role: roleFilter === 'ALL' ? undefined : roleFilter,
          })
        : ['members', 'none'],
    queryFn: ({ signal }) =>
      membersApi.list(workspaceId, {
        limit: 20,
        cursor: currentCursor,
        search: debouncedSearch || undefined,
        role: roleFilter === 'ALL' ? undefined : roleFilter,
        signal,
      }),
    enabled: Boolean(userId && isVerified && workspaceId),
  });

  const removeMutation = useMutation({
    mutationFn: (member: WorkspaceMemberDto) => membersApi.remove(workspaceId, member.id),
    onSuccess: (_res, member) => {
      if (userId) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.workspaces.members(userId, workspaceId),
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.workspaces.detail(userId, workspaceId),
        });
        if (member.userId === userId) {
          queryClient.removeQueries({ queryKey: ['u', userId, 'workspaces', workspaceId] });
          void queryClient.invalidateQueries({ queryKey: queryKeys.workspaces.root(userId) });
          const next = workspaces.find((w) => w.id !== workspaceId) ?? null;
          selectWorkspace(next?.id ?? null);
          navigate(next ? `/workspaces/${next.id}` : '/workspaces', { replace: true });
        }
      }
      pushToast({
        title: 'Member removed',
        description: `${member.fullName} no longer has access to this workspace.`,
        variant: 'success',
      });
      setRemoveTarget(null);
    },
    onError: (err) => {
      pushToast({
        title: 'Could not remove member',
        description: getDomainErrorMessage(err),
        variant: 'error',
      });
      setRemoveTarget(null);
    },
  });

  const canAdd = can(PERMISSIONS.MEMBER_ADD);
  const canUpdateRole = can(PERMISSIONS.MEMBER_UPDATE_ROLE);
  const canRemove = can(PERMISSIONS.MEMBER_REMOVE);
  const members = query.data?.data ?? [];
  const pagination = query.data?.pagination;
  const hasFilters = Boolean(debouncedSearch || roleFilter !== 'ALL');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Members"
        description={
          activeWorkspace
            ? `People and roles with access to ${activeWorkspace.name}.`
            : 'Manage workspace members and role permissions.'
        }
        actions={
          canAdd ? (
            <Button type="button" size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add member
            </Button>
          ) : null
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <SearchInput
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search members…"
          className="w-full sm:w-72"
        />
        <Select
          value={roleFilter}
          onValueChange={(value) => setRoleFilter(value as 'ALL' | WorkspaceRole)}
        >
          <SelectTrigger aria-label="Filter by role" className="w-full sm:w-44">
            <SelectValue placeholder="All roles" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All roles</SelectItem>
            <SelectItem value="ADMIN">Admin</SelectItem>
            <SelectItem value="DEVELOPER">Developer</SelectItem>
            <SelectItem value="VIEWER">Viewer</SelectItem>
          </SelectContent>
        </Select>
        {hasFilters ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearch('');
              setRoleFilter('ALL');
            }}
          >
            Clear filters
          </Button>
        ) : null}
      </div>

      {query.isLoading ? (
        <LoadingState label="Loading members…" rows={4} />
      ) : query.isError ? (
        <ErrorState
          title="Could not load members"
          description={getDomainErrorMessage(query.error)}
          onRetry={() => {
            void query.refetch();
          }}
        />
      ) : members.length === 0 ? (
        <EmptyState
          icon={Users}
          title={hasFilters ? 'No matching members' : 'No members found'}
          description={
            hasFilters
              ? 'Try adjusting your search or role filter.'
              : 'Add verified TracePilot accounts to collaborate in this workspace.'
          }
          action={
            hasFilters ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setSearch('');
                  setRoleFilter('ALL');
                }}
              >
                Clear filters
              </Button>
            ) : canAdd ? (
              <Button type="button" onClick={() => setAddOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add member
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          {/* Mobile stacked card view (zero horizontal scroll) */}
          <div className="space-y-3 md:hidden">
            {members.map((member) => {
              const isSelf = member.userId === userId;
              return (
                <Card key={member.id} className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar className="h-9 w-9 shrink-0">
                        <AvatarFallback className="bg-brand-mint/12 text-xs text-brand-mint">
                          {getInitials(member.fullName)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-medium text-fg">{member.fullName}</span>
                          {isSelf ? (
                            <span className="rounded border border-brand-mint/35 bg-brand-mint/10 px-1.5 py-0.5 text-[10px] font-medium text-brand-mint">
                              You
                            </span>
                          ) : null}
                        </div>
                        <div className="truncate text-xs text-fg-secondary">{member.email}</div>
                      </div>
                    </div>
                    {canUpdateRole || canRemove ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Actions for ${member.fullName}`}
                          >
                            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {canUpdateRole ? (
                            <DropdownMenuItem onSelect={() => setRoleTarget(member)}>
                              <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                              Change role
                            </DropdownMenuItem>
                          ) : null}
                          {canRemove ? (
                            <DropdownMenuItem
                              onSelect={() => setRemoveTarget(member)}
                              className="text-status-critical focus:text-status-critical"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              Remove member
                            </DropdownMenuItem>
                          ) : null}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : null}
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-border-subtle pt-2.5 text-xs">
                    <span
                      className={cn(
                        'inline-flex items-center rounded border px-2 py-0.5 font-medium',
                        getRoleBadgeClass(member.role),
                      )}
                    >
                      {ROLE_LABELS[member.role]}
                    </span>
                    <span className="text-fg-secondary">Joined {formatDate(member.joinedAt)}</span>
                  </div>
                </Card>
              );
            })}
          </div>

          <Card className="hidden overflow-hidden md:block">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-left text-sm">
                <thead className="border-b border-border-subtle bg-elevated/50 text-xs font-medium text-fg-secondary">
                  <tr>
                    <th className="px-4 py-3">Member</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">Joined</th>
                    {canUpdateRole || canRemove ? (
                      <th className="px-4 py-3 text-right">Actions</th>
                    ) : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {members.map((member) => {
                    const isSelf = member.userId === userId;
                    return (
                      <tr
                        key={member.id}
                        className="transition-colors duration-100 hover:bg-elevated/35"
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <Avatar className="h-8 w-8 shrink-0">
                              <AvatarFallback className="bg-brand-mint/12 text-xs text-brand-mint">
                                {getInitials(member.fullName)}
                              </AvatarFallback>
                            </Avatar>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="truncate font-medium text-fg">
                                  {member.fullName}
                                </span>
                                {isSelf ? (
                                  <span className="rounded border border-brand-mint/35 bg-brand-mint/10 px-1.5 py-0.5 text-[10px] font-medium text-brand-mint">
                                    You
                                  </span>
                                ) : null}
                              </div>
                              <div className="truncate text-xs text-fg-secondary">
                                {member.email}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={cn(
                              'inline-flex items-center rounded border px-2 py-0.5 text-xs font-medium',
                              getRoleBadgeClass(member.role),
                            )}
                          >
                            {ROLE_LABELS[member.role]}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs text-fg-secondary">
                          {formatDate(member.joinedAt)}
                        </td>
                        {canUpdateRole || canRemove ? (
                          <td className="px-4 py-3 text-right">
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  aria-label={`Actions for ${member.fullName}`}
                                >
                                  <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                {canUpdateRole ? (
                                  <DropdownMenuItem onSelect={() => setRoleTarget(member)}>
                                    <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                                    Change role
                                  </DropdownMenuItem>
                                ) : null}
                                {canRemove ? (
                                  <DropdownMenuItem
                                    onSelect={() => setRemoveTarget(member)}
                                    className="text-status-critical focus:text-status-critical"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                    Remove member
                                  </DropdownMenuItem>
                                ) : null}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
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

      <AddMemberDialog workspaceId={workspaceId} open={addOpen} onOpenChange={setAddOpen} />

      <ChangeRoleDialog
        workspaceId={workspaceId}
        member={roleTarget}
        open={Boolean(roleTarget)}
        onOpenChange={(open) => {
          if (!open) setRoleTarget(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(removeTarget)}
        onOpenChange={(open) => {
          if (!open) setRemoveTarget(null);
        }}
        title={`Remove "${removeTarget?.fullName ?? ''}"?`}
        description="They will immediately lose access to this workspace and all of its projects and environments."
        confirmLabel="Remove member"
        destructive
        onConfirm={() => {
          if (removeTarget) {
            removeMutation.mutate(removeTarget);
          }
        }}
      />
    </div>
  );
}
