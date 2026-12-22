export type OverallHealthStatus = 'ok' | 'degraded' | 'unavailable';

export type DependencyStatus = 'up' | 'down' | 'unavailable' | 'disabled';

export interface DependencyCheck {
  status: DependencyStatus;
  required: boolean;
  latencyMs: number;
  version?: string;
  message?: string;
  model?: string;
  modelState?: 'ai_disabled' | 'ollama_unavailable' | 'model_missing' | 'model_ready';
}

export interface LivenessResponse {
  service: string;
  status: 'ok';
  environment: string;
  timestamp: string;
  uptimeSeconds: number;
}

export interface ReadinessDependencies {
  postgresql: DependencyCheck;
  pgvector: DependencyCheck;
  redis: DependencyCheck;
  aiService: DependencyCheck;
}

export interface ReadinessResponse {
  service: string;
  status: OverallHealthStatus;
  environment: string;
  timestamp: string;
  uptimeSeconds: number;
  dependencies: ReadinessDependencies;
}

export interface ApiErrorDetail {
  field?: string;
  message: string;
}

export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    details?: ApiErrorDetail[];
    requestId?: string;
  };
}
