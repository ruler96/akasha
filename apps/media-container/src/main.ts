import { MEDIA_PDF_TEXT_CEILING_BYTES } from '@akasha/core';
import { mediaPreparationOf, mediaTilerOf, toolboxFactoryOf, runCommand } from '@akasha/media-preparer';
import { ALL_INTERFACES_HOST, CONTAINER_PORT, WORK_DIRECTORY } from './constants';
import { imageConverterOf } from './adapters/image-converter';
import { mediaServerOf } from './adapters/media-service';
import { createPreparationMachine } from './preparation-machine';
import { serveOrExit } from './serve-or-exit';

const toolboxOf = toolboxFactoryOf({ run: runCommand, imageConverter: imageConverterOf({ run: runCommand }) });

const preparer = mediaPreparationOf({ toolboxOf, textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES });

const tiler = mediaTilerOf({ toolboxOf });

void serveOrExit({
  listen: mediaServerOf({ preparer, tiler, workDirectory: WORK_DIRECTORY, machine: createPreparationMachine() }).listen,
  host: ALL_INTERFACES_HOST,
  port: CONTAINER_PORT,
  report: (message) => console.error(message),
  setExitCode: (code) => {
    process.exitCode = code;
  },
});
