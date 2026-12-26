import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { MEDIA_PDF_TEXT_CEILING_BYTES, systemClock } from '@akasha/core';
import { commandRunnerOf, invoke, MediaTool, PDF_FIRST_PAGE, mediaPreparerOf, toolboxFactoryOf } from '@akasha/media-preparer';
import { imageConverterOf } from '../src/adapters/image-converter';
import { join } from 'node:path';
import {
  FIXTURE_DIRECTORY_IN_CONTAINER,
  PREPARATION_TIMEOUT_MILLISECONDS,
  PROBE_TIMEOUT_MILLISECONDS,
  RAW_VIDEO_ARGS,
} from './tool-limits-constants';
import { runToolLimitsProbe } from './tool-limits-probe-run';

const probeRunner = commandRunnerOf({ timeoutMilliseconds: PROBE_TIMEOUT_MILLISECONDS });
const preparationRunner = commandRunnerOf({ timeoutMilliseconds: PREPARATION_TIMEOUT_MILLISECONDS });

const fileSystem = nodeFileSystemOf();

runToolLimitsProbe({
  clock: systemClock,
  probeRunner,
  prepare: mediaPreparerOf({
    toolboxOf: toolboxFactoryOf({ run: preparationRunner, imageConverter: imageConverterOf({ run: preparationRunner }) }),
    textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
  }),
  invokeSyntheticFfmpeg: () => invoke({ run: preparationRunner, tool: MediaTool.Ffmpeg, label: 'synthetic', args: RAW_VIDEO_ARGS }),
  createDirectory: () => fileSystem.makeTemporaryDirectory({ parent: fileSystem.temporaryParent(), prefix: 'probe-' }),
  fileSizeOf: async (path: string) => (await fileSystem.statOf({ path })).size,
  fixturePathOf: (name) => join(FIXTURE_DIRECTORY_IN_CONTAINER, name),
  firstPage: PDF_FIRST_PAGE,
}).catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
