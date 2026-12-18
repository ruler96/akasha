import { createServer } from 'node:http';
import {
  createMediaPreparer,
  createMediaTiler,
  magickImageConverter,
  pdfRenderNoteOf,
  runCommand,
  type PreparationInput,
} from '@akasha/media-preparer';
import { CONTAINER_PORT, WORK_DIRECTORY } from './constants';
import { createMediaService } from './media-service';

const preparer = createMediaPreparer({ run: runCommand, imageConverter: magickImageConverter({ run: runCommand }) });

const tiler = createMediaTiler({ run: runCommand });

const renderNoteOf = (input: PreparationInput) => pdfRenderNoteOf({ run: runCommand, input });

createServer(createMediaService({ preparer, renderNoteOf, tiler, workDirectory: WORK_DIRECTORY })).listen(CONTAINER_PORT);
