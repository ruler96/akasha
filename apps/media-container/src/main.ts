import { MEDIA_PDF_TEXT_CEILING_BYTES } from '@akasha/core';
import { createMediaPreparation, createMediaTiler, runCommand } from '@akasha/media-preparer';
import { CONTAINER_PORT, WORK_DIRECTORY } from './constants';
import { imageConverterOf } from './adapters/image-converter';
import { mediaServerOf } from './adapters/media-service';

const preparer = createMediaPreparation({
  run: runCommand,
  imageConverter: imageConverterOf({ run: runCommand }),
  textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
});

const tiler = createMediaTiler({ run: runCommand });

void mediaServerOf({ preparer, tiler, workDirectory: WORK_DIRECTORY }).listen({ port: CONTAINER_PORT });
