import { MEDIA_PDF_TEXT_CEILING_BYTES } from '@akasha/core';
import { COMMAND_TIMEOUT_MILLISECONDS, createMediaPreparation, createMediaTiler, magickImageConverter } from '@akasha/media-preparer';
import { commandRunnerOf, zipArchiveReaderOf } from '@akasha/media-preparer/adapters';

const runCommand = commandRunnerOf({ timeoutMilliseconds: COMMAND_TIMEOUT_MILLISECONDS });

import { CONTAINER_PORT, WORK_DIRECTORY } from './constants';
import { mediaServerOf } from './adapters/media-service';

const preparer = createMediaPreparation({
  read: zipArchiveReaderOf(),
  run: runCommand,
  imageConverter: magickImageConverter({ run: runCommand }),
  textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
});

const tiler = createMediaTiler({ run: runCommand });

void mediaServerOf({ preparer, tiler, workDirectory: WORK_DIRECTORY }).listen({ port: CONTAINER_PORT });
