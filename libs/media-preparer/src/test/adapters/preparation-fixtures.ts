import type { CommandRunner } from '@akasha/core';
import type { ImageConverter } from '../../image-converters-port';
import { mediaPreparationOf, mediaPreparerOf, mediaTilerOf } from '../../media-preparation';
import { toolboxFactoryOf } from '../../adapters/media-toolbox';

export function createMediaPreparation({
  run,
  imageConverter,
  textCeilingBytes,
}: {
  run: CommandRunner;
  imageConverter: ImageConverter;
  textCeilingBytes: number;
}) {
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
}) {
  return mediaPreparerOf({ toolboxOf: toolboxFactoryOf({ run, imageConverter }), textCeilingBytes });
}

export function createMediaTiler({ run, imageConverter }: { run: CommandRunner; imageConverter: ImageConverter }) {
  return mediaTilerOf({ toolboxOf: toolboxFactoryOf({ run, imageConverter }) });
}
