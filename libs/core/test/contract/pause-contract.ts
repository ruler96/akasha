import { expect, it } from 'vitest';
import type { Pause } from '../../src/pause';

const SHORT_WAIT_MILLISECONDS = 1;

export function describePauseContract({ implementations }: { implementations: { name: string; pause: Pause }[] }): void {
  for (const { name, pause } of implementations) {
    it(`${name} resolves once the wait elapses`, async () => {
      await expect(pause({ milliseconds: SHORT_WAIT_MILLISECONDS, signal: new AbortController().signal })).resolves.toBeUndefined();
    });
  }
}
