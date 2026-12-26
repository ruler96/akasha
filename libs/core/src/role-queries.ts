export function searchRateLimitMessage({ retryAfterSeconds }: { retryAfterSeconds: number }): string {
  return `Search rate limit reached; try again in ${retryAfterSeconds} seconds`;
}
