import { MEDIA_PDF_TEXT_CEILING_BYTES } from '@akasha/core';
import {
  createMediaPreparer,
  imageMagickProgramOf,
  magickImageConverter,
  MediaTool,
  programAliasRunnerOf,
  sipsImageConverter,
  type ImageConverter,
  type MediaPreparer,
} from '@akasha/media-preparer';
import { type CommandRunner } from '@akasha/core';
import { Platform } from './auth-constants';

function imageConverterOf({ run, platform }: { run: CommandRunner; platform: string }): ImageConverter {
  if (platform === Platform.Macos) return sipsImageConverter({ run });
  return magickImageConverter({ run });
}

export async function localPreparerOf({ run, platform }: { run: CommandRunner; platform: string }): Promise<MediaPreparer> {
  const magickProgram = await imageMagickProgramOf({ run });
  const aliasedRun = programAliasRunnerOf({ run, from: MediaTool.Magick, to: magickProgram });
  return createMediaPreparer({
    run: aliasedRun,
    imageConverter: imageConverterOf({ run: aliasedRun, platform }),
    textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
  });
}
