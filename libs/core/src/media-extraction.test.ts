import { describe, expect, it } from 'vitest';
import {
  MEDIA_AUDIO_MAX_BYTES,
  MEDIA_DOCUMENT_MAX_BYTES,
  MEDIA_IMAGE_MAX_BYTES,
  MEDIA_JOB_BACKOFF_BASE_MILLISECONDS,
  MEDIA_JOB_BACKOFF_MAX_MILLISECONDS,
  MEDIA_TEXT_MAX_BYTES,
} from './constants';
import { backoffMillisecondsOf, MediaJobStatus, mediaJobStatusOf, MediaKind, mediaKindOf } from './media-extraction';

describe('mediaKindOf', () => {
  it.each([
    ['application/pdf', MediaKind.Document],
    ['text/html', MediaKind.Document],
    ['text/csv', MediaKind.Document],
    ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', MediaKind.Document],
    ['text/plain', MediaKind.Text],
    ['application/json', MediaKind.Text],
    ['image/svg+xml', MediaKind.Text],
    ['image/png', MediaKind.Image],
    ['image/jpeg', MediaKind.Image],
    ['audio/wav', MediaKind.Audio],
    ['video/mp4', MediaKind.Unsupported],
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

  it('marks media over its kind limit as too large', () => {
    expect(mediaJobStatusOf({ mime: 'text/plain', size: MEDIA_TEXT_MAX_BYTES + 1 })).toBe(MediaJobStatus.TooLarge);
    expect(mediaJobStatusOf({ mime: 'application/pdf', size: MEDIA_DOCUMENT_MAX_BYTES + 1 })).toBe(MediaJobStatus.TooLarge);
    expect(mediaJobStatusOf({ mime: 'image/png', size: MEDIA_IMAGE_MAX_BYTES + 1 })).toBe(MediaJobStatus.TooLarge);
    expect(mediaJobStatusOf({ mime: 'audio/wav', size: MEDIA_AUDIO_MAX_BYTES + 1 })).toBe(MediaJobStatus.TooLarge);
  });

  it('keeps media at its kind limit pending', () => {
    expect(mediaJobStatusOf({ mime: 'text/plain', size: 5 * 1024 * 1024 })).toBe(MediaJobStatus.Pending);
    expect(mediaJobStatusOf({ mime: 'image/png', size: MEDIA_IMAGE_MAX_BYTES })).toBe(MediaJobStatus.Pending);
  });
});

describe('backoffMillisecondsOf', () => {
  it('doubles from the base and stops at the maximum', () => {
    expect(backoffMillisecondsOf({ attempts: 0 })).toBe(MEDIA_JOB_BACKOFF_BASE_MILLISECONDS);
    expect(backoffMillisecondsOf({ attempts: 1 })).toBe(MEDIA_JOB_BACKOFF_BASE_MILLISECONDS * 2);
    expect(backoffMillisecondsOf({ attempts: 30 })).toBe(MEDIA_JOB_BACKOFF_MAX_MILLISECONDS);
  });
});
