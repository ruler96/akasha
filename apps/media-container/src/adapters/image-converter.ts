import type { CommandRunner } from '@akasha/core';
import { magickImageConverter, type ImageConverter } from '@akasha/media-preparer';

export function imageConverterOf({ run }: { run: CommandRunner }): ImageConverter {
  return magickImageConverter({ run });
}
