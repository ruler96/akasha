import { DEFAULT_LOCALE, PORTUGUESE_LOCALE, KeychainWriteOutcome, LockState } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { reportingFailures } from './session-log';

const ATTEMPT = {
  lockWaitMilliseconds: 3,
  lockState: LockState.Held,
  answer: 200,
  keychainWrite: KeychainWriteOutcome.Ok,
  elapsedMilliseconds: 950,
};

describe('session log failures', () => {
  it('reports a failed append and keeps the refresh going', async () => {
    const reports: string[] = [];
    const failing = { append: () => Promise.reject(new Error('disk is full')), tail: async () => [] };
    const log = reportingFailures({ locale: DEFAULT_LOCALE, log: failing, report: (message) => reports.push(message) });
    await expect(log.append(ATTEMPT)).resolves.toBeUndefined();
    expect(reports).toEqual([expect.stringContaining('disk is full')]);
  });

  it('reports a failed append in Portuguese when the person reads Portuguese', async () => {
    const reports: string[] = [];
    const failing = { append: () => Promise.reject(new Error('disk is full')), tail: async () => [] };
    const log = reportingFailures({ locale: PORTUGUESE_LOCALE, log: failing, report: (message) => reports.push(message) });
    await log.append(ATTEMPT);
    expect(reports).toEqual(['log da sessão não gravado: disk is full']);
  });
});
