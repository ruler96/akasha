import { describe, expect, it } from 'vitest';
import { systemPause } from '../../src/adapters/pause-adapter';

const SHORT_PAUSE_MILLISECONDS = 1;
const LONG_PAUSE_MILLISECONDS = 60 * 1000;

describe('the system pause', () => {
  it('resolves once the pause has elapsed', async () => {
    const controller = new AbortController();
    await expect(systemPause({ milliseconds: SHORT_PAUSE_MILLISECONDS, signal: controller.signal })).resolves.toBeUndefined();
  });

  it('rejects with the abort reason when the signal aborts during the pause', async () => {
    const controller = new AbortController();
    const reason = new Error('stop waiting');
    const pausing = systemPause({ milliseconds: LONG_PAUSE_MILLISECONDS, signal: controller.signal });
    controller.abort(reason);
    await expect(pausing).rejects.toBe(reason);
  });

  it('rejects at once when the signal is already aborted', async () => {
    const controller = new AbortController();
    const reason = new Error('already stopped');
    controller.abort(reason);
    await expect(systemPause({ milliseconds: LONG_PAUSE_MILLISECONDS, signal: controller.signal })).rejects.toBe(reason);
  });
});
