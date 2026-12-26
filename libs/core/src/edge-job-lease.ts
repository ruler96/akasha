import { EDGE_JOB_STALE_MILLISECONDS } from './constants';

export function leaseExpiredBeforeOf({ at }: { at: string }): string {
  return new Date(Date.parse(at) - EDGE_JOB_STALE_MILLISECONDS).toISOString();
}
