import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useUiStore } from '@/stores/ui-store';
import { SidebarContent } from './Sidebar';

export function MobileNavDrawer() {
  const open = useUiStore((s) => s.mobileNavOpen);
  const setOpen = useUiStore((s) => s.setMobileNavOpen);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] lg:hidden" />
        <DialogPrimitive.Content
          aria-label="Mobile navigation"
          className="fixed inset-y-0 left-0 z-50 flex w-[264px] max-w-[85vw] flex-col border-r border-border-subtle bg-surface shadow-[var(--tp-shadow-popover)] focus-visible:outline-none lg:hidden"
        >
          <DialogPrimitive.Title className="sr-only">Navigation menu</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">
            Browse TracePilot AI sections and system status.
          </DialogPrimitive.Description>
          <DialogPrimitive.Close
            aria-label="Close navigation menu"
            className="absolute right-3 top-3.5 z-10 cursor-pointer rounded-md p-1.5 text-fg-muted hover:bg-elevated hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-mint"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </DialogPrimitive.Close>
          <SidebarContent
            collapsed={false}
            showCollapseControl={false}
            onNavigate={() => setOpen(false)}
          />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
