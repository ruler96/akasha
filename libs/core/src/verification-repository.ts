export function verificationRateLimitMessage({ retryAfterSeconds }: { retryAfterSeconds: number }): string {
  return `Verification rate limit reached; try again in ${retryAfterSeconds} seconds`;
}
