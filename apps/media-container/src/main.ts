import { createServer } from 'node:http';
import { createMediaPreparation, createMediaTiler, magickImageConverter, runCommand } from '@akasha/media-preparer';
import { CONTAINER_PORT, WORK_DIRECTORY } from './constants';
import { createMediaService } from './media-service';

const preparer = createMediaPreparation({ run: runCommand, imageConverter: magickImageConverter({ run: runCommand }) });

const tiler = createMediaTiler({ run: runCommand });

createServer(createMediaService({ preparer, tiler, workDirectory: WORK_DIRECTORY })).listen(CONTAINER_PORT);
