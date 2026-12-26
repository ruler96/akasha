import { expect, it } from 'vitest';
import type { Pause } from '../src/pause-port';

export function describePauseContract({ implementations }: { implementations: { name: string; pause: Pause }[] }): void {
  for (const { name, pause } of implementations) {
    it(`${name} rejects with the abort reason when the signal is already aborted`, async () => {
      const cancellation = new AbortController();
      const reason = new Error('cancelled');
      cancellation.abort(reason);
      await expect(pause({ milliseconds: 1, signal: cancellation.signal })).rejects.toBe(reason);
    });
  }
}
