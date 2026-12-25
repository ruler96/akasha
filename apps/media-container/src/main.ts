import { createMediaTiler, PDF_FIRST_PAGE, runCommand } from '@akasha/media-preparer';
import { CONTAINER_PORT, WORK_DIRECTORY } from './constants';
import { mediaServerOf } from './adapters/media-service';
import { containerMediaPreparationOf } from './adapters/container-media-preparation';
import { mediaRulesOf } from './media-rules';

const tiler = createMediaTiler({ run: runCommand });

void mediaServerOf({
  preparer: containerMediaPreparationOf(),
  tiler,
  workDirectory: WORK_DIRECTORY,
  rules: mediaRulesOf({ firstPage: PDF_FIRST_PAGE }),
}).listen({
  port: CONTAINER_PORT,
});
