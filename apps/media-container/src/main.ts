import { MEDIA_PDF_TEXT_CEILING_BYTES } from '@akasha/core';
import { createServer } from 'node:http';
import { createMediaPreparation, createMediaTiler, magickImageConverter, runCommand } from '@akasha/media-preparer';
import { CONTAINER_PORT, WORK_DIRECTORY } from './constants';
import { createMediaService } from './adapters/media-service';

const preparer = createMediaPreparation({
  run: runCommand,
  imageConverter: magickImageConverter({ run: runCommand }),
  textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
});

const tiler = createMediaTiler({ run: runCommand });

createServer(createMediaService({ preparer, tiler, workDirectory: WORK_DIRECTORY })).listen(CONTAINER_PORT);
