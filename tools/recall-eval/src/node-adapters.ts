import type { RetryAdapters } from '@akasha/client';

function defaultPause({ milliseconds }: { milliseconds: number }): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export function nodeRetryAdapters(): RetryAdapters {
  return { pause: defaultPause, jitter: Math.random, clock: Date.now };
}

export function nodeFetcher(): typeof fetch {
  return fetch;
}

export function processEnvironment(): NodeJS.ProcessEnv {
  return process.env;
}
