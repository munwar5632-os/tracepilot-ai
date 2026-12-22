import type { WorkspaceRole } from '../../generated/prisma/enums.js';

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
