import { describe, expect, it } from 'vitest';
import { MEDIA_PREPARATION_PORT_ATTEMPTS, MEDIA_PREPARATION_PORT_UNREACHABLE_MESSAGE } from '../src/constants';
import { MediaPreparationCore } from '../src/media-preparation-core';
import type { PreparationContainer } from '../src/types/media-preparation-core.types';

const FORWARDED_BODY = 'forwarded';
const FAILED_PROBES_BEFORE_READY = 2;
const NEVER_READY = Number.POSITIVE_INFINITY;

function containerAnsweringAfter({ failedProbes }: { failedProbes: number }) {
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
    fetchPort: async (input: Request | string) => {
      if (typeof input === 'string') {
        probes += 1;
        if (probes <= failedProbes) throw new Error('not listening');
        return new Response(null, { status: 200 });
      }
      return new Response(FORWARDED_BODY, { status: 200 });
    },
    isReachable: async () => {
      probes += 1;
      return probes > failedProbes;
    },
  };
  return { container: container as unknown as PreparationContainer, probeCount: () => probes };
}

describe('media preparation core readiness', () => {
  it('forwards the request once the container port answers the readiness probe', async () => {
    const { container, probeCount } = containerAnsweringAfter({ failedProbes: FAILED_PROBES_BEFORE_READY });
    const core = new MediaPreparationCore({ container: () => container, pause: () => Promise.resolve() });
    const response = await core.fetch(new Request('http://worker/media/status'));
    expect(await response.text()).toBe(FORWARDED_BODY);
    expect(probeCount()).toBe(FAILED_PROBES_BEFORE_READY + 1);
  });

  it('refuses with the unreachable message after the probe attempts when the port never answers', async () => {
    const { container, probeCount } = containerAnsweringAfter({ failedProbes: NEVER_READY });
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
