import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  serviceFormSchema,
  type ServiceFormValues,
} from '@/features/services/schemas/service.schemas';

const INTERVAL_PRESETS = [
  { value: 15, label: '15 seconds' },
  { value: 30, label: '30 seconds' },
  { value: 60, label: '1 minute' },
  { value: 300, label: '5 minutes' },
  { value: 900, label: '15 minutes' },
  { value: 3600, label: '1 hour' },
];

export function ServiceForm({
  defaultValues,
  approvedTargets,
  isSubmitting,
  submitLabel,
  serverError,
  onSubmit,
  onCancel,
}: {
  defaultValues?: Partial<ServiceFormValues>;
  approvedTargets?: string[];
  isSubmitting: boolean;
  submitLabel: string;
  serverError?: string | null;
  onSubmit: (values: ServiceFormValues) => void | Promise<void>;
  onCancel?: () => void;
}) {
  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<ServiceFormValues>({
    resolver: zodResolver(serviceFormSchema),
    defaultValues: {
      name: defaultValues?.name ?? '',
      description: defaultValues?.description ?? '',
      serviceType: defaultValues?.serviceType ?? 'HEALTH_ENDPOINT',
      targetUrl: defaultValues?.targetUrl ?? approvedTargets?.[0] ?? '',
      httpMethod: defaultValues?.httpMethod ?? 'GET',
      expectedStatusCode: defaultValues?.expectedStatusCode ?? 200,
      checkIntervalSeconds: defaultValues?.checkIntervalSeconds ?? 30,
      timeoutMs: defaultValues?.timeoutMs ?? 5000,
      failureThreshold: defaultValues?.failureThreshold ?? 2,
      recoveryThreshold: defaultValues?.recoveryThreshold ?? 2,
    },
  });

  const serviceType = watch('serviceType');
  const httpMethod = watch('httpMethod');
  const targetUrl = watch('targetUrl');
  const intervalSeconds = watch('checkIntervalSeconds');
  const timeoutMs = watch('timeoutMs');
  const failureThreshold = watch('failureThreshold');
  const recoveryThreshold = watch('recoveryThreshold');

  useEffect(() => {
    if (!targetUrl && approvedTargets && approvedTargets.length > 0 && approvedTargets[0]) {
      setValue('targetUrl', approvedTargets[0], { shouldValidate: true });
    }
  }, [approvedTargets, targetUrl, setValue]);

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
        {serverError ? (
          <div
            role="alert"
            className="rounded-md border border-status-critical/35 bg-status-critical/10 px-3 py-2 text-xs text-status-critical"
          >
            {serverError}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="svc-name">Service name</Label>
            <Input
              id="svc-name"
              placeholder="TracePilot Demo API"
              {...register('name')}
              aria-invalid={Boolean(errors.name)}
            />
            {errors.name ? (
              <p className="text-xs text-status-critical">{errors.name.message}</p>
            ) : null}
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="svc-url">Approved health endpoint</Label>
            {approvedTargets && approvedTargets.length > 0 ? (
              <Select
                value={approvedTargets.includes(targetUrl) ? targetUrl : undefined}
                onValueChange={(v) => setValue('targetUrl', v, { shouldValidate: true })}
              >
                <SelectTrigger id="svc-url" className="w-full font-mono text-xs">
                  <SelectValue placeholder="Select an approved endpoint" />
                </SelectTrigger>
                <SelectContent>
                  {approvedTargets.map((url) => (
                    <SelectItem key={url} value={url} className="font-mono text-xs">
                      {url}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Input
                id="svc-url"
                placeholder="http://127.0.0.1:4200/health"
                {...register('targetUrl')}
                aria-invalid={Boolean(errors.targetUrl)}
              />
            )}
            {errors.targetUrl ? (
              <p className="text-xs text-status-critical">{errors.targetUrl.message}</p>
            ) : (
              <p className="text-xs text-fg-muted">
                Only destinations authorized by the monitoring allowlist can be registered.
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="svc-type">Service type</Label>
            <Select
              value={serviceType}
              onValueChange={(v) =>
                setValue('serviceType', v as ServiceFormValues['serviceType'], {
                  shouldValidate: true,
                })
              }
            >
              <SelectTrigger id="svc-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="HEALTH_ENDPOINT">Health endpoint</SelectItem>
                <SelectItem value="HTTP_API">HTTP API</SelectItem>
                <SelectItem value="WEB_APPLICATION">Web application</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="svc-method">HTTP method</Label>
            <Select
              value={httpMethod}
              onValueChange={(v) =>
                setValue('httpMethod', v as ServiceFormValues['httpMethod'], {
                  shouldValidate: true,
                })
              }
            >
              <SelectTrigger id="svc-method">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="GET">GET</SelectItem>
                <SelectItem value="HEAD">HEAD</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="svc-status">Expected HTTP status</Label>
            <Input
              id="svc-status"
              type="number"
              min={100}
              max={599}
              {...register('expectedStatusCode')}
            />
            {errors.expectedStatusCode ? (
              <p className="text-xs text-status-critical">{errors.expectedStatusCode.message}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="svc-interval">Check interval</Label>
            <Select
              value={String(intervalSeconds)}
              onValueChange={(v) =>
                setValue('checkIntervalSeconds', Number(v), { shouldValidate: true })
              }
            >
              <SelectTrigger id="svc-interval">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {INTERVAL_PRESETS.map((p) => (
                  <SelectItem key={p.value} value={String(p.value)}>
                    {p.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.checkIntervalSeconds ? (
              <p className="text-xs text-status-critical">{errors.checkIntervalSeconds.message}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="svc-timeout">Timeout (ms)</Label>
            <Input
              id="svc-timeout"
              type="number"
              min={1000}
              max={10000}
              {...register('timeoutMs')}
            />
            {errors.timeoutMs ? (
              <p className="text-xs text-status-critical">{errors.timeoutMs.message}</p>
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="svc-fail-thr">Failure threshold</Label>
              <Input
                id="svc-fail-thr"
                type="number"
                min={1}
                max={10}
                {...register('failureThreshold')}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="svc-rec-thr">Recovery threshold</Label>
              <Input
                id="svc-rec-thr"
                type="number"
                min={1}
                max={10}
                {...register('recoveryThreshold')}
              />
            </div>
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="svc-desc">Description (optional)</Label>
            <Textarea
              id="svc-desc"
              rows={2}
              placeholder="Brief note about what this endpoint verifies"
              {...register('description')}
            />
            {errors.description ? (
              <p className="text-xs text-status-critical">{errors.description.message}</p>
            ) : null}
          </div>
        </div>

        <div className="rounded-md border border-border-subtle bg-elevated/40 px-3 py-2 text-xs text-fg-secondary">
          Checks <span className="font-mono text-fg">{httpMethod}</span> every{' '}
          <span className="font-medium text-fg">{intervalSeconds}s</span> with a{' '}
          <span className="font-medium text-fg">{timeoutMs}ms</span> timeout. Marks{' '}
          <span className="text-status-critical">Down</span> after {failureThreshold} consecutive
          failures and <span className="text-status-healthy">Healthy</span> after{' '}
          {recoveryThreshold} consecutive successes.
        </div>
      </div>

      <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-border-subtle bg-surface px-6 py-3.5 sm:flex-row sm:items-center sm:justify-end">
        {onCancel ? (
          <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : submitLabel}
        </Button>
      </div>
    </form>
  );
}
