import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import { AppLayout } from '@/app/layouts/AppLayout';
import { AuthLayout } from '@/app/layouts/AuthLayout';
import { PublicLayout } from '@/app/layouts/PublicLayout';
import { ProtectedRoute } from '@/app/router/ProtectedRoute';
import { PublicOnlyRoute } from '@/app/router/PublicOnlyRoute';
import { VerifiedEmailRoute } from '@/app/router/VerifiedEmailRoute';
import { LoadingState } from '@/components/feedback/LoadingState';

// Route-level code splitting keeps the initial JS bundle small.
const OverviewPage = lazy(() => import('@/pages/OverviewPage'));
const SystemStatusPage = lazy(() => import('@/pages/SystemStatusPage'));
const UpcomingPage = lazy(() => import('@/pages/UpcomingPage'));
const NotFoundPage = lazy(() => import('@/pages/NotFoundPage'));

const LoginPage = lazy(() => import('@/features/auth/pages/LoginPage'));
const RegisterPage = lazy(() => import('@/features/auth/pages/RegisterPage'));
const CheckEmailPage = lazy(() => import('@/features/auth/pages/CheckEmailPage'));
const VerifyEmailPage = lazy(() => import('@/features/auth/pages/VerifyEmailPage'));
const ForgotPasswordPage = lazy(() => import('@/features/auth/pages/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('@/features/auth/pages/ResetPasswordPage'));
const SecuritySettingsPage = lazy(() => import('@/features/auth/pages/SecuritySettingsPage'));

const WorkspacesPage = lazy(() => import('@/features/workspaces/pages/WorkspacesPage'));
const WorkspaceDetailPage = lazy(() => import('@/features/workspaces/pages/WorkspaceDetailPage'));
const WorkspaceSettingsPage = lazy(
  () => import('@/features/workspaces/pages/WorkspaceSettingsPage'),
);
const ProjectsPage = lazy(() => import('@/features/projects/pages/ProjectsPage'));
const ProjectDetailPage = lazy(() => import('@/features/projects/pages/ProjectDetailPage'));
const MembersPage = lazy(() => import('@/features/members/pages/MembersPage'));
const AuditLogsPage = lazy(() => import('@/features/audit/pages/AuditLogsPage'));

const MonitoringDashboardPage = lazy(
  () => import('@/features/monitoring/pages/MonitoringDashboardPage'),
);
const MonitoringRedirectPage = lazy(
  () => import('@/features/monitoring/pages/MonitoringRedirectPage'),
);
const ServicesPage = lazy(() => import('@/features/services/pages/ServicesPage'));
const ServiceDetailsPage = lazy(() => import('@/features/services/pages/ServiceDetailsPage'));
const LiveLogsPage = lazy(() => import('@/features/logs/pages/LiveLogsPage'));
const LogsRedirectPage = lazy(() => import('@/features/logs/pages/LogsRedirectPage'));
const MetricsDashboardPage = lazy(() => import('@/features/metrics/pages/MetricsDashboardPage'));
const MetricsRedirectPage = lazy(() => import('@/features/metrics/pages/MetricsRedirectPage'));
const InvestigationsPage = lazy(() => import('@/features/investigations/InvestigationsPage'));
const KnowledgePage = lazy(() => import('@/features/knowledge/KnowledgePage'));
const AssistantPage = lazy(() => import('@/features/assistant/pages/AssistantPage'));
const AssistantRedirectPage = lazy(
  () => import('@/features/assistant/pages/AssistantRedirectPage'),
);
const NotificationsPage = lazy(() => import('@/features/notifications/pages/NotificationsPage'));
const InvestigationsRedirectPage = lazy(() =>
  import('@/features/investigations/InvestigationsPage').then((module) => ({
    default: module.InvestigationsRedirectPage,
  })),
);
const InvestigationDetailPage = lazy(
  () => import('@/features/investigations/InvestigationDetailPage'),
);
const IncidentsPage = lazy(() => import('@/features/incidents/pages/IncidentsPage'));
const IncidentsRedirectPage = lazy(
  () => import('@/features/incidents/pages/IncidentsRedirectPage'),
);

// Dev-only preview route is statically dead-code eliminated from production builds.
const UiPreviewPage = import.meta.env.DEV ? lazy(() => import('@/pages/dev/UiPreviewPage')) : null;

function RouteFallback() {
  return (
    <div className="mx-auto max-w-2xl px-4 py-12">
      <LoadingState label="Loading page…" rows={4} />
    </div>
  );
}

export function AppRouter() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
        {/* Public-only authentication pages */}
        <Route element={<AuthLayout />}>
          <Route element={<PublicOnlyRoute />}>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          </Route>

          {/* Accessible regardless of auth state for email links */}
          <Route path="/check-email" element={<CheckEmailPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
        </Route>

        {/* Public platform status page (always accessible even if auth is down) */}
        <Route element={<PublicLayout />}>
          <Route path="/system-status" element={<SystemStatusPage />} />
        </Route>

        {/* Authenticated application shell */}
        <Route element={<ProtectedRoute />}>
          <Route element={<AppLayout />}>
            {/* Security & session controls remain accessible to unverified accounts too */}
            <Route path="/settings/security" element={<SecuritySettingsPage />} />
            <Route path="/settings" element={<SecuritySettingsPage />} />

            {/* Verified-email workspace management routes */}
            <Route element={<VerifiedEmailRoute />}>
              <Route path="/" element={<OverviewPage />} />
              <Route path="/workspaces" element={<WorkspacesPage />} />
              <Route path="/workspaces/:workspaceId" element={<WorkspaceDetailPage />} />
              <Route path="/workspaces/:workspaceId/settings" element={<WorkspaceSettingsPage />} />
              <Route path="/workspaces/:workspaceId/projects" element={<ProjectsPage />} />
              <Route
                path="/workspaces/:workspaceId/projects/:projectId"
                element={<ProjectDetailPage />}
              />
              <Route path="/workspaces/:workspaceId/members" element={<MembersPage />} />
              <Route path="/workspaces/:workspaceId/audit-logs" element={<AuditLogsPage />} />
              <Route path="/workspaces/:workspaceId/knowledge" element={<KnowledgePage />} />

              {/* Phase 4C Monitoring & Services routes */}
              <Route path="/monitoring" element={<MonitoringRedirectPage target="monitoring" />} />
              <Route path="/services" element={<MonitoringRedirectPage target="services" />} />
              <Route
                path="/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/monitoring"
                element={<MonitoringDashboardPage />}
              />
              <Route
                path="/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/services"
                element={<ServicesPage />}
              />
              <Route
                path="/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/services/:serviceId"
                element={<ServiceDetailsPage />}
              />
              <Route path="/logs" element={<LogsRedirectPage />} />
              <Route
                path="/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/logs"
                element={<LiveLogsPage />}
              />
              <Route path="/metrics" element={<MetricsRedirectPage />} />
              <Route
                path="/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/metrics"
                element={<MetricsDashboardPage />}
              />
              <Route path="/incidents" element={<IncidentsRedirectPage />} />
              <Route path="/investigations" element={<InvestigationsRedirectPage />} />
              <Route
                path="/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/investigations"
                element={<InvestigationsPage />}
              />
              <Route
                path="/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/incidents/:incidentId/investigations/:investigationId"
                element={<InvestigationDetailPage />}
              />
              <Route
                path="/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/incidents"
                element={<IncidentsPage />}
              />
              <Route
                path="/logs"
                element={
                  <UpcomingPage
                    title="Live Logs"
                    description="Structured log ingestion and search will be added in a future release."
                  />
                }
              />
              <Route
                path="/metrics"
                element={
                  <UpcomingPage
                    title="Metrics"
                    description="Application metrics and trend charts will be added in a future release."
                  />
                }
              />
              <Route path="/notifications" element={<NotificationsPage />} />
              <Route path="/assistant" element={<AssistantRedirectPage />} />
              <Route
                path="/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/assistant"
                element={<AssistantPage />}
              />
              <Route
                path="/knowledge-base"
                element={
                  <UpcomingPage
                    title="Knowledge Base"
                    description="Troubleshooting documentation search will be added in a future release."
                  />
                }
              />
            </Route>

            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Route>

        {/* Dev-only UI preview stays accessible without auth in development only */}
        {UiPreviewPage ? (
          <Route element={<AppLayout />}>
            <Route path="/dev/ui-preview" element={<UiPreviewPage />} />
          </Route>
        ) : null}
      </Routes>
    </Suspense>
  );
}
