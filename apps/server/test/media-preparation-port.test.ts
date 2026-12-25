import { describe, expect, it } from 'vitest';
import { mediaPreparationPortOf, type MediaPreparationPort } from '../src/media-preparation-port';

const UNUSED = () => Promise.reject(new Error('the test port is not called'));

function portStub(): MediaPreparationPort {
  return { upload: UNUSED, start: UNUSED, status: UNUSED, tile: UNUSED, download: UNUSED, cleanup: UNUSED };
}

describe('mediaPreparationPortOf', () => {
  it('has no port and binds none when no preparer is bound', () => {
    let bindCount = 0;
    const port = mediaPreparationPortOf({
      namespace: undefined,
      bindPort: () => {
        bindCount += 1;
        return portStub();
      },
    });
    expect(port).toBeNull();
    expect(bindCount).toBe(0);
  });

  it('binds the port to the bound preparer namespace', () => {
    const namespace = {} as DurableObjectNamespace;
    let boundNamespace: unknown = null;
    const port = mediaPreparationPortOf({
      namespace,
      bindPort: (input) => {
        boundNamespace = input.namespace;
        return portStub();
      },
    });
    expect(port).not.toBeNull();
    expect(boundNamespace).toBe(namespace);
  });
});
