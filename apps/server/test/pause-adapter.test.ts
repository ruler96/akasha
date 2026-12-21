import { afterEach, describe, expect, it, vi } from 'vitest';
import { systemPause } from '../src/pause-adapter';

describe('systemPause', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('clears its timer when the signal aborts', () => {
    vi.useFakeTimers();
    const cancellation = new AbortController();
    void systemPause({ milliseconds: 1_000, signal: cancellation.signal });
    expect(vi.getTimerCount()).toBe(1);
    cancellation.abort();
    expect(vi.getTimerCount()).toBe(0);
  });
});
