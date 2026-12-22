import type { WorkspaceRole } from '../../generated/prisma/enums.js';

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

export interface WorkspaceMemberRecord {
  id: string;
  workspaceId: string;
  userId: string;
  role: WorkspaceRole;
  joinedAt: Date;
  updatedAt: Date;
  user: {
    id: string;
    fullName: string;
    email: string;
  };
}

export function mapWorkspaceMember(record: WorkspaceMemberRecord): WorkspaceMemberDto {
  return {
    id: record.id,
    workspaceId: record.workspaceId,
    userId: record.userId,
    role: record.role,
    fullName: record.user.fullName,
    email: record.user.email,
    joinedAt: record.joinedAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
