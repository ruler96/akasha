import type { CommandRunner } from '@akasha/core';
import type { ImageConverter } from '@akasha/media-preparer';
import { magickImageConverter } from '@akasha/media-preparer/adapters';

export function imageConverterOf({ run }: { run: CommandRunner }): ImageConverter {
  return magickImageConverter({ run });
}
