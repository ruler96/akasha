import type { CommandRunner } from '@akasha/core';
import type { MediaPreparation, MediaPreparer, MediaTiler } from '../../src/media-preparer-port';
import type { ImageConverter } from '../../src/image-converters-port';
import { mediaPreparationOf, mediaPreparerOf, mediaTilerOf } from '../../src/media-preparation';
import { toolboxFactoryOf } from '../../src/adapters/media-toolbox';

export function createMediaPreparation({
  run,
  imageConverter,
  textCeilingBytes,
}: {
  run: CommandRunner;
  imageConverter: ImageConverter;
  textCeilingBytes: number;
}): MediaPreparation {
  return mediaPreparationOf({ toolboxOf: toolboxFactoryOf({ run, imageConverter }), textCeilingBytes });
}

export function createMediaPreparer({
  run,
  imageConverter,
  textCeilingBytes,
}: {
  run: CommandRunner;
  imageConverter: ImageConverter;
  textCeilingBytes: number;
}): MediaPreparer {
  return mediaPreparerOf({ toolboxOf: toolboxFactoryOf({ run, imageConverter }), textCeilingBytes });
}

export function createMediaTiler({ run, imageConverter }: { run: CommandRunner; imageConverter: ImageConverter }): MediaTiler {
  return mediaTilerOf({ toolboxOf: toolboxFactoryOf({ run, imageConverter }) });
}
