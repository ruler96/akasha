import {
  createMediaPreparer,
  magickImageConverter,
  sipsImageConverter,
  type CommandRunner,
  type ImageConverter,
  type MediaPreparer,
} from '@akasha/media-preparer';
import { Platform } from './auth-constants';

function imageConverterOf({ run, platform }: { run: CommandRunner; platform: string }): ImageConverter {
  if (platform === Platform.Macos) return sipsImageConverter({ run });
  return magickImageConverter({ run });
}

export function localPreparerOf({ run, platform }: { run: CommandRunner; platform: string }): MediaPreparer {
  return createMediaPreparer({ run, imageConverter: imageConverterOf({ run, platform }) });
}
