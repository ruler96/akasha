import { REQUEST_TIMEOUT_MILLISECONDS } from './constants';

export function requestSignal({ timeoutMilliseconds = REQUEST_TIMEOUT_MILLISECONDS }: { timeoutMilliseconds?: number } = {}): AbortSignal {
  return AbortSignal.timeout(timeoutMilliseconds);
}
