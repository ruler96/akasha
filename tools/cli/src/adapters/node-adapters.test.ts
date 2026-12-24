import { describe, expect, it } from 'vitest';
import { nodeEnvironmentOf, nodeFetcher, nodeRepeatOf, nodeRetryAdapters, nodeTimerOf, nodeWaiterOf } from './node-adapters';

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
    expect(nodeEnvironmentOf()).toBe(process.env);
  });

  it('waits for the given milliseconds', async () => {
    const startedAt = Date.now();
    await nodeWaiterOf()({ milliseconds: SHORT_MILLISECONDS });
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(SHORT_MILLISECONDS - 1);
  });

  it('runs a timer once and lets it be cancelled', async () => {
    const elapsed: string[] = [];
    nodeTimerOf()({ milliseconds: SHORT_MILLISECONDS, onElapsed: () => elapsed.push('fired') });
    nodeTimerOf()({ milliseconds: SHORT_MILLISECONDS, onElapsed: () => elapsed.push('cancelled') }).cancel();
    await nodeWaiterOf()({ milliseconds: SHORT_MILLISECONDS * 4 });
    expect(elapsed).toEqual(['fired']);
  });

  it('repeats until cancelled', async () => {
    let runs = 0;
    const repetition = nodeRepeatOf()({ milliseconds: SHORT_MILLISECONDS, run: () => (runs += 1) });
    await nodeWaiterOf()({ milliseconds: SHORT_MILLISECONDS * 6 });
    repetition.cancel();
    const runsAtCancel = runs;
    await nodeWaiterOf()({ milliseconds: SHORT_MILLISECONDS * 4 });
    expect(runsAtCancel).toBeGreaterThan(0);
    expect(runs).toBe(runsAtCancel);
  });
});
