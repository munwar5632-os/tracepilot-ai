import { ApiError, getFriendlyErrorMessage } from '@/lib/api/api-error';

const DOMAIN_ERROR_MESSAGES: Record<string, string> = {
  LAST_ADMIN_PROTECTED:
    'Every workspace must keep at least one Admin. Assign another Admin before making this change.',
  LAST_ENVIRONMENT_PROTECTED:
    'A project must keep at least one environment. Add another environment before deleting this one.',
  PROJECT_SLUG_CONFLICT:
    'A project with that slug already exists in this workspace. Choose a different slug.',
  ENVIRONMENT_SLUG_CONFLICT:
    'An environment with that slug already exists in this project. Choose a different slug.',
  MEMBER_ALREADY_EXISTS: 'This user is already a member of the workspace.',
  WORKSPACE_SLUG_CONFLICT: 'That workspace identifier is already taken. Please try again.',
};

export function getDomainErrorMessage(err: unknown, fallback?: string): string {
  if (err instanceof ApiError && DOMAIN_ERROR_MESSAGES[err.code]) {
    return DOMAIN_ERROR_MESSAGES[err.code]!;
  }
  if (err instanceof ApiError && err.status === 403) {
    return err.message || 'You do not have permission to perform this action.';
  }
  if (err instanceof ApiError && err.status === 404) {
    return err.message || 'This resource could not be found or is no longer available.';
  }
  return getFriendlyErrorMessage(err, fallback);
}
