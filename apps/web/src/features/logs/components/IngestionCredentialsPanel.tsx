import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, KeyRound, Plus, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { logsApi, type LogScope } from '@/features/logs/api/logs.api';
import { getDomainErrorMessage } from '@/lib/api/error-messages';
import { webEnv } from '@/lib/env';
import { useUiStore } from '@/stores/ui-store';

export function IngestionCredentialsPanel({
  scope,
  serviceId,
  serviceName,
  canManage,
}: {
  scope: LogScope;
  serviceId: string;
  serviceName: string;
  canManage: boolean;
}) {
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const queryClient = useQueryClient();
  const pushToast = useUiStore((s) => s.pushToast);

  const [createOpen, setCreateOpen] = useState(false);
  const [credName, setCredName] = useState('Default producer');
  const [scopeLogs, setScopeLogs] = useState(true);
  const [scopeMetrics, setScopeMetrics] = useState(true);
  const [revealedSecret, setRevealedSecret] = useState<{ label: string; secret: string } | null>(
    null,
  );
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  const qk = [
    'u',
    userId,
    'creds',
    scope.workspaceId,
    scope.projectId,
    scope.environmentId,
    serviceId,
  ];

  const credsQuery = useQuery({
    queryKey: qk,
    queryFn: ({ signal }) => logsApi.listCredentials(scope, serviceId, signal),
    enabled: Boolean(userId && serviceId),
  });

  const createMutation = useMutation({
    mutationFn: (input: { name: string; scopes: string[] }) =>
      logsApi.createCredential(scope, serviceId, input.name, input.scopes),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: qk });
      setCreateOpen(false);
      setCredName('Default producer');
      setRevealedSecret({ label: res.data.credential.name, secret: res.data.secret });
      setCopiedSecret(false);
      pushToast({ variant: 'success', title: 'Ingestion credential created' });
    },
    onError: (err) => {
      pushToast({
        variant: 'error',
        title: 'Failed to create credential',
        description: getDomainErrorMessage(err),
      });
    },
  });

  const rotateMutation = useMutation({
    mutationFn: (credentialId: string) => logsApi.rotateCredential(scope, serviceId, credentialId),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: qk });
      setRevealedSecret({
        label: `${res.data.credential.name} (rotated)`,
        secret: res.data.secret,
      });
      setCopiedSecret(false);
      pushToast({ variant: 'success', title: 'Credential rotated — old key revoked' });
    },
    onError: (err) => {
      pushToast({
        variant: 'error',
        title: 'Failed to rotate credential',
        description: getDomainErrorMessage(err),
      });
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (credentialId: string) => logsApi.revokeCredential(scope, serviceId, credentialId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: qk });
      pushToast({ variant: 'success', title: 'Ingestion credential revoked' });
    },
    onError: (err) => {
      pushToast({
        variant: 'error',
        title: 'Failed to revoke credential',
        description: getDomainErrorMessage(err),
      });
    },
  });

  const credentials = credsQuery.data?.data.credentials ?? [];
  const ingestUrl = `${(webEnv.apiUrl || 'http://127.0.0.1:4100').replace(/\/+$/, '')}/api/v1/ingest/logs`;
  const psSnippet = `$headers = @{ "X-TracePilot-Key" = "tpk_<your-key-id>_<your-secret>"; "Content-Type" = "application/json" }
$body = @{
  eventId = "evt-$(New-Guid)"
  timestamp = (Get-Date).ToUniversalTime().ToString("o")
  level = "INFO"
  message = "Service check-in from ${serviceName}"
  source = "api"
} | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "${ingestUrl}" -Headers $headers -Body $body`;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="h-4 w-4 text-brand-mint" />
            Log ingestion credentials
          </CardTitle>
          <CardDescription>
            Write-only credentials scoped to this service. Secrets are shown once on creation or
            rotation and never stored in plaintext.
          </CardDescription>
        </div>
        {canManage ? (
          <Button size="sm" onClick={() => setCreateOpen(true)} className="gap-1.5">
            <Plus className="h-3.5 w-3.5" />
            Generate credential
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-4">
        {credsQuery.isLoading ? (
          <div className="h-20 animate-pulse rounded-md bg-elevated/50" />
        ) : credentials.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border-subtle px-4 py-6 text-center text-xs text-fg-muted">
            No ingestion credentials generated yet for this service.
          </div>
        ) : (
          <div className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
            {credentials.map((cred) => {
              const revoked = Boolean(cred.revokedAt);
              return (
                <div
                  key={cred.id}
                  className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-medium text-fg">{cred.name}</span>
                      <Badge variant={revoked ? 'critical' : 'mint'}>
                        {revoked ? 'Revoked' : 'Active'}
                      </Badge>
                      {(cred.scopes ?? ['logs:write']).map((sc) => (
                        <Badge key={sc} variant="neutral" className="font-mono text-[10px]">
                          {sc}
                        </Badge>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-muted">
                      <span className="font-mono text-fg-secondary">{cred.keyPrefix}</span>
                      <span>Created {new Date(cred.createdAt).toLocaleDateString()}</span>
                      <span>
                        Last used:{' '}
                        {cred.lastUsedAt ? new Date(cred.lastUsedAt).toLocaleString() : 'Never'}
                      </span>
                    </div>
                  </div>
                  {canManage && !revoked ? (
                    <div className="flex shrink-0 items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1.5 text-xs"
                        disabled={rotateMutation.isPending}
                        onClick={() => rotateMutation.mutate(cred.id)}
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Rotate
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1.5 text-xs text-status-critical hover:border-status-critical/40 hover:bg-status-critical/10"
                        disabled={revokeMutation.isPending}
                        onClick={() => revokeMutation.mutate(cred.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Revoke
                      </Button>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}

        <div className="space-y-2 rounded-lg border border-border-subtle bg-elevated/30 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-fg-secondary">
              Example PowerShell ingestion request (placeholder key)
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 gap-1.5 text-xs"
              onClick={() => {
                void navigator.clipboard?.writeText(psSnippet);
                setCopiedSnippet(true);
                setTimeout(() => setCopiedSnippet(false), 1500);
              }}
            >
              {copiedSnippet ? (
                <Check className="h-3.5 w-3.5 text-brand-mint" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedSnippet ? 'Copied' : 'Copy snippet'}
            </Button>
          </div>
          <pre className="overflow-x-auto rounded-md bg-canvas p-3 font-mono text-[11px] leading-relaxed text-fg-secondary">
            {psSnippet}
          </pre>
        </div>
      </CardContent>

      {/* Generate Credential Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Generate ingestion credential</DialogTitle>
            <DialogDescription>
              Give this credential a clear label so you can rotate or revoke it later.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const selectedScopes: string[] = [];
              if (scopeLogs) selectedScopes.push('logs:write');
              if (scopeMetrics) selectedScopes.push('metrics:write');
              if (!credName.trim() || selectedScopes.length === 0) return;
              createMutation.mutate({ name: credName.trim(), scopes: selectedScopes });
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="cred-name">Credential name</Label>
              <Input
                id="cred-name"
                value={credName}
                onChange={(e) => setCredName(e.target.value)}
                placeholder="Production log & metrics shipper"
                maxLength={80}
              />
            </div>
            <div className="space-y-2">
              <Label>Permissions (scopes)</Label>
              <div className="flex flex-wrap gap-3 text-xs">
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={scopeLogs}
                    onChange={(e) => setScopeLogs(e.target.checked)}
                  />
                  <span className="font-mono text-fg">logs:write</span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={scopeMetrics}
                    onChange={(e) => setScopeMetrics(e.target.checked)}
                  />
                  <span className="font-mono text-fg">metrics:write</span>
                </label>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  createMutation.isPending || !credName.trim() || (!scopeLogs && !scopeMetrics)
                }
              >
                {createMutation.isPending ? 'Generating…' : 'Generate'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Once-only Secret Reveal Dialog */}
      <Dialog
        open={Boolean(revealedSecret)}
        onOpenChange={(open) => {
          if (!open) setRevealedSecret(null);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-status-degraded" />
              Save your ingestion credential now
            </DialogTitle>
            <DialogDescription>
              This secret for <strong className="text-fg">{revealedSecret?.label}</strong> is
              displayed once and cannot be retrieved again.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="flex items-center gap-2 rounded-md border border-border-strong bg-canvas p-2.5">
              <code className="min-w-0 flex-1 break-all font-mono text-xs text-brand-mint">
                {revealedSecret?.secret}
              </code>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="shrink-0 gap-1.5"
                onClick={() => {
                  if (revealedSecret) {
                    void navigator.clipboard?.writeText(revealedSecret.secret);
                    setCopiedSecret(true);
                  }
                }}
              >
                {copiedSecret ? (
                  <Check className="h-3.5 w-3.5 text-brand-mint" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedSecret ? 'Copied' : 'Copy'}
              </Button>
            </div>
          </div>
          <DialogFooter>
            <Button onClick={() => setRevealedSecret(null)}>I have saved this key</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
