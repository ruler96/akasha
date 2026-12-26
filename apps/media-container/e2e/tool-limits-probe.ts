import { MEDIA_PDF_TEXT_CEILING_BYTES } from '@akasha/core';
import { systemClock } from '@akasha/clock-adapters';
import { commandRunnerOf, invoke, MediaTool, PDF_FIRST_PAGE, mediaPreparerOf, toolboxFactoryOf } from '@akasha/media-preparer';
import { magickImageConverter } from '@akasha/media-preparer/adapters';
import { mkdtemp, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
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

runToolLimitsProbe({
  clock: systemClock,
  probeRunner,
  prepare: mediaPreparerOf({
    toolboxOf: toolboxFactoryOf({ run: preparationRunner, imageConverter: magickImageConverter({ run: preparationRunner }) }),
    textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
  }),
  invokeSyntheticFfmpeg: () => invoke({ run: preparationRunner, tool: MediaTool.Ffmpeg, label: 'synthetic', args: RAW_VIDEO_ARGS }),
  createDirectory: () => mkdtemp(join(tmpdir(), 'probe-')),
  fileSizeOf: async (path: string) => (await stat(path)).size,
  fixturePathOf: (name) => join(FIXTURE_DIRECTORY_IN_CONTAINER, name),
  firstPage: PDF_FIRST_PAGE,
}).catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
