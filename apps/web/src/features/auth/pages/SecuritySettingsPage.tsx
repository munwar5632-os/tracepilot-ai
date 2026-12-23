import { LogOut, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { StatusBadge } from '@/components/data-display/StatusBadge';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { PageHeader } from '@/components/layout/PageHeader';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { SessionList } from '@/features/auth/components/SessionList';
import { NotificationPreferencesCard } from '@/features/notifications/components/NotificationPreferencesCard';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { useRevokeSession, useSessions } from '@/features/auth/hooks/useSessions';
import type { SessionInfo } from '@/features/auth/types/auth.types';
import { getFriendlyErrorMessage } from '@/lib/api/api-error';
import { useUiStore } from '@/stores/ui-store';

export default function SecuritySettingsPage() {
  const navigate = useNavigate();
  const pushToast = useUiStore((s) => s.pushToast);
  const { user, logout, logoutAll } = useAuth();
  const { data: sessions, isLoading, isError, error, refetch } = useSessions();
  const revokeMutation = useRevokeSession();
  const [confirmLogoutAll, setConfirmLogoutAll] = useState(false);
  const [signingOutAll, setSigningOutAll] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const handleRevoke = async (session: SessionInfo) => {
    setRevokingId(session.id);
    try {
      await revokeMutation.mutateAsync({ sessionId: session.id, isCurrent: session.isCurrent });
      if (session.isCurrent) {
        pushToast({
          title: 'Signed out',
          description: 'Your current session ended.',
          variant: 'success',
        });
        navigate('/login', { replace: true });
      } else {
        pushToast({
          title: 'Session revoked',
          description: 'The device must sign in again.',
          variant: 'success',
        });
      }
    } catch (err) {
      pushToast({
        title: 'Failed to revoke session',
        description: getFriendlyErrorMessage(err),
        variant: 'error',
      });
    } finally {
      setRevokingId(null);
    }
  };

  const handleLogoutCurrent = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const handleLogoutAll = async () => {
    setSigningOutAll(true);
    try {
      await logoutAll();
      pushToast({
        title: 'Signed out of all devices',
        description: 'All active sessions have been revoked.',
        variant: 'success',
      });
      navigate('/login', { replace: true });
    } catch (err) {
      pushToast({
        title: 'Could not revoke all sessions',
        description: getFriendlyErrorMessage(err),
        variant: 'error',
      });
    } finally {
      setSigningOutAll(false);
    }
  };

  return (
    <div className="space-y-8">
      <PageHeader
        title="Security & Sessions"
        description="Manage your account verification status and review devices currently signed in to TracePilot AI."
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void handleLogoutCurrent();
            }}
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Sign out
          </Button>
        }
      />

      {/* Account Summary */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-brand-mint/30 bg-brand-mint/12 text-brand-mint">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <CardTitle>{user?.fullName || 'Account'}</CardTitle>
                <CardDescription>{user?.email}</CardDescription>
              </div>
            </div>
            <StatusBadge
              status={user?.emailVerified ? 'healthy' : 'pending'}
              label={user?.emailVerified ? 'Email verified' : 'Verification pending'}
            />
          </div>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-4 text-[13px] text-fg-secondary">
          <span>
            Review devices signed in to your account and end any session you do not recognize.
          </span>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={signingOutAll}
            onClick={() => setConfirmLogoutAll(true)}
          >
            Sign out all devices
          </Button>
        </CardContent>
      </Card>

      {/* Active Sessions */}
      <section className="space-y-4">
        <SectionHeader
          title="Active sessions"
          description="Revoke any unrecognized device to end its access immediately."
        />

        {isLoading ? (
          <LoadingState label="Loading active sessions…" rows={3} />
        ) : isError ? (
          <ErrorState
            title="Could not load sessions"
            description={getFriendlyErrorMessage(error)}
            onRetry={() => {
              void refetch();
            }}
          />
        ) : (
          <SessionList
            sessions={sessions ?? []}
            revokingId={revokingId}
            onRevoke={(s) => {
              void handleRevoke(s);
            }}
          />
        )}
      </section>

      <NotificationPreferencesCard />

      <ConfirmDialog
        open={confirmLogoutAll}
        onOpenChange={setConfirmLogoutAll}
        title="Sign out of all devices?"
        description="Every active session — including this browser — will be revoked immediately. You will need to sign in again."
        confirmLabel="Sign out all devices"
        destructive
        onConfirm={() => {
          void handleLogoutAll();
        }}
      />
    </div>
  );
}
