import { MEDIA_PDF_TEXT_CEILING_BYTES } from '@akasha/core';
import { magickImageConverter, sipsImageConverter } from './image-converters';
import type { ImageConverter } from '../image-converters-port';
import { programAliasRunnerOf, imageMagickProgramOf } from './imagemagick-program';
import { createMediaPreparer } from './media-preparer';
import type { MediaPreparer } from '../media-preparer-port';
import { MediaTool } from '../media-tool-names';
import type { RenditionPlanner } from '../types/rendition-planner.types';
import { type CommandRunner } from '@akasha/core';

function imageConverterOf({ run, prefersSips }: { run: CommandRunner; prefersSips: boolean }): ImageConverter {
  if (prefersSips) return sipsImageConverter({ run });
  return magickImageConverter({ run });
}

export async function localPreparerOf({
  run,
  prefersSips,
  planner,
}: {
  run: CommandRunner;
  prefersSips: boolean;
  planner: RenditionPlanner;
}): Promise<MediaPreparer> {
  const magickProgram = await imageMagickProgramOf({ run });
  const aliasedRun = programAliasRunnerOf({ run, from: MediaTool.Magick, to: magickProgram });
  return createMediaPreparer({
    planner,
    run: aliasedRun,
    imageConverter: imageConverterOf({ run: aliasedRun, prefersSips }),
    textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
  });
}
