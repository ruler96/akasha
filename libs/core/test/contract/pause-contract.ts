import { expect, it } from 'vitest';
import type { Pause } from '../../src/pause-port';

const CONTRACT_BOUND_MILLISECONDS = 1_000;
const LONG_WAIT_MILLISECONDS = 60_000;
const SHORT_WAIT_MILLISECONDS = 1;

export function describePauseContract({ implementations }: { implementations: { name: string; pause: Pause }[] }): void {
  for (const { name, pause } of implementations) {
    it(`${name} resolves once the wait elapses`, async () => {
      await expect(pause({ milliseconds: SHORT_WAIT_MILLISECONDS, signal: new AbortController().signal })).resolves.toBeUndefined();
    });

    it(`${name} rejects with the abort reason as soon as the signal aborts`, async () => {
      const cancellation = new AbortController();
      const reason = new Error('cancelled');
      const waiting = pause({ milliseconds: LONG_WAIT_MILLISECONDS, signal: cancellation.signal });
      cancellation.abort(reason);
      await expect(withinBound(waiting)).rejects.toBe(reason);
    });

    it(`${name} rejects at once when the signal is already aborted`, async () => {
      const cancellation = new AbortController();
      const reason = new Error('already cancelled');
      cancellation.abort(reason);
      await expect(withinBound(pause({ milliseconds: LONG_WAIT_MILLISECONDS, signal: cancellation.signal }))).rejects.toBe(reason);
    });
  }
}

function withinBound(promise: Promise<void>): Promise<void> {
  return Promise.race([
    promise,
    new Promise<void>((_resolve, reject) => {
      setTimeout(() => reject(new Error('the pause did not settle within the bound')), CONTRACT_BOUND_MILLISECONDS);
    }),
  ]);
}
