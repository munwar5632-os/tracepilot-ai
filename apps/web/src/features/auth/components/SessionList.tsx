import { Laptop, LogOut, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import type { SessionInfo } from '@/features/auth/types/auth.types';

interface SessionListProps {
  sessions: SessionInfo[];
  revokingId: string | null;
  onRevoke: (session: SessionInfo) => void;
}

function formatTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

export function SessionList({ sessions, revokingId, onRevoke }: SessionListProps) {
  const [target, setTarget] = useState<SessionInfo | null>(null);

  return (
    <>
      <div className="divide-y divide-border-subtle rounded-lg border border-border-subtle bg-surface">
        {sessions.map((session) => (
          <div
            key={session.id}
            className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex min-w-0 items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border-subtle bg-elevated text-fg-secondary">
                <Laptop className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-sm font-medium text-fg">
                    {session.deviceName || 'Web Client'}
                  </span>
                  {session.isCurrent ? <Badge variant="mint">Current device</Badge> : null}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-secondary">
                  <span>Signed in: {formatTimestamp(session.createdAt)}</span>
                  <span>Last active: {formatTimestamp(session.lastActivityAt)}</span>
                  <span>Expires: {formatTimestamp(session.expiresAt)}</span>
                </div>
              </div>
            </div>

            <Button
              type="button"
              variant={session.isCurrent ? 'outline' : 'ghost'}
              size="sm"
              disabled={revokingId === session.id}
              onClick={() => setTarget(session)}
              className="shrink-0 self-start sm:self-center"
            >
              {session.isCurrent ? (
                <>
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Sign out
                </>
              ) : (
                <>
                  <Trash2 className="h-3.5 w-3.5 text-status-critical" aria-hidden="true" />
                  Revoke
                </>
              )}
            </Button>
          </div>
        ))}
      </div>

      {sessions.length === 0 ? (
        <Card className="p-6 text-center text-sm text-fg-secondary">No active sessions found.</Card>
      ) : null}

      <ConfirmDialog
        open={Boolean(target)}
        onOpenChange={(open) => {
          if (!open) setTarget(null);
        }}
        title={target?.isCurrent ? 'Sign out of this device?' : 'Revoke this session?'}
        description={
          target?.isCurrent
            ? 'You will be signed out immediately and returned to the sign-in screen.'
            : 'That device will lose access on its next request and must sign in again.'
        }
        confirmLabel={target?.isCurrent ? 'Sign out' : 'Revoke session'}
        destructive={!target?.isCurrent}
        onConfirm={() => {
          if (target) onRevoke(target);
        }}
      />
    </>
  );
}
