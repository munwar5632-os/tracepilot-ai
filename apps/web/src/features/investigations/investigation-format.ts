export const duration = (ms: number | null) => (ms === null ? '—' : `${(ms / 1000).toFixed(1)}s`);
export const timestamp = (date: string) => new Date(date).toLocaleString();
