import { describe, expect, it } from 'vitest';
import { MEDIA_PREPARATION_PORT_ATTEMPTS, MEDIA_PREPARATION_PORT_UNREACHABLE_MESSAGE } from '../src/constants';
import { MediaPreparationCore, type PreparationContainer } from '../src/media-preparation-core';

function containerNeverListening() {
  let running = false;
  let probes = 0;
  const container = {
    get running() {
      return running;
    },
    start: () => {
      running = true;
    },
    setInactivityTimeout: async () => undefined,
    destroy: async () => undefined,
    fetchPort: async () => {
      probes += 1;
      throw new Error('not listening');
    },
  };
  return { container: container as unknown as PreparationContainer, probeCount: () => probes };
}

describe('media preparation core readiness refusal', () => {
  it('rejects the caller with the unreachable message after the probe attempts, without an unhandled rejection', async () => {
    const { container, probeCount } = containerNeverListening();
    const core = new MediaPreparationCore({ container: () => container, pause: () => Promise.resolve() });
    const outcome = await core.fetch(new Request('http://worker/media/status')).then(
      () => null,
      (error: unknown) => error,
    );
    expect(outcome).toBeInstanceOf(Error);
    expect((outcome as Error).message).toBe(MEDIA_PREPARATION_PORT_UNREACHABLE_MESSAGE);
    expect(probeCount()).toBe(MEDIA_PREPARATION_PORT_ATTEMPTS);
  });
});
