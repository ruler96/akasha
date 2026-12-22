import { HANDOFF_LIFETIME_DAYS, MILLISECONDS_PER_DAY, MILLISECONDS_PER_HOUR, type Clock } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { handoffLiveSinceOf } from '../src/handoffs';

const NOW_MILLISECONDS = Date.parse('2026-12-21T12:00:00.000Z');
const fakeClock: Clock = { now: () => NOW_MILLISECONDS };

describe('handoff lifetime cutoff', () => {
  it('is the injected clock minus the lifetime', () => {
    expect(handoffLiveSinceOf({ clock: fakeClock })).toBe(
      new Date(NOW_MILLISECONDS - HANDOFF_LIFETIME_DAYS * MILLISECONDS_PER_DAY).toISOString(),
    );
  });

  it('keeps a handoff 6 days 23 hours old and drops one 7 days 1 hour old', () => {
    const since = handoffLiveSinceOf({ clock: fakeClock });
    const sixDaysTwentyThreeHoursOld = new Date(NOW_MILLISECONDS - (6 * MILLISECONDS_PER_DAY + 23 * MILLISECONDS_PER_HOUR)).toISOString();
    const sevenDaysOneHourOld = new Date(NOW_MILLISECONDS - (7 * MILLISECONDS_PER_DAY + MILLISECONDS_PER_HOUR)).toISOString();
    expect(sixDaysTwentyThreeHoursOld > since).toBe(true);
    expect(sevenDaysOneHourOld > since).toBe(false);
  });
});
