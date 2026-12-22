export const webEnv = {
  appName: import.meta.env.VITE_APP_NAME || 'TracePilot AI',
  appEnv: import.meta.env.VITE_APP_ENV || 'development',
  apiUrl: (import.meta.env.VITE_API_URL || 'http://127.0.0.1:4100').replace(/\/+$/, ''),
} as const;
