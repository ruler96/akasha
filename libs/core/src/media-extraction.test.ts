import { describe, expect, it } from 'vitest';
import { PDF_MIME, PreparationKind, pdfBodyTextOf, preparationKindOf, ZIP_MIME } from './media-extraction';
import {
  MEDIA_ARCHIVE_MAX_BYTES,
  MEDIA_AUDIO_MAX_BYTES,
  MEDIA_DOCUMENT_MAX_BYTES,
  MEDIA_IMAGE_MAX_BYTES,
  MEDIA_JOB_BACKOFF_BASE_MILLISECONDS,
  MEDIA_JOB_BACKOFF_MAX_MILLISECONDS,
  MEDIA_PDF_MAX_BYTES,
  MEDIA_MAX_BYTES,
} from './constants';
import {
  backoffMillisecondsOf,
  isPreparationNeeded,
  isSplitJobOf,
  isTextLayerPdfOf,
  MediaJobStatus,
  mediaJobStatusOf,
  MediaKind,
  mediaKindOf,
  unpreparedJobStatusOf,
  tooLargeReasonOf,
} from './media-extraction';

describe('mediaKindOf', () => {
  it.each([
    ['application/pdf', MediaKind.Document],
    ['text/html', MediaKind.Document],
    ['text/csv', MediaKind.Document],
    ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', MediaKind.Document],
    ['application/vnd.openxmlformats-officedocument.presentationml.presentation', MediaKind.Document],
    ['application/vnd.ms-powerpoint', MediaKind.Unsupported],
    ['application/zip', MediaKind.Archive],
    ['audio/ogg', MediaKind.Audio],
    ['audio/opus', MediaKind.Audio],
    ['text/plain', MediaKind.Text],
    ['application/json', MediaKind.Text],
    ['image/svg+xml', MediaKind.Text],
    ['image/png', MediaKind.Image],
    ['image/jpeg', MediaKind.Image],
    ['audio/wav', MediaKind.Audio],
    ['video/mp4', MediaKind.Video],
    ['video/quicktime', MediaKind.Video],
    ['image/heic', MediaKind.Image],
    ['image/tiff', MediaKind.Image],
    ['audio/aac', MediaKind.Audio],
    ['image/gif', MediaKind.Image],
    ['font/woff2', MediaKind.Unsupported],
    ['IMAGE/PNG', MediaKind.Image],
  ])('routes %s to %s', (mime, kind) => {
    expect(mediaKindOf({ mime })).toBe(kind);
  });
});

describe('mediaJobStatusOf', () => {
  it('marks unsupported kinds without extraction', () => {
    expect(mediaJobStatusOf({ mime: 'font/woff2', size: 10 })).toBe(MediaJobStatus.Unsupported);
  });

  it('marks text and documents over their limit as too large', () => {
    expect(mediaJobStatusOf({ mime: 'text/plain', size: MEDIA_MAX_BYTES + 1 })).toBe(MediaJobStatus.TooLarge);
    expect(mediaJobStatusOf({ mime: 'text/plain', size: 20 * 1024 * 1024 })).toBe(MediaJobStatus.Pending);
    expect(mediaJobStatusOf({ mime: 'application/pdf', size: MEDIA_PDF_MAX_BYTES + 1 })).toBe(MediaJobStatus.TooLarge);
  });

  it('keeps a PDF over the document limit pending, for its text layer, up to the PDF ceiling', () => {
    expect(mediaJobStatusOf({ mime: 'application/pdf', size: MEDIA_DOCUMENT_MAX_BYTES + 1 })).toBe(MediaJobStatus.Pending);
    expect(mediaJobStatusOf({ mime: 'application/pdf', size: MEDIA_PDF_MAX_BYTES })).toBe(MediaJobStatus.Pending);
  });

  it('keeps media that the server can prepare pending', () => {
    expect(mediaJobStatusOf({ mime: 'image/png', size: MEDIA_IMAGE_MAX_BYTES + 1 })).toBe(MediaJobStatus.Pending);
    expect(mediaJobStatusOf({ mime: 'audio/wav', size: MEDIA_AUDIO_MAX_BYTES + 1 })).toBe(MediaJobStatus.Pending);
    expect(mediaJobStatusOf({ mime: 'video/mp4', size: 10 })).toBe(MediaJobStatus.Pending);
    expect(mediaJobStatusOf({ mime: 'image/heic', size: 10 })).toBe(MediaJobStatus.Pending);
  });

  it('keeps media at its kind limit pending', () => {
    expect(mediaJobStatusOf({ mime: 'text/plain', size: 5 * 1024 * 1024 })).toBe(MediaJobStatus.Pending);
    expect(mediaJobStatusOf({ mime: 'image/png', size: MEDIA_IMAGE_MAX_BYTES })).toBe(MediaJobStatus.Pending);
  });
});

