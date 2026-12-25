import { MEDIA_PDF_TEXT_CEILING_BYTES } from '@akasha/core';
import { createMediaPreparation, magickImageConverter, runCommand, type MediaPreparation } from '@akasha/media-preparer';

export function containerMediaPreparationOf(): MediaPreparation {
  return createMediaPreparation({
    run: runCommand,
    imageConverter: magickImageConverter({ run: runCommand }),
    textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
  });
}
