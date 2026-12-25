import { EDGE_RETRY_BASE_MILLISECONDS, EDGE_RETRY_GROWTH_FACTOR, EDGE_RETRY_JITTER_FLOOR, EDGE_RETRY_MAX_MILLISECONDS } from './constants';
import type { Random } from './random-port';

export function edgeRetryDelayMillisecondsOf({ attempts, random }: { attempts: number; random: Random }): number {
  const cappedMilliseconds = Math.min(
    EDGE_RETRY_BASE_MILLISECONDS * EDGE_RETRY_GROWTH_FACTOR ** (attempts - 1),
    EDGE_RETRY_MAX_MILLISECONDS,
  );
  return Math.floor(cappedMilliseconds * (EDGE_RETRY_JITTER_FLOOR + EDGE_RETRY_JITTER_FLOOR * random.fraction()));
}
