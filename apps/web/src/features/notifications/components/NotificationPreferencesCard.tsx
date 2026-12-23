import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import {
  notificationsApi,
  type NotificationPreferencesDto,
  type NotificationSeverity,
} from '@/features/notifications/api/notifications.api';

const SEVERITIES: NotificationSeverity[] = ['INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

export function NotificationPreferencesCard() {
  const queryClient = useQueryClient();
  const [savedNotice, setSavedNotice] = useState(false);

  const prefsQuery = useQuery({
    queryKey: ['notifications', 'preferences'],
    queryFn: ({ signal }) => notificationsApi.getPreferences(signal),
  });

  const [form, setForm] = useState<Omit<NotificationPreferencesDto, 'userId' | 'updatedAt'>>({
    inAppEnabled: true,
    emailEnabled: true,
    minSeverity: 'MEDIUM',
    notifyIncidentCreated: true,
    notifyIncidentSeverityChange: true,
    notifyIncidentResolved: true,
    notifyInvestigationCompleted: true,
    notifyInvestigationFailed: true,
  });

  useEffect(() => {
    const p = prefsQuery.data?.data?.preferences;
    if (!p) return;
    setForm({
      inAppEnabled: p.inAppEnabled,
      emailEnabled: p.emailEnabled,
      minSeverity: p.minSeverity,
      notifyIncidentCreated: p.notifyIncidentCreated,
      notifyIncidentSeverityChange: p.notifyIncidentSeverityChange,
      notifyIncidentResolved: p.notifyIncidentResolved,
      notifyInvestigationCompleted: p.notifyInvestigationCompleted,
      notifyInvestigationFailed: p.notifyInvestigationFailed,
    });
  }, [prefsQuery.data]);

  const saveMutation = useMutation({
    mutationFn: () => notificationsApi.updatePreferences(form),
    onSuccess: () => {
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2500);
      void queryClient.invalidateQueries({ queryKey: ['notifications', 'preferences'] });
    },
  });

  const toggle = (key: keyof typeof form, label: string) => (
    <div key={key} className="flex items-center justify-between py-1.5">
      <Label htmlFor={`pref-${key}`} className="text-xs font-medium text-fg">
        {label}
      </Label>
      <Switch
        id={`pref-${key}`}
        checked={Boolean(form[key])}
        onCheckedChange={(checked) => setForm((prev) => ({ ...prev, [key]: checked }))}
      />
    </div>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <BellRing className="h-4 w-4 text-brand-mint" />
          Notification &amp; Alert Preferences
        </CardTitle>
        <CardDescription>
          Control in-app alerts, email notifications (via Mailpit in local dev), and minimum
          severity thresholds.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1 border-b border-border-subtle pb-3">
          {toggle('inAppEnabled', 'In-app notifications')}
          {toggle('emailEnabled', 'Email alert notifications')}
          <div className="flex items-center justify-between pt-2">
            <Label htmlFor="pref-min-severity" className="text-xs font-medium text-fg">
              Minimum severity
            </Label>
            <select
              id="pref-min-severity"
              value={form.minSeverity}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  minSeverity: e.target.value as NotificationSeverity,
                }))
              }
              className="h-8 rounded-md border border-border-subtle bg-canvas px-2 text-xs text-fg"
            >
              {SEVERITIES.map((sev) => (
                <option key={sev} value={sev}>
                  {sev}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-1">
          {toggle('notifyIncidentCreated', 'Incident created')}
          {toggle('notifyIncidentSeverityChange', 'Incident severity changed')}
          {toggle('notifyIncidentResolved', 'Incident resolved')}
          {toggle('notifyInvestigationCompleted', 'AI investigation completed')}
          {toggle('notifyInvestigationFailed', 'AI investigation failed')}
        </div>

        <div className="flex items-center justify-end gap-3 pt-2">
          {savedNotice ? <span className="text-xs text-emerald-500">Preferences saved</span> : null}
          <Button size="sm" disabled={saveMutation.isPending} onClick={() => saveMutation.mutate()}>
            {saveMutation.isPending ? 'Saving…' : 'Save preferences'}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
