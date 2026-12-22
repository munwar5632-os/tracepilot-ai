export type WorkspaceRole = 'ADMIN' | 'DEVELOPER' | 'VIEWER';

export interface CursorPagination {
  mode: 'cursor';
  nextCursor: string | null;
  hasMore: boolean;
  limit: number;
}

export interface ApiSuccess<T> {
  success: true;
  data: T;
  message?: string;
  requestId?: string;
}

export interface CursorPage<T> {
  success: true;
  data: T[];
  pagination: CursorPagination;
  requestId?: string;
}

export interface WorkspaceDto {
  id: string;
  name: string;
  slug: string;
  role: WorkspaceRole;
  projectCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceDetailDto extends WorkspaceDto {
  memberCount: number;
  archivedAt: string | null;
}

export interface ProjectDto {
  id: string;
  workspaceId: string;
  name: string;
  slug: string;
  description: string | null;
  createdById: string | null;
  environmentCount: number;
  createdAt: string;
  updatedAt: string;
}

export type EnvironmentType = 'DEVELOPMENT' | 'STAGING' | 'PRODUCTION' | 'CUSTOM';

export interface EnvironmentDto {
  id: string;
  workspaceId: string;
  projectId: string;
  name: string;
  slug: string;
  type: EnvironmentType;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceMemberDto {
  id: string;
  workspaceId: string;
  userId: string;
  role: WorkspaceRole;
  fullName: string;
  email: string;
  joinedAt: string;
  updatedAt: string;
}

export interface AuditActorDto {
  id: string;
  fullName: string;
  email: string;
}

export interface AuditLogDto {
  id: string;
  workspaceId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  correlationId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  actor: AuditActorDto | null;
}
