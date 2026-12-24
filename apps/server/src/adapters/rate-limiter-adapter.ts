import { RateLimiterUnavailableError, type RateLimiter } from '@akasha/core';

const RATE_LIMITER_UNAVAILABLE_MESSAGE = 'The rate limiter is unavailable';

export function bindingLimiterOf({ binding }: { binding: RateLimit | undefined }): RateLimiter {
  return {
    async limit({ key }) {
      if (binding === undefined) throw new RateLimiterUnavailableError(RATE_LIMITER_UNAVAILABLE_MESSAGE);
      try {
        return await binding.limit({ key });
      } catch {
        throw new RateLimiterUnavailableError(RATE_LIMITER_UNAVAILABLE_MESSAGE);
      }
    },
  };
}
