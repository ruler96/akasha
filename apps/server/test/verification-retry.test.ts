import { type VerificationRepository, VERIFY_SOURCES_RATE_LIMIT, VERIFY_SOURCES_RATE_WINDOW_MS } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { MILLISECONDS_PER_SECOND } from '../src/constants';
import { verificationRetryAfterSeconds } from '../src/owner-verification-tools';

const RAN_AT_MILLISECONDS = Date.parse('2026-01-01T00:00:00.000Z');
const SECONDS_LEFT = 10;

describe('the verification window reads time from the injected clock', () => {
  it('answers with the seconds left until the oldest run leaves the window', async () => {
    const recentRuns = Array.from({ length: VERIFY_SOURCES_RATE_LIMIT }, () => ({
      happenedAt: new Date(RAN_AT_MILLISECONDS).toISOString(),
    }));
    const verificationRepository = { recentVerifications: async () => recentRuns } as unknown as VerificationRepository;
    const clock = { now: () => RAN_AT_MILLISECONDS + VERIFY_SOURCES_RATE_WINDOW_MS - SECONDS_LEFT * MILLISECONDS_PER_SECOND };
    expect(await verificationRetryAfterSeconds({ batchSize: 1, clock, verificationRepository })).toBe(SECONDS_LEFT);
  });
});
