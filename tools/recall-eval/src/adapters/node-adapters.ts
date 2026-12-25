import { withTimeoutSignal, type Fetcher, type RetryAdapters, type TimeoutSignal } from '@akasha/client';

function defaultPause({ milliseconds }: { milliseconds: number }): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

const nodeTimeoutSignal: TimeoutSignal = ({ milliseconds }) => AbortSignal.timeout(milliseconds);

export function nodeFetcher(): Fetcher {
  return withTimeoutSignal({ fetcher: fetch, timeoutSignal: nodeTimeoutSignal });
}

export function systemEnvironment(): NodeJS.ProcessEnv {
  return process.env;
}

export function nodeRetryAdapters(): RetryAdapters {
  return { pause: defaultPause, jitter: Math.random, clock: Date.now };
}
