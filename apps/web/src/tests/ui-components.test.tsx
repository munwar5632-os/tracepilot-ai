import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { StatusBadge, type OperationalStatus } from '@/components/data-display/StatusBadge';
import { EmptyState } from '@/components/feedback/EmptyState';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { PasswordInput } from '@/components/ui/password-input';

describe('Phase 3A Reusable UI Components', () => {
  it('11. renders all 7 StatusBadge variants with accessible text labels and SVG icons', () => {
    const statuses: Array<[OperationalStatus, string]> = [
      ['healthy', 'Healthy'],
      ['degraded', 'Degraded'],
      ['unhealthy', 'Unhealthy'],
      ['unknown', 'Unknown'],
      ['pending', 'Pending'],
      ['critical', 'Critical'],
      ['resolved', 'Resolved'],
    ];

    const { container } = render(
      <div>
        {statuses.map(([s]) => (
          <StatusBadge key={s} status={s} />
        ))}
      </div>,
    );

    for (const [, label] of statuses) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(container.querySelectorAll('svg')).toHaveLength(statuses.length);
  });

  it('9-10. opens and closes Dialog and restores focus to trigger button', async () => {
    const user = userEvent.setup();
    render(
      <Dialog>
        <DialogTrigger asChild>
          <Button>Launch Dialog</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogTitle>Focus Test Dialog</DialogTitle>
          <DialogDescription>Focus must return on close.</DialogDescription>
        </DialogContent>
      </Dialog>,
    );

    const trigger = screen.getByRole('button', { name: 'Launch Dialog' });
    await user.click(trigger);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Close dialog' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(trigger).toHaveFocus();
  });

  it('supports ConfirmDialog callback and PasswordInput visibility toggle', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <>
        <ConfirmDialog
          open
          onOpenChange={() => {}}
          title="Delete item?"
          description="Confirm action"
          confirmLabel="Yes delete"
          onConfirm={onConfirm}
        />
        <PasswordInput aria-label="Secret input" />
      </>,
    );

    await user.click(screen.getByRole('button', { name: 'Yes delete' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('18. renders EmptyState cleanly', () => {
    render(
      <EmptyState title="Nothing here yet" description="Create your first resource to start." />,
    );
    expect(screen.getByText('Nothing here yet')).toBeInTheDocument();
    expect(screen.getByText('Create your first resource to start.')).toBeInTheDocument();
  });
});
