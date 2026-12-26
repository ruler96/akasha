import { magickImageConverter, sipsImageConverter } from './image-converters';
import type { ImageConverter } from '../image-converters-port';
import { programAliasRunnerOf, imageMagickProgramOf } from './imagemagick-program';
import { toolboxFactoryOf } from './media-toolbox';
import { MediaTool } from './media-tool';
import type { MediaToolboxOf } from '../types/rendition-plan.types';
import { type CommandRunner } from '@akasha/core';

function imageConverterOf({ run, prefersSips }: { run: CommandRunner; prefersSips: boolean }): ImageConverter {
  if (prefersSips) return sipsImageConverter({ run });
  return magickImageConverter({ run });
}

export async function localToolboxOf({ run, prefersSips }: { run: CommandRunner; prefersSips: boolean }): Promise<MediaToolboxOf> {
  const magickProgram = await imageMagickProgramOf({ run });
  const aliasedRun = programAliasRunnerOf({ run, from: MediaTool.Magick, to: magickProgram });
  return toolboxFactoryOf({ run: aliasedRun, imageConverter: imageConverterOf({ run: aliasedRun, prefersSips }) });
}
