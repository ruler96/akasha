export type RateLimiter = { limit: (input: { key: string }) => Promise<{ success: boolean }> };

export class RateLimiterUnavailableError extends Error {}
