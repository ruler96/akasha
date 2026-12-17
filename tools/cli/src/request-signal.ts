import { REQUEST_TIMEOUT_MILLISECONDS } from './auth-constants';

export function requestSignal(): AbortSignal {
  return AbortSignal.timeout(REQUEST_TIMEOUT_MILLISECONDS);
}
