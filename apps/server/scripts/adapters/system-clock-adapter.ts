import { type Clock } from '@akasha/core';
import { systemClock } from '@akasha/clock-adapters';

export function systemClockOf(): Clock {
  return systemClock;
}
