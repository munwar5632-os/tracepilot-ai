export interface ApiErrorFieldDetail {
  field?: string;
  message: string;
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly requestId?: string;
  public readonly retryAfterSeconds?: number;
  public readonly details?: ApiErrorFieldDetail[];
  public readonly isNetworkError: boolean;
  public readonly isTimeout: boolean;

  constructor(params: {
    message: string;
    status: number;
    code: string;
    requestId?: string;
    retryAfterSeconds?: number;
    details?: ApiErrorFieldDetail[];
    isNetworkError?: boolean;
    isTimeout?: boolean;
  }) {
    super(params.message);
    this.name = 'ApiError';
    this.status = params.status;
    this.code = params.code;
    this.requestId = params.requestId;
    this.retryAfterSeconds = params.retryAfterSeconds;
    this.details = params.details;
    this.isNetworkError = Boolean(params.isNetworkError);
    this.isTimeout = Boolean(params.isTimeout);
  }

  public get isUnavailable(): boolean {
    return this.isNetworkError || this.isTimeout || this.status === 503 || this.status >= 502;
  }
}

export function getFriendlyErrorMessage(err: unknown, fallback = 'Something went wrong.'): string {
  if (err instanceof ApiError) {
    if (err.isTimeout) return 'The request timed out. Please check your connection and try again.';
    if (err.isNetworkError) {
      return 'Unable to reach the server. Please verify the service is running and try again.';
    }
    if (err.status === 429 && err.retryAfterSeconds) {
      return `${err.message} Try again in ${err.retryAfterSeconds}s.`;
    }
    return err.message || fallback;
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}
