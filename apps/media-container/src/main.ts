import { MEDIA_PDF_TEXT_CEILING_BYTES } from '@akasha/core';
import { createMediaPreparation, createMediaTiler, magickImageConverter, mediaRenditionsOf, runCommand } from '@akasha/media-preparer';
import { CONTAINER_PORT, WORK_DIRECTORY } from './constants';
import { mediaServerOf } from './adapters/media-service';
import { serveOrExit } from './serve-or-exit';

const preparer = createMediaPreparation({
  mediaRenditions: mediaRenditionsOf,
  run: runCommand,
  imageConverter: magickImageConverter({ run: runCommand }),
  textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
});

const tiler = createMediaTiler({ run: runCommand });

void serveOrExit({
  listen: mediaServerOf({ preparer, tiler, workDirectory: WORK_DIRECTORY }).listen,
  port: CONTAINER_PORT,
  report: (message) => console.error(message),
  setExitCode: (code) => {
    process.exitCode = code;
  },
});
