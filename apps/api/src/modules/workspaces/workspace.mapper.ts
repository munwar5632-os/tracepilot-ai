import type { WorkspaceRole } from '../../generated/prisma/enums.js';
import type { WorkspaceDetailDto, WorkspaceDto } from './workspace.types.js';

export interface WorkspaceListRecord {
  id: string;
  role: WorkspaceRole;
  joinedAt: Date;
  workspace: {
    id: string;
    name: string;
    slug: string;
    createdAt: Date;
    updatedAt: Date;
    archivedAt: Date | null;
    _count: {
      projects: number;
    };
  };
}

export interface WorkspaceDetailRecord {
  id: string;
  name: string;
  slug: string;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
  _count: {
    projects: number;
    members: number;
  };
}

export function mapWorkspaceListItem(record: WorkspaceListRecord): WorkspaceDto {
  return {
    id: record.workspace.id,
    name: record.workspace.name,
    slug: record.workspace.slug,
    role: record.role,
    projectCount: record.workspace._count.projects,
    createdAt: record.workspace.createdAt.toISOString(),
    updatedAt: record.workspace.updatedAt.toISOString(),
  };
}

export function mapWorkspaceDetail(
  record: WorkspaceDetailRecord,
  role: WorkspaceRole,
): WorkspaceDetailDto {
  return {
    id: record.id,
    name: record.name,
    slug: record.slug,
    role,
    projectCount: record._count.projects,
    memberCount: record._count.members,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    archivedAt: record.archivedAt ? record.archivedAt.toISOString() : null,
  };
}
