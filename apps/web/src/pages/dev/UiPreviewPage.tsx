import { useState } from 'react';
import { CopyButton } from '@/components/data-display/CopyButton';
import { DataTable, type DataTableColumn } from '@/components/data-display/DataTable';
import { PaginationControls } from '@/components/data-display/PaginationControls';
import { StatusBadge, type OperationalStatus } from '@/components/data-display/StatusBadge';
import { EmptyState } from '@/components/feedback/EmptyState';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { PermissionDenied } from '@/components/feedback/PermissionDenied';
import { SearchInput } from '@/components/forms/SearchInput';
import { PageHeader } from '@/components/layout/PageHeader';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { useUiStore } from '@/stores/ui-store';

interface PreviewFixtureRow {
  id: string;
  component: string;
  environment: string;
  status: OperationalStatus;
  latencySample: string;
}

/**
 * Isolated component-preview fixture rows. NOT real monitoring data.
 */
const PREVIEW_FIXTURE_ROWS: PreviewFixtureRow[] = [
  {
    id: 'fx-1',
    component: 'preview-api-gateway',
    environment: 'fixture-prod',
    status: 'healthy',
    latencySample: '42 ms',
  },
  {
    id: 'fx-2',
    component: 'preview-worker-pool',
    environment: 'fixture-staging',
    status: 'degraded',
    latencySample: '218 ms',
  },
  {
    id: 'fx-3',
    component: 'preview-vector-index',
    environment: 'fixture-dev',
    status: 'pending',
    latencySample: '—',
  },
  {
    id: 'fx-4',
    component: 'preview-webhook-relay',
    environment: 'fixture-prod',
    status: 'critical',
    latencySample: 'timeout',
  },
];

const COLUMNS: DataTableColumn<PreviewFixtureRow>[] = [
  {
    key: 'component',
    header: 'Fixture Target',
    render: (row) => <span className="font-mono text-xs">{row.component}</span>,
  },
  {
    key: 'environment',
    header: 'Environment',
    render: (row) => <Badge variant="neutral">{row.environment}</Badge>,
  },
  {
    key: 'status',
    header: 'Status',
    render: (row) => <StatusBadge status={row.status} />,
  },
  {
    key: 'latencySample',
    header: 'Sample Latency',
    render: (row) => (
      <span className="font-mono tabular-nums text-fg-secondary">{row.latencySample}</span>
    ),
  },
  {
    key: 'copy',
    header: 'ID',
    render: (row) => <CopyButton value={row.id} label={`Copy ${row.id}`} />,
  },
];

