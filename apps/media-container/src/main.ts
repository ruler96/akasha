import { createServer } from 'node:http';
import { createMediaPreparer, magickImageConverter, runCommand } from '@akasha/media-preparer';
import { CONTAINER_PORT, WORK_DIRECTORY } from './constants';
import { createMediaService } from './media-service';

const preparer = createMediaPreparer({ run: runCommand, imageConverter: magickImageConverter({ run: runCommand }) });

createServer(createMediaService({ preparer, workDirectory: WORK_DIRECTORY })).listen(CONTAINER_PORT);