describe('isPreparationNeeded', () => {
  it.each([
    ['video/mp4', 10, true],
    ['image/heic', 10, true],
    ['IMAGE/HEIF', 10, true],
    ['image/tiff', 10, true],
    ['image/png', MEDIA_IMAGE_MAX_BYTES + 1, true],
    ['audio/mpeg', MEDIA_AUDIO_MAX_BYTES + 1, true],
    ['image/png', MEDIA_IMAGE_MAX_BYTES, false],
    ['audio/mpeg', MEDIA_AUDIO_MAX_BYTES, false],
    ['text/plain', MEDIA_MAX_BYTES + 1, false],
    ['application/pdf', MEDIA_DOCUMENT_MAX_BYTES + 1, true],
    ['font/woff2', 10, false],
  ])('answers %s of %d bytes with %s', (mime, size, expected) => {
    expect(isPreparationNeeded({ mime, size })).toBe(expected);
  });
});

describe('animated gif frames', () => {
  it('keeps a gif pending for the container, which turns its frames into images', () => {
    expect(isPreparationNeeded({ mime: 'image/gif', size: 1 })).toBe(true);
    expect(mediaJobStatusOf({ mime: 'image/gif', size: 1 })).toBe(MediaJobStatus.Pending);
  });
});

describe('ogg voice notes', () => {
  it('keeps an ogg or opus voice note pending for the container, which turns it into speech chunks', () => {
    expect(isPreparationNeeded({ mime: 'audio/ogg', size: 1 })).toBe(true);
    expect(isPreparationNeeded({ mime: 'audio/opus', size: 1 })).toBe(true);
  });

  it('keeps an aac recording pending for the container, which turns it into speech chunks', () => {
    expect(isPreparationNeeded({ mime: 'audio/aac', size: 1 })).toBe(true);
    expect(mediaJobStatusOf({ mime: 'audio/aac', size: 1 })).toBe(MediaJobStatus.Pending);
  });
});

describe('archives', () => {
  it('keeps a zip pending for the container up to the archive limit', () => {
    expect(mediaJobStatusOf({ mime: 'application/zip', size: MEDIA_ARCHIVE_MAX_BYTES })).toBe(MediaJobStatus.Pending);
    expect(isPreparationNeeded({ mime: 'application/zip', size: 1 })).toBe(true);
  });

  it('marks a zip over the archive limit too large, and names the limit', () => {
    expect(mediaJobStatusOf({ mime: 'application/zip', size: MEDIA_ARCHIVE_MAX_BYTES + 1 })).toBe(MediaJobStatus.TooLarge);
    expect(tooLargeReasonOf({ mime: 'application/zip', size: MEDIA_ARCHIVE_MAX_BYTES + 1 })).toBe(
      `archive of ${MEDIA_ARCHIVE_MAX_BYTES + 1} bytes is over the ${MEDIA_ARCHIVE_MAX_BYTES} bytes limit`,
    );
  });
});

describe('isTextLayerPdfOf', () => {
  it('is true for a PDF over the document limit only', () => {
    expect(isTextLayerPdfOf({ mime: 'application/pdf', size: MEDIA_DOCUMENT_MAX_BYTES + 1 })).toBe(true);
    expect(isTextLayerPdfOf({ mime: 'application/pdf', size: MEDIA_DOCUMENT_MAX_BYTES })).toBe(false);
    expect(isTextLayerPdfOf({ mime: 'image/png', size: MEDIA_DOCUMENT_MAX_BYTES + 1 })).toBe(false);
  });
});

describe('oversized CSV', () => {
  it('keeps an oversized CSV pending and not too large, so its job splits it into parts', () => {
    const oversizedCsv = { mime: 'text/csv', size: MEDIA_DOCUMENT_MAX_BYTES + 1 };
    expect(mediaJobStatusOf(oversizedCsv)).toBe(MediaJobStatus.Pending);
    expect(tooLargeReasonOf(oversizedCsv)).toBeNull();
    expect(isSplitJobOf(oversizedCsv)).toBe(true);
  });

  it('keeps a CSV within the document limit on the whole-file path', () => {
    expect(isSplitJobOf({ mime: 'text/csv', size: MEDIA_DOCUMENT_MAX_BYTES })).toBe(false);
  });
});

const TEXT_OVER_THIRTY_TWO_MIB_BYTES = 33 * 1024 * 1024;

describe('large text', () => {
  it('keeps a text over 32 MiB pending, so its job splits it into parts', () => {
    expect(mediaJobStatusOf({ mime: 'text/plain', size: TEXT_OVER_THIRTY_TWO_MIB_BYTES })).toBe(MediaJobStatus.Pending);
  });
});