export default function UiPreviewPage() {
  const pushToast = useUiStore((s) => s.pushToast);
  const [search, setSearch] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [switchOn, setSwitchOn] = useState(true);
  const [checked, setChecked] = useState(true);

  const filteredRows = PREVIEW_FIXTURE_ROWS.filter((r) =>
    r.component.toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <div className="space-y-8">
      <PageHeader
        title="UI Component Preview"
        description="Development-only showcase of TracePilot AI's design tokens, layouts, interactive controls, and status states. Excluded from production builds."
        badge={<Badge variant="ai">DEV ONLY · Preview Fixtures</Badge>}
      />

      {/* Explicit fixture warning banner */}
      <Card className="border-ai-purple/35 bg-ai-purple/10 p-4 text-xs text-fg">
        <strong className="font-semibold text-ai-purple">Component Preview Notice:</strong> All
        table rows, badges, and interactive samples on this page are static UI fixtures — they are{' '}
        <strong>not</strong> live monitoring data.
      </Card>

      {/* Buttons & Badges */}
      <section className="space-y-4">
        <SectionHeader
          title="Buttons & Badges"
          description="Mint brand, neutral, destructive, and purple AI variants."
        />
        <Card className="space-y-5 p-5">
          <div className="flex flex-wrap items-center gap-2.5">
            <Button>Primary Mint</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="outline">Outline</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="ai">AI Action</Button>
            <Button variant="destructive">Destructive</Button>
            <Button size="sm">Small</Button>
            <Button disabled>Disabled</Button>
          </div>
          <Separator />
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status="healthy" />
            <StatusBadge status="degraded" />
            <StatusBadge status="unhealthy" />
            <StatusBadge status="unknown" />
            <StatusBadge status="pending" />
            <StatusBadge status="critical" />
            <StatusBadge status="resolved" />
            <Badge variant="ai">AI Grounded</Badge>
          </div>
        </Card>
      </section>

      {/* Inputs & Form Controls */}
      <section className="space-y-4">
        <SectionHeader
          title="Form Controls"
          description="Inputs, password toggle, textarea, select, checkbox, switch, avatar."
        />
        <Card className="grid grid-cols-1 gap-5 p-5 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="preview-email">Work email</Label>
            <Input id="preview-email" placeholder="developer@example.com" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="preview-password">Passphrase</Label>
            <PasswordInput id="preview-password" placeholder="Minimum 15 characters" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="preview-role">Role selector</Label>
            <Select defaultValue="DEVELOPER">
              <SelectTrigger id="preview-role">
                <SelectValue placeholder="Choose role" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ADMIN">ADMIN</SelectItem>
                <SelectItem value="DEVELOPER">DEVELOPER</SelectItem>
                <SelectItem value="VIEWER">VIEWER</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-wrap items-center gap-6 self-end pb-1">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-fg">
              <Checkbox checked={checked} onCheckedChange={(v) => setChecked(Boolean(v))} />
              Include metadata
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-fg">
              <Switch checked={switchOn} onCheckedChange={setSwitchOn} />
              Auto-refresh
            </label>
            <Avatar>
              <AvatarFallback>TP</AvatarFallback>
            </Avatar>
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="preview-note">Incident note</Label>
            <Textarea id="preview-note" placeholder="Add structured investigation notes…" />
          </div>
        </Card>
      </section>

      {/* Dialogs, Dropdowns & Toasts */}
      <section className="space-y-4">
        <SectionHeader
          title="Overlays & Menus"
          description="Accessible Radix dialogs, focus restoration, dropdown menus, and toasts."
        />
        <Card className="flex flex-wrap items-center gap-3 p-5">
          <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
            <DialogTrigger asChild>
              <Button variant="outline" size="sm">
                Open Dialog
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Preview Dialog</DialogTitle>
                <DialogDescription>
                  Keyboard focus is trapped inside while open and restored to the trigger button on
                  close.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="outline" onClick={() => setDialogOpen(false)}>
                  Close
                </Button>
                <Button onClick={() => setDialogOpen(false)}>Done</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Button variant="destructive" size="sm" onClick={() => setConfirmOpen(true)}>
            Confirm Action
          </Button>
          <ConfirmDialog
            open={confirmOpen}
            onOpenChange={setConfirmOpen}
            title="Archive preview fixture?"
            description="No backend request is sent; this demonstrates the destructive confirmation dialog."
            confirmLabel="Archive"
            destructive
            onConfirm={() =>
              pushToast({
                title: 'Preview confirmed',
                description: 'Fixture action acknowledged.',
                variant: 'success',
              })
            }
          />

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="secondary" size="sm">
                Dropdown Menu
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuLabel>Actions</DropdownMenuLabel>
              <DropdownMenuItem
                onSelect={() =>
                  pushToast({
                    title: 'Toast fired',
                    variant: 'ai',
                    description: 'AI accent notification sample.',
                  })
                }
              >
                Trigger AI toast
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => pushToast({ title: 'Warning sample', variant: 'warning' })}
              >
                Trigger warning toast
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Button
            variant="ai"
            size="sm"
            onClick={() =>
              pushToast({
                title: 'Toast notification',
                description: 'Accessible live status message.',
                variant: 'success',
              })
            }
          >
            Show Toast
          </Button>
        </Card>
      </section>

      {/* Data Table & Tabs */}
      <section className="space-y-4">
        <SectionHeader
          title="Data Table & Tabs"
          description="Responsive table foundation with search and cursor pagination controls."
        />
        <Tabs defaultValue="table">
          <TabsList>
            <TabsTrigger value="table">Preview Table</TabsTrigger>
            <TabsTrigger value="states">Feedback States</TabsTrigger>
          </TabsList>
          <TabsContent value="table" className="space-y-3">
            <div className="max-w-xs">
              <SearchInput
                placeholder="Filter fixture targets…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onClear={() => setSearch('')}
              />
            </div>
            <DataTable
              caption="Preview fixture table"
              columns={COLUMNS}
              rows={filteredRows}
              emptySlot={
                <EmptyState
                  title="No matching fixtures"
                  description="Clear the search filter to restore all preview fixture rows."
                />
              }
            />
            <PaginationControls
              pageLabel={`Showing ${filteredRows.length} fixture row(s)`}
              hasPrevious={false}
              hasNext={false}
              onPrevious={() => {}}
              onNext={() => {}}
            />
          </TabsContent>
          <TabsContent value="states" className="space-y-4">
            <LoadingState label="Loading skeleton preview…" />
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <EmptyState
                title="Empty state preview"
                description="Guides users when no records exist yet."
              />
              <PermissionDenied />
            </div>
            <ErrorState
              title="Error state preview"
              description="Actionable error message paired with a retry trigger."
              onRetry={() => pushToast({ title: 'Retry clicked', variant: 'default' })}
            />
            <Card className="space-y-2 p-5">
              <CardHeader className="p-0">
                <CardTitle>Skeleton primitives</CardTitle>
                <CardDescription>
                  Used while TanStack Query fetches live backend data.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 p-0 pt-2">
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-4 w-1/2" />
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </section>
    </div>
  );
}
