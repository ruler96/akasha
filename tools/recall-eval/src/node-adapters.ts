import type { RetryAdapters } from '@akasha/client';

export function defaultPause({ milliseconds }: { milliseconds: number }): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export const NODE_RETRY_ADAPTERS: RetryAdapters = { pause: defaultPause, jitter: Math.random, clock: Date.now };
