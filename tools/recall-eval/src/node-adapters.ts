import { withTimeoutSignal, type Fetcher, type RetryAdapters, type TimeoutSignal } from '@akasha/client';

function defaultPause({ milliseconds }: { milliseconds: number }): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

const nodeTimeoutSignal: TimeoutSignal = ({ milliseconds }) => AbortSignal.timeout(milliseconds);

export const NODE_FETCHER: Fetcher = withTimeoutSignal({ fetcher: fetch, timeoutSignal: nodeTimeoutSignal });

export const NODE_RETRY_ADAPTERS: RetryAdapters = { pause: defaultPause, jitter: Math.random, clock: Date.now };
