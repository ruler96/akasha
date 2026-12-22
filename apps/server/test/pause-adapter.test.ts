import { afterEach, describe, expect, it, vi } from 'vitest';
import { systemPause } from '../src/pause-adapter';

describe('systemPause', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('clears its timer and rejects with the reason when the signal aborts', async () => {
    vi.useFakeTimers();
    const cancellation = new AbortController();
    const reason = new Error('cancelled');
    const waiting = systemPause({ milliseconds: 1_000, signal: cancellation.signal });
    expect(vi.getTimerCount()).toBe(1);
    cancellation.abort(reason);
    expect(vi.getTimerCount()).toBe(0);
    await expect(waiting).rejects.toBe(reason);
  });
});
