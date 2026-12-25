import { systemClock, type Clock } from '@akasha/core';

export function systemClockOf(): Clock {
  return systemClock;
}
