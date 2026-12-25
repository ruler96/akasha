import { MEDIA_PDF_TEXT_CEILING_BYTES } from '@akasha/core';
import { createMediaPreparation, createMediaTiler, magickImageConverter, runCommand } from '@akasha/media-preparer';
import { BIND_FAILURE_EXIT_CODE, CONTAINER_PORT, WORK_DIRECTORY } from './constants';
import { mediaServerOf } from './adapters/media-service';

const preparer = createMediaPreparation({
  run: runCommand,
  imageConverter: magickImageConverter({ run: runCommand }),
  textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
});

const tiler = createMediaTiler({ run: runCommand });

void mediaServerOf({ preparer, tiler, workDirectory: WORK_DIRECTORY })
  .listen({ port: CONTAINER_PORT })
  .catch((error: Error) => {
    console.error(error.message);
    process.exitCode = BIND_FAILURE_EXIT_CODE;
  });