describe('unpreparedJobStatusOf', () => {
  it('keeps video and convertible images unsupported and oversized media too large', () => {
    expect(unpreparedJobStatusOf({ mime: 'video/mp4' })).toBe(MediaJobStatus.Unsupported);
    expect(unpreparedJobStatusOf({ mime: 'image/heic' })).toBe(MediaJobStatus.Unsupported);
    expect(unpreparedJobStatusOf({ mime: 'image/png' })).toBe(MediaJobStatus.TooLarge);
    expect(unpreparedJobStatusOf({ mime: 'audio/wav' })).toBe(MediaJobStatus.TooLarge);
  });
});

describe('backoffMillisecondsOf', () => {
  it('doubles from the base and stops at the maximum', () => {
    expect(backoffMillisecondsOf({ attempts: 0 })).toBe(MEDIA_JOB_BACKOFF_BASE_MILLISECONDS);
    expect(backoffMillisecondsOf({ attempts: 1 })).toBe(MEDIA_JOB_BACKOFF_BASE_MILLISECONDS * 2);
    expect(backoffMillisecondsOf({ attempts: 30 })).toBe(MEDIA_JOB_BACKOFF_MAX_MILLISECONDS);
  });
});

describe('tooLargeReasonOf', () => {
  it('names the kind, its size and the limit when the media is over its limit', () => {
    expect(tooLargeReasonOf({ mime: 'text/plain', size: MEDIA_MAX_BYTES + 1 })).toBe(
      `text of ${MEDIA_MAX_BYTES + 1} bytes is over the ${MEDIA_MAX_BYTES} bytes limit`,
    );
  });

  it('answers null when the media is within its limit', () => {
    expect(tooLargeReasonOf({ mime: 'text/plain', size: MEDIA_MAX_BYTES })).toBeNull();
  });

  it('answers null for a PDF within the ceiling, because the container reads it and its status is not size-bound', () => {
    expect(tooLargeReasonOf({ mime: 'application/pdf', size: MEDIA_DOCUMENT_MAX_BYTES + 1 })).toBeNull();
  });

  it('names the PDF ceiling of its text layer when a PDF is over it', () => {
    expect(tooLargeReasonOf({ mime: 'application/pdf', size: MEDIA_PDF_MAX_BYTES + 1 })).toBe(
      `PDF of ${MEDIA_PDF_MAX_BYTES + 1} bytes is over the ${MEDIA_PDF_MAX_BYTES} bytes limit for its text layer`,
    );
  });
});

describe('pdfBodyTextOf', () => {
  it('drops the title, the metadata, the contents heading and the page headings of a converted PDF', () => {
    const markdown = '# Title\n## Metadata\nAuthor: x\n## Contents\n### Page 1\nBody one\n### Page 2\nBody two';
    expect(pdfBodyTextOf({ markdown }).trim()).toBe('Body one\n\nBody two');
  });
});

describe('preparationKindOf', () => {
  const SMALL_BYTES = 1024;

  it('prepares videos as video, before anything else', () => {
    expect(preparationKindOf({ mime: 'video/mp4', size: SMALL_BYTES })).toBe(PreparationKind.Video);
  });

  it('prepares gifs as gif', () => {
    expect(preparationKindOf({ mime: 'image/gif', size: SMALL_BYTES })).toBe(PreparationKind.Gif);
  });

  it('treats the speech-converted audio formats as speech source at any size', () => {
    expect(preparationKindOf({ mime: 'audio/ogg', size: SMALL_BYTES })).toBe(PreparationKind.SpeechSource);
    expect(preparationKindOf({ mime: 'AUDIO/OGG', size: SMALL_BYTES })).toBe(PreparationKind.SpeechSource);
  });

  it('treats audio over the audio ceiling as speech source and leaves small audio alone', () => {
    expect(preparationKindOf({ mime: 'audio/mpeg', size: MEDIA_AUDIO_MAX_BYTES + 1 })).toBe(PreparationKind.SpeechSource);
    expect(preparationKindOf({ mime: 'audio/mpeg', size: MEDIA_AUDIO_MAX_BYTES })).toBe(PreparationKind.NoRendition);
  });

  it('prepares pdfs as pdf and zips as archive', () => {
    expect(preparationKindOf({ mime: PDF_MIME, size: SMALL_BYTES })).toBe(PreparationKind.Pdf);
    expect(preparationKindOf({ mime: ZIP_MIME, size: SMALL_BYTES })).toBe(PreparationKind.Archive);
  });

  it('prepares convertible images at any size and other images only over the image ceiling', () => {
    expect(preparationKindOf({ mime: 'image/heic', size: SMALL_BYTES })).toBe(PreparationKind.Image);
    expect(preparationKindOf({ mime: 'image/jpeg', size: MEDIA_IMAGE_MAX_BYTES + 1 })).toBe(PreparationKind.Image);
    expect(preparationKindOf({ mime: 'image/jpeg', size: MEDIA_IMAGE_MAX_BYTES })).toBe(PreparationKind.NoRendition);
  });

  it('has no rendition for other media', () => {
    expect(preparationKindOf({ mime: 'text/plain', size: SMALL_BYTES })).toBe(PreparationKind.NoRendition);
  });
});
