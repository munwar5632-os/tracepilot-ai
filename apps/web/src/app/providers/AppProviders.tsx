import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { Toaster } from '@/components/ui/toast';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useAuthBootstrap } from '@/features/auth/hooks/useAuth';
import { RealtimeProvider } from '@/app/providers/RealtimeProvider';
import { createAppQueryClient } from '@/lib/query/query-client';
import { useUiStore } from '@/stores/ui-store';

function AuthBootstrapGate({ children }: { children: ReactNode }) {
  useAuthBootstrap();
  return <>{children}</>;
}

interface AppProvidersProps {
  children: ReactNode;
  queryClient?: QueryClient;
}

export function AppProviders({ children, queryClient: providedClient }: AppProvidersProps) {
  const [queryClient] = useState(() => providedClient ?? createAppQueryClient());
  const theme = useUiStore((s) => s.theme);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('dark', 'light');
    root.classList.add(theme);
  }, [theme]);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={250}>
        <AuthBootstrapGate>
          <RealtimeProvider>{children}</RealtimeProvider>
        </AuthBootstrapGate>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
