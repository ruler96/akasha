import { describe, expect, it } from 'vitest';
import { todayIsoDate } from '../src/time';

describe('todayIsoDate', () => {
  it('is the day in the owner zone, not the UTC day', () => {
    const clock = { now: () => Date.parse('2026-12-22T02:30:00Z') };
    expect(todayIsoDate({ clock, timeZone: 'America/Sao_Paulo' })).toBe('2026-12-21');
    expect(todayIsoDate({ clock, timeZone: 'UTC' })).toBe('2026-12-22');
  });
});
