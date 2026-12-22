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

export interface ProjectRecord {
  id: string;
  workspaceId: string;
  name: string;
  slug: string;
  description: string | null;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
  _count: {
    environments: number;
  };
}

export function mapProject(record: ProjectRecord): ProjectDto {
  return {
    id: record.id,
    workspaceId: record.workspaceId,
    name: record.name,
    slug: record.slug,
    description: record.description,
    createdById: record.createdById,
    environmentCount: record._count.environments,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
