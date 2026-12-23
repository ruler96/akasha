import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROGRESS_INTERVAL_MILLISECONDS } from './constants';
import { progressLineOf, ProgressUnit, withProgress } from './progress';
import { repeatEvery } from './node-adapters';

const LABEL = 'export';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('progress line', () => {
  it('shows the phase, the amount over the announced total, the rate and the time left', () => {
    const line = progressLineOf({
      label: LABEL,
      state: { phase: 'fetching pages', unit: ProgressUnit.Records, done: 500, total: 1000, alreadyDone: 0 },
      elapsedMilliseconds: 5000,
    });
    expect(line).toBe('export: fetching pages, 500 of 1000 records, 100 per second, ETA 00:05');
  });

  it('says the time left is unknown without a total or before any progress', () => {
    expect(
      progressLineOf({
        label: LABEL,
        state: { phase: 'verifying', unit: ProgressUnit.Pages, done: 3, total: null, alreadyDone: 0 },
        elapsedMilliseconds: 1000,
      }),
    ).toBe('export: verifying, 3 pages, 3 per second, ETA unknown');
    expect(
      progressLineOf({
        label: LABEL,
        state: { phase: 'starting', unit: ProgressUnit.Batches, done: 0, total: 4, alreadyDone: 0 },
        elapsedMilliseconds: 0,
      }),
    ).toBe('export: starting, 0 of 4 batches, 0 per second, ETA unknown');
  });

  it('computes the rate from the records of this run, not the ones a resumed export already had', () => {
    const line = progressLineOf({
      label: LABEL,
      state: { phase: 'fetching pages', unit: ProgressUnit.Records, done: 600, total: 1000, alreadyDone: 500 },
      elapsedMilliseconds: 5000,
    });
    expect(line).toBe('export: fetching pages, 600 of 1000 records, 20 per second, ETA 00:20');
  });

  it('never shows a negative time left when more is done than the total', () => {
    const line = progressLineOf({
      label: LABEL,
      state: { phase: 'sending batches', unit: ProgressUnit.Batches, done: 5, total: 4, alreadyDone: 0 },
      elapsedMilliseconds: 1000,
    });
    expect(line).toContain('ETA 00:00');
  });

  it('writes hours when the time left is an hour or more', () => {
    const line = progressLineOf({
      label: LABEL,
      state: { phase: 'fetching pages', unit: ProgressUnit.Records, done: 1, total: 3601, alreadyDone: 0 },
      elapsedMilliseconds: 1000,
    });
    expect(line).toContain('ETA 1:00:00');
  });
});

describe('withProgress', () => {
  it('schedules its interval through the injected repeat timer and cancels it when the command ends', async () => {
    const writes: string[] = [];
    const scheduled: number[] = [];
    let cancelled = 0;
    const result = await withProgress({
      label: LABEL,
      write: (text) => writes.push(text),
      now: () => 0,
      intervalMilliseconds: PROGRESS_INTERVAL_MILLISECONDS,
      repeat: ({ milliseconds, run }) => {
        scheduled.push(milliseconds);
        run();
        return { cancel: () => (cancelled += 1) };
      },
      run: async () => 'done',
    });
    expect(result).toBe('done');
    expect(scheduled).toEqual([PROGRESS_INTERVAL_MILLISECONDS]);
    expect(writes).toHaveLength(1);
    expect(cancelled).toBe(1);
  });

  it('writes a line on every interval, with the latest state, while the command runs', async () => {
    const writes: string[] = [];
    const finished = withProgress({
      label: LABEL,
      write: (text) => writes.push(text),
      now: () => Date.now(),
      intervalMilliseconds: PROGRESS_INTERVAL_MILLISECONDS,
      repeat: repeatEvery,
      run: async (progress) => {
        progress.update({ phase: 'fetching pages', unit: ProgressUnit.Records, done: 10, total: 20, alreadyDone: 0 });
        await new Promise<void>((resolve) => setTimeout(resolve, PROGRESS_INTERVAL_MILLISECONDS * 2));
        return 'done';
      },
    });
    await vi.advanceTimersByTimeAsync(PROGRESS_INTERVAL_MILLISECONDS);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toContain('fetching pages, 10 of 20 records');
    await vi.advanceTimersByTimeAsync(PROGRESS_INTERVAL_MILLISECONDS * 2);
    expect(await finished).toBe('done');
    const writesAtEnd = writes.length;
    await vi.advanceTimersByTimeAsync(PROGRESS_INTERVAL_MILLISECONDS * 3);
    expect(writes).toHaveLength(writesAtEnd);
  });

  it('stops writing once the command has failed', async () => {
    const writes: string[] = [];
    await expect(
      withProgress({
        label: LABEL,
        write: (text) => writes.push(text),
        now: () => Date.now(),
        intervalMilliseconds: PROGRESS_INTERVAL_MILLISECONDS,
        repeat: repeatEvery,
        run: async () => {
          throw new Error('boom');
        },
      }),
    ).rejects.toThrow('boom');
    await vi.advanceTimersByTimeAsync(PROGRESS_INTERVAL_MILLISECONDS * 3);
    expect(writes).toEqual([]);
  });

  it('writes a line at least every interval even when nothing has been reported yet', async () => {
    const writes: string[] = [];
    const finished = withProgress({
      label: LABEL,
      write: (text) => writes.push(text),
      now: () => Date.now(),
      intervalMilliseconds: PROGRESS_INTERVAL_MILLISECONDS,
      repeat: repeatEvery,
      run: () => new Promise<void>((resolve) => setTimeout(resolve, PROGRESS_INTERVAL_MILLISECONDS * 3 + 1)),
    });
    await vi.advanceTimersByTimeAsync(PROGRESS_INTERVAL_MILLISECONDS * 3 + 1);
    await finished;
    expect(writes).toHaveLength(3);
    expect(writes[0]).toContain('starting');
  });
});
