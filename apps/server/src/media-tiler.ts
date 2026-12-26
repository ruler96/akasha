import { MEDIA_VISION_TILE_COUNT, type ExtractionInput, type MediaTiler, type TileBand } from '@akasha/core';
import { cleanUpPreparation } from './media-preparation-cleanup';
import type { MediaPreparationPort, PreparationInstance } from './media-preparation-port';

export function mediaTilerOf({ port, ownerId }: { port: MediaPreparationPort; ownerId: string }): MediaTiler {
  return async (input: ExtractionInput): Promise<TileBand[]> => {
    const instance: PreparationInstance = { ownerId, sha256: input.name };
    await port.cleanup({ instance });
    try {
      await port.upload({ instance, offset: 0, mime: input.mime, bytes: input.bytes });
      const renditions = await port.tile({
        instance,
        mime: input.mime,
        size: input.bytes.byteLength,
        bandCount: MEDIA_VISION_TILE_COUNT,
      });
      return await renditions.reduce<Promise<TileBand[]>>(
        async (previous, rendition) => [
          ...(await previous),
          { bytes: await port.download({ instance, name: rendition.name, size: rendition.size }), mime: rendition.mime },
        ],
        Promise.resolve([]),
      );
    } finally {
      await cleanUpPreparation({ port, instance });
    }
  };
}
