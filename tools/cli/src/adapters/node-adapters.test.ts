import { homedir } from 'node:os';
import { describe, expect, it, vi } from 'vitest';
import { HomeDirectoryMissingError } from '@akasha/core';
import {
  nodeEnvironmentOf,
  nodeFetcher,
  nodeRequiredHomeDirectoryOf,
  nodeRepeatOf,
  nodeRetryAdapters,
  nodeTimerOf,
  nodePauseOf,
} from './node-adapters';
import { NEVER_ABORTED_SIGNAL } from '../constants';

const SHORT_MILLISECONDS = 5;
const CLOCK_TOLERANCE_MILLISECONDS = 1000;

describe('node adapters', () => {
  it('builds retry adapters with a random jitter in [0, 1) and a clock that reads the current time', () => {
    const adapters = nodeRetryAdapters();
    expect(adapters.jitter()).toBeGreaterThanOrEqual(0);
    expect(adapters.jitter()).toBeLessThan(1);
    expect(Math.abs(adapters.clock() - Date.now())).toBeLessThan(CLOCK_TOLERANCE_MILLISECONDS);
  });

  it('builds a fetcher that is a function', () => {
    expect(typeof nodeFetcher()).toBe('function');
  });

  it('exposes the process environment', () => {
    expect(nodeEnvironmentOf().valueOf({ name: 'PATH' })).toBe(process.env.PATH);
  });

  it('waits for the given milliseconds', async () => {
    const startedAt = Date.now();
    await nodePauseOf()({ milliseconds: SHORT_MILLISECONDS, signal: NEVER_ABORTED_SIGNAL });
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(SHORT_MILLISECONDS - 1);
  });

  it('runs a timer once and lets it be cancelled', async () => {
    const elapsed: string[] = [];
    nodeTimerOf()({ milliseconds: SHORT_MILLISECONDS, onElapsed: () => elapsed.push('fired') });
    nodeTimerOf()({ milliseconds: SHORT_MILLISECONDS, onElapsed: () => elapsed.push('cancelled') }).cancel();
    await nodePauseOf()({ milliseconds: SHORT_MILLISECONDS * 4, signal: NEVER_ABORTED_SIGNAL });
    expect(elapsed).toEqual(['fired']);
  });

  it('repeats until cancelled', async () => {
    let runs = 0;
    const repetition = nodeRepeatOf()({ milliseconds: SHORT_MILLISECONDS, run: () => (runs += 1) });
    await nodePauseOf()({ milliseconds: SHORT_MILLISECONDS * 6, signal: NEVER_ABORTED_SIGNAL });
    repetition.cancel();
    const runsAtCancel = runs;
    await nodePauseOf()({ milliseconds: SHORT_MILLISECONDS * 4, signal: NEVER_ABORTED_SIGNAL });
    expect(runsAtCancel).toBeGreaterThan(0);
    expect(runs).toBe(runsAtCancel);
  });
});

vi.mock('node:os', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:os')>();
  return { ...original, homedir: vi.fn(original.homedir) };
});

describe('nodeRequiredHomeDirectoryOf', () => {
  it('returns the home directory of the process', () => {
    expect(nodeRequiredHomeDirectoryOf()()).toBe(homedir());
  });

  it('throws the missing home directory error when the process has none', () => {
    vi.mocked(homedir).mockImplementationOnce(() => {
      throw new Error('uv_os_homedir ENOENT');
    });
    expect(() => nodeRequiredHomeDirectoryOf()()).toThrow(HomeDirectoryMissingError);
  });
});
