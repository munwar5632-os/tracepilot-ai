import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BookOpen,
  Bot,
  FolderKanban,
  Gauge,
  Layers,
  LayoutDashboard,
  ScrollText,
  Server,
  Settings,
  Shield,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { PERMISSIONS, type Permission } from '@/lib/permissions/permissions';

export interface NavItemConfig {
  id: string;
  label: string;
  to: string;
  icon: LucideIcon;
  section: 'general' | 'observability' | 'intelligence' | 'management';
  status: 'active';
  description: string;
  requiredPermission?: Permission;
  requiresWorkspace?: boolean;
}

export interface NavSectionConfig {
  id: 'general' | 'observability' | 'intelligence' | 'management';
  label: string;
  items: NavItemConfig[];
}

export function buildNavSections(workspaceId: string | null): NavSectionConfig[] {
  const generalItems: NavItemConfig[] = [
    {
      id: 'overview',
      label: 'Overview',
      to: '/',
      icon: LayoutDashboard,
      section: 'general',
      status: 'active',
      description: 'Workspace summary and projects',
    },
    {
      id: 'workspaces',
      label: 'Workspaces',
      to: '/workspaces',
      icon: Layers,
      section: 'general',
      status: 'active',
      description: 'Create and manage workspaces',
    },
  ];

  if (workspaceId) {
    generalItems.push({
      id: 'projects',
      label: 'Projects',
      to: `/workspaces/${workspaceId}/projects`,
      icon: FolderKanban,
      section: 'general',
      status: 'active',
      description: 'Manage projects and environments',
      requiresWorkspace: true,
    });
  }

  const managementItems: NavItemConfig[] = [];
  if (workspaceId) {
    managementItems.push(
      {
        id: 'members',
        label: 'Members',
        to: `/workspaces/${workspaceId}/members`,
        icon: Users,
        section: 'management',
        status: 'active',
        description: 'Workspace members and roles',
        requiredPermission: PERMISSIONS.MEMBER_READ,
        requiresWorkspace: true,
      },
      {
        id: 'audit-logs',
        label: 'Audit Logs',
        to: `/workspaces/${workspaceId}/audit-logs`,
        icon: ShieldCheck,
        section: 'management',
        status: 'active',
        description: 'Workspace activity events',
        requiredPermission: PERMISSIONS.AUDIT_LOG_READ,
        requiresWorkspace: true,
      },
      {
        id: 'workspace-settings',
        label: 'Workspace Settings',
        to: `/workspaces/${workspaceId}/settings`,
        icon: Settings,
        section: 'management',
        status: 'active',
        description: 'Rename or archive workspace',
        requiredPermission: PERMISSIONS.WORKSPACE_UPDATE,
        requiresWorkspace: true,
      },
    );
  }

  managementItems.push({
    id: 'security',
    label: 'Security',
    to: '/settings/security',
    icon: Shield,
    section: 'management',
    status: 'active',
    description: 'Active sessions and account security',
  });

  const observabilityItems: NavItemConfig[] = workspaceId
    ? [
        {
          id: 'monitoring',
          label: 'Monitoring',
          to: '/monitoring',
          icon: Gauge,
          section: 'observability',
          status: 'active',
          description: 'Real-time service health and analytics',
          requiredPermission: PERMISSIONS.SERVICE_READ,
          requiresWorkspace: true,
        },
        {
          id: 'services',
          label: 'Services',
          to: '/services',
          icon: Server,
          section: 'observability',
          status: 'active',
          description: 'Register and manage monitored endpoints',
          requiredPermission: PERMISSIONS.SERVICE_READ,
          requiresWorkspace: true,
        },
        {
          id: 'logs',
          label: 'Live Logs',
          to: '/logs',
          icon: ScrollText,
          section: 'observability',
          status: 'active',
          description: 'Real-time structured log explorer',
          requiredPermission: PERMISSIONS.LOG_READ,
          requiresWorkspace: true,
        },
        {
          id: 'metrics',
          label: 'Metrics',
          to: '/metrics',
          icon: BarChart3,
          section: 'observability',
          status: 'active',
          description: 'Application throughput, latency, errors, and resources',
          requiredPermission: PERMISSIONS.METRIC_READ,
          requiresWorkspace: true,
        },
        {
          id: 'incidents',
          label: 'Incidents',
          to: '/incidents',
          icon: AlertTriangle,
          section: 'observability',
          status: 'active',
          description: 'Incident detection, triage, and alert rules',
          requiredPermission: PERMISSIONS.INCIDENT_READ,
          requiresWorkspace: true,
        },
      ]
    : [];

  return [
    { id: 'general', label: 'General', items: generalItems },
    ...(observabilityItems.length > 0
      ? [{ id: 'observability' as const, label: 'Observability', items: observabilityItems }]
      : []),
    ...(workspaceId
      ? [
          {
            id: 'intelligence' as const,
            label: 'Intelligence',
            items: [
              {
                id: 'knowledge',
                label: 'Knowledge Base',
                to: `/workspaces/${workspaceId}/knowledge`,
                icon: BookOpen,
                section: 'intelligence' as const,
                status: 'active' as const,
                description: 'Troubleshooting runbooks and indexed knowledge',
                requiredPermission: PERMISSIONS.KNOWLEDGE_READ,
                requiresWorkspace: true,
              },
              {
                id: 'investigations',
                label: 'AI Investigations',
                to: '/investigations',
                icon: Sparkles,
                section: 'intelligence' as const,
                status: 'active' as const,
                description: 'Evidence-grounded incident investigations',
                requiredPermission: PERMISSIONS.AI_INVESTIGATION_READ,
                requiresWorkspace: true,
              },
              {
                id: 'assistant',
                label: 'AI Assistant',
                to: '/assistant',
                icon: Bot,
                section: 'intelligence' as const,
                status: 'active' as const,
                description: 'Conversational troubleshooting with read-only MCP and RAG',
                requiredPermission: PERMISSIONS.AI_INVESTIGATION_READ,
                requiresWorkspace: true,
              },
            ],
          },
        ]
      : []),
    { id: 'management', label: 'Management', items: managementItems },
  ];
}

export const SYSTEM_STATUS_NAV: NavItemConfig = {
  id: 'system-status',
  label: 'System Status',
  to: '/system-status',
  icon: Activity,
  section: 'general',
  status: 'active',
  description: 'Live platform health and dependencies',
};
