import { Activity, LogIn, LogOut, Moon, Shield, Sun, UserRound } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { useUiStore } from '@/stores/ui-store';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

export function AccountMenu() {
  const navigate = useNavigate();
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const { user, isAuthenticated, logout } = useAuth();

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const displayName = user?.fullName || 'Account';
  const initials = user?.fullName ? getInitials(user.fullName) : null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={isAuthenticated ? `Account menu for ${displayName}` : 'Account menu'}
          className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-border-subtle bg-surface p-0.5 text-xs text-fg-secondary transition-colors duration-150 hover:border-border-strong hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-mint sm:pr-2.5"
        >
          <Avatar className="h-7 w-7">
            <AvatarFallback className={isAuthenticated ? 'bg-brand-mint/15 text-brand-mint' : ''}>
              {initials ?? <UserRound className="h-3.5 w-3.5" aria-hidden="true" />}
            </AvatarFallback>
          </Avatar>
          <span className="hidden max-w-[120px] truncate text-[13px] font-medium text-fg sm:inline">
            {isAuthenticated ? displayName.split(' ')[0] : 'Sign in'}
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        {isAuthenticated && user ? (
          <>
            <DropdownMenuLabel className="normal-case tracking-normal">
              <div className="text-[13px] font-semibold text-fg">{user.fullName}</div>
              <div className="truncate text-xs font-normal text-fg-secondary">{user.email}</div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link to="/settings/security">
                <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                Security &amp; sessions
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link to="/system-status">
                <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                System status
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={toggleTheme}>
              {theme === 'dark' ? (
                <Sun className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Moon className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {theme === 'dark' ? 'Light theme' : 'Dark theme'}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => {
                void handleLogout();
              }}
              className="text-status-critical focus:text-status-critical"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign out
            </DropdownMenuItem>
          </>
        ) : (
          <>
            <DropdownMenuLabel>Account</DropdownMenuLabel>
            <DropdownMenuItem asChild>
              <Link to="/login">
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                Sign in
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link to="/system-status">
                <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                System status
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={toggleTheme}>
              {theme === 'dark' ? (
                <Sun className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Moon className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {theme === 'dark' ? 'Light theme' : 'Dark theme'}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
