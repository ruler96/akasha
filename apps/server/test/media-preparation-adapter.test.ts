import { describe, expect, it } from 'vitest';
import { containerPreparationPort } from '../src/media-preparation-adapter';
import { TransientPreparationError } from '../src/media-preparation-port';
import { MediaKind } from '@akasha/core';
import { mediaTilerOf } from '../src/media-tiler';

const INSTANCE = { ownerId: 'owner-one', sha256: 'c'.repeat(64) };
const RENDITION = { name: 'band-01.png', mime: 'image/png', size: 5 };

function portWith({ respond }: { respond: (path: string) => Response }) {
  const stub = {
    fetch: async (url: string) => respond(new URL(url).pathname),
  };
  return containerPreparationPort({ stubOf: () => stub as unknown as DurableObjectStub });
}

describe('the media preparation container port', () => {
  it('reports a status that is not in the contract as transient, so the job is retried', async () => {
    const port = portWith({ respond: () => Response.json({ status: 'bogus', reason: null, note: null, renditions: [] }) });
    await expect(port.status({ instance: INSTANCE })).rejects.toThrow(TransientPreparationError);
  });

  it('reports a download whose bytes differ from the announced size as transient', async () => {
    const port = portWith({ respond: () => new Response(new Uint8Array(RENDITION.size + 1)) });
    await expect(port.download({ instance: INSTANCE, name: RENDITION.name, size: RENDITION.size })).rejects.toThrow(
      TransientPreparationError,
    );
  });

  it('reports a tile answer without renditions as transient', async () => {
    const port = portWith({ respond: () => Response.json({ renditions: 'none' }) });
    await expect(port.tile({ instance: INSTANCE, mime: 'image/png', size: 1, bandCount: 3 })).rejects.toThrow(TransientPreparationError);
  });
});

describe('the media tiler', () => {
  it('returns the bands it tiled when the cleanup after them fails', async () => {
    const bytes = new Uint8Array(RENDITION.size).buffer;
    let cleanups = 0;
    const port = {
      cleanup: async () => {
        cleanups += 1;
        if (cleanups > 1) throw new Error('container gone');
      },
      upload: async () => ({ receivedBytes: 1 }),
      tile: async () => [RENDITION],
      download: async () => bytes,
      start: async () => undefined,
      status: async () => null,
    };
    const bands = await mediaTilerOf({ port, ownerId: INSTANCE.ownerId })({
      bytes: new Uint8Array(1).buffer,
      mime: 'image/png',
      kind: MediaKind.Image,
      name: INSTANCE.sha256,
    });
    expect(bands).toEqual([{ bytes, mime: RENDITION.mime }]);
  });
});
