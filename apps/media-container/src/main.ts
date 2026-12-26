import { MEDIA_PDF_TEXT_CEILING_BYTES } from '@akasha/core';
import { createMediaPreparation, createMediaTiler, runCommand } from '@akasha/media-preparer';
import { CONTAINER_PORT, WORK_DIRECTORY } from './constants';
import { imageConverterOf } from './adapters/image-converter';
import { mediaServerOf } from './adapters/media-service';
import { createPreparationMachine } from './preparation-machine';
import { serveOrExit } from './serve-or-exit';

const preparer = createMediaPreparation({
  run: runCommand,
  imageConverter: imageConverterOf({ run: runCommand }),
  textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
});

const tiler = createMediaTiler({ run: runCommand });

void serveOrExit({
  listen: mediaServerOf({ preparer, tiler, workDirectory: WORK_DIRECTORY, machine: createPreparationMachine() }).listen,
  port: CONTAINER_PORT,
  report: (message) => console.error(message),
  setExitCode: (code) => {
    process.exitCode = code;
  },
});
