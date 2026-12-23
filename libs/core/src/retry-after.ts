import { MILLISECONDS_PER_SECOND } from './constants';

export function retryAfterMillisecondsOf({ header, nowMilliseconds }: { header: string | null; nowMilliseconds: number }): number | null {
  if (header === null) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * MILLISECONDS_PER_SECOND;
  const untilMilliseconds = Date.parse(header);
  if (Number.isNaN(untilMilliseconds)) return null;
  return Math.max(0, untilMilliseconds - nowMilliseconds);
}
