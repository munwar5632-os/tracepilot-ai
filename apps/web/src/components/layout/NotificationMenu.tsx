import { Bell } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

export function NotificationMenu() {
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="icon-sm" aria-label="Notifications">
              <Bell className="h-4 w-4 text-fg-secondary" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Notifications</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel>Notifications</DropdownMenuLabel>
        <div className="px-2.5 py-4 text-center">
          <p className="text-xs font-medium text-fg">No notifications</p>
          <p className="mt-1 text-[11px] leading-relaxed text-fg-secondary">
            Live incident and system notifications connect after authentication and monitoring are
            enabled in later phases.
          </p>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
