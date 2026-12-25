import { MEDIA_PDF_TEXT_CEILING_BYTES } from '@akasha/core';
import { readArchive, createMediaPreparation, createMediaTiler, magickImageConverter, runCommand } from '@akasha/media-preparer';
import { CONTAINER_PORT, WORK_DIRECTORY } from './constants';
import { mediaServerOf } from './adapters/media-service';

const preparer = createMediaPreparation({
  read: readArchive,
  run: runCommand,
  imageConverter: magickImageConverter({ run: runCommand }),
  textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
});

const tiler = createMediaTiler({ run: runCommand });

void mediaServerOf({ preparer, tiler, workDirectory: WORK_DIRECTORY }).listen({ port: CONTAINER_PORT });
