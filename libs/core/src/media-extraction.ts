import {
  MEDIA_ARCHIVE_MAX_BYTES,
  MEDIA_AUDIO_MAX_BYTES,
  MEDIA_DOCUMENT_MAX_BYTES,
  MEDIA_IMAGE_MAX_BYTES,
  MEDIA_JOB_BACKOFF_BASE_MILLISECONDS,
  MEDIA_JOB_BACKOFF_MAX_MILLISECONDS,
  MEDIA_PDF_MAX_BYTES,
  MEDIA_MAX_BYTES,
  MEDIA_FONT_MIME_PREFIX,
  MEDIA_FONT_NO_TEXT_REASON,
  MEDIA_NOT_SUPPORTED_YET_REASON,
  TEXT_MAX_LENGTH,
  PDF_MARKDOWN_TITLE_PATTERN,
  PDF_MARKDOWN_METADATA_PATTERN,
  PDF_MARKDOWN_CONTENTS_HEADING_PATTERN,
  PDF_MARKDOWN_PAGE_HEADING_PATTERN,
} from './constants';
import { IMAGE_MIME_PREFIX } from './media-sniff';

export enum MediaJobStatus {
  Pending = 'pending',
  Done = 'done',
  Held = 'held',
  Failed = 'failed',
  Rendered = 'rendered',
  Unsupported = 'unsupported',
  TooLarge = 'too_large',
}

export enum MediaKind {
  Text = 'text',
  Document = 'document',
  Archive = 'archive',
  Image = 'image',
  Audio = 'audio',
  Video = 'video',
  Unsupported = 'unsupported',
}

export enum ExtractionOutcome {
  Text = 'text',
  NoText = 'no_text',
}

export type ExtractedText = { outcome: ExtractionOutcome.Text; text: string } | { outcome: ExtractionOutcome.NoText };

export type ExtractionInput = { bytes: ArrayBuffer; mime: string; kind: MediaKind; name: string };

export interface MediaTextExtractor {
  extract(input: ExtractionInput): Promise<ExtractedText>;
}

export class TransientExtractionError extends Error {}

export class VisionTruncatedError extends Error {}

export class UnsupportedMediaError extends Error {}

export type TileBand = { bytes: ArrayBuffer; mime: string };

export type MediaTiler = (input: ExtractionInput) => Promise<TileBand[]>;

export class QuotaExhaustedError extends Error {}

export class BudgetExhaustedError extends Error {}

export const PDF_MIME = 'application/pdf';
export const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const CSV_MIME = 'text/csv';
const EMAIL_MIME = 'message/rfc822';
const CONVERTIBLE_IMAGE_MIMES: string[] = ['image/heic', 'image/heif', 'image/tiff'];
const GIF_MIME = 'image/gif';
const VIDEO_MIME_PREFIX = 'video/';
const AUDIO_MIME_PREFIX = 'audio/';
export const ZIP_MIME = 'application/zip';
const GENERIC_MIME = 'application/octet-stream';
const ARCHIVE_MIMES: string[] = [ZIP_MIME];
const DOCUMENT_MIMES: string[] = [
  PDF_MIME,
  'text/html',
  'application/xhtml+xml',
  CSV_MIME,
  EMAIL_MIME,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  PPTX_MIME,
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.apple.numbers',
];
const TEXT_MIMES: string[] = ['application/json', 'application/xml', 'image/svg+xml'];
const TEXT_MIME_PREFIX = 'text/';
const IMAGE_MIMES: string[] = ['image/png', 'image/jpeg', 'image/webp', GIF_MIME, ...CONVERTIBLE_IMAGE_MIMES];
const OGG_MIMES: string[] = ['audio/ogg', 'audio/opus'];
const AAC_MIME = 'audio/aac';
const SPEECH_CONVERTED_MIMES: string[] = [...OGG_MIMES, AAC_MIME];
const AUDIO_MIMES: string[] = ['audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/mp4', 'audio/x-m4a', ...SPEECH_CONVERTED_MIMES];

const MAX_BYTES_BY_KIND: Record<MediaKind, number | null> = {
  [MediaKind.Text]: MEDIA_MAX_BYTES,
  [MediaKind.Document]: MEDIA_DOCUMENT_MAX_BYTES,
  [MediaKind.Archive]: MEDIA_ARCHIVE_MAX_BYTES,
  [MediaKind.Image]: MEDIA_IMAGE_MAX_BYTES,
  [MediaKind.Audio]: MEDIA_AUDIO_MAX_BYTES,
  [MediaKind.Video]: null,
  [MediaKind.Unsupported]: null,
};

export function isEmailOf({ mime }: { mime: string }): boolean {
  return mime.toLowerCase() === EMAIL_MIME;
}

export function mediaKindOf({ mime }: { mime: string }): MediaKind {
  const normalized = mime.toLowerCase();
  if (DOCUMENT_MIMES.includes(normalized)) return MediaKind.Document;
  if (ARCHIVE_MIMES.includes(normalized)) return MediaKind.Archive;
  if (normalized.startsWith(TEXT_MIME_PREFIX) || TEXT_MIMES.includes(normalized)) return MediaKind.Text;
  if (IMAGE_MIMES.includes(normalized)) return MediaKind.Image;
  if (AUDIO_MIMES.includes(normalized)) return MediaKind.Audio;
  if (normalized.startsWith(VIDEO_MIME_PREFIX)) return MediaKind.Video;
  return MediaKind.Unsupported;
}

export const TEXT_LAYER_MIME = 'text/plain';

export function isTextLayerPdfOf({ mime, size }: { mime: string; size: number }): boolean {
  return mime.toLowerCase() === PDF_MIME && size > MEDIA_DOCUMENT_MAX_BYTES;
}

export function isCsvOf({ mime }: { mime: string }): boolean {
  return mime.toLowerCase() === CSV_MIME;
}

function maxBytesOf({ mime }: { mime: string }): number | null {
  if (isCsvOf({ mime })) return MEDIA_MAX_BYTES;
  return MAX_BYTES_BY_KIND[mediaKindOf({ mime })];
}

export function isSplitJobOf({ mime, size }: { mime: string; size: number }): boolean {
  const isLongText = mediaKindOf({ mime }) === MediaKind.Text && size > TEXT_MAX_LENGTH;
  const isOversizedCsv = isCsvOf({ mime }) && size > MEDIA_DOCUMENT_MAX_BYTES && size <= MEDIA_MAX_BYTES;
  return isLongText || isOversizedCsv;
}

function isPdfOverCeilingOf({ mime, size }: { mime: string; size: number }): boolean {
  return mime.toLowerCase() === PDF_MIME && size > MEDIA_PDF_MAX_BYTES;
}

export function isPreparationNeeded({ mime, size }: { mime: string; size: number }): boolean {
  const kind = mediaKindOf({ mime });
  if (kind === MediaKind.Video) return true;
  if (mime.toLowerCase() === GIF_MIME) return true;
  if (kind === MediaKind.Archive) return size <= MEDIA_ARCHIVE_MAX_BYTES;
  if (SPEECH_CONVERTED_MIMES.includes(mime.toLowerCase())) return true;
  if (isTextLayerPdfOf({ mime, size })) return true;
  if (kind === MediaKind.Image && CONVERTIBLE_IMAGE_MIMES.includes(mime.toLowerCase())) return true;
  const maxBytes = MAX_BYTES_BY_KIND[kind];
  const isSizedKind = kind === MediaKind.Image || kind === MediaKind.Audio;
  return isSizedKind && maxBytes !== null && size > maxBytes;
}

export function isPreparableMediaOf({ mime, size }: { mime: string; size: number }): boolean {
  return isPreparationNeeded({ mime, size }) || mime.toLowerCase() === PDF_MIME;
}

export function unpreparedJobStatusOf({ mime }: { mime: string }): MediaJobStatus {
  const isUnconvertible = mediaKindOf({ mime }) === MediaKind.Video || CONVERTIBLE_IMAGE_MIMES.includes(mime.toLowerCase());
  if (isUnconvertible) return MediaJobStatus.Unsupported;
  return MediaJobStatus.TooLarge;
}

export function isGenericMimeOf({ mime }: { mime: string }): boolean {
  return mime.toLowerCase() === GENERIC_MIME;
}

export function mediaJobStatusOf({ mime, size }: { mime: string; size: number }): MediaJobStatus {
  if (isGenericMimeOf({ mime })) return MediaJobStatus.Pending;
  if (isPdfOverCeilingOf({ mime, size })) return MediaJobStatus.TooLarge;
  if (isPreparationNeeded({ mime, size })) return MediaJobStatus.Pending;
  const kind = mediaKindOf({ mime });
  if (kind === MediaKind.Unsupported) return MediaJobStatus.Unsupported;
  const maxBytes = maxBytesOf({ mime });
  if (maxBytes !== null && size > maxBytes) return MediaJobStatus.TooLarge;
  return MediaJobStatus.Pending;
}

export type RefusedMedia = { sha256: string; reason: string };

export function unsupportedReasonOf({ mime }: { mime: string }): string {
  if (mime.toLowerCase().startsWith(MEDIA_FONT_MIME_PREFIX)) return `not supported: ${mime}, ${MEDIA_FONT_NO_TEXT_REASON}`;
  return `${MEDIA_NOT_SUPPORTED_YET_REASON}: ${mime}`;
}

export function refusedMediaOf({ media }: { media: { sha256: string; mime: string; size: number }[] }): RefusedMedia[] {
  return media
    .filter(({ mime, size }) => mediaJobStatusOf({ mime, size }) === MediaJobStatus.Unsupported)
    .map(({ sha256, mime }) => ({ sha256, reason: unsupportedReasonOf({ mime }) }));
}

export function tooLargeReasonOf({ mime, size }: { mime: string; size: number }): string | null {
  if (mime.toLowerCase() === PDF_MIME) {
    if (!isPdfOverCeilingOf({ mime, size })) return null;
    return `PDF of ${size} bytes is over the ${MEDIA_PDF_MAX_BYTES} bytes limit for its text layer`;
  }
  const maxBytes = maxBytesOf({ mime });
  if (maxBytes === null || size <= maxBytes) return null;
  return `${mediaKindOf({ mime })} of ${size} bytes is over the ${maxBytes} bytes limit`;
}

export function backoffMillisecondsOf({ attempts }: { attempts: number }): number {
  return Math.min(MEDIA_JOB_BACKOFF_BASE_MILLISECONDS * 2 ** attempts, MEDIA_JOB_BACKOFF_MAX_MILLISECONDS);
}

export enum MediaExtractionAction {
  Extracted = 'media_extracted',
}

export function pdfBodyTextOf({ markdown }: { markdown: string }): string {
  return markdown
    .replace(PDF_MARKDOWN_TITLE_PATTERN, '')
    .replace(PDF_MARKDOWN_METADATA_PATTERN, '')
    .replace(PDF_MARKDOWN_CONTENTS_HEADING_PATTERN, '')
    .replace(PDF_MARKDOWN_PAGE_HEADING_PATTERN, '');
}

export enum PreparationKind {
  Video = 'video',
  Gif = 'gif',
  SpeechSource = 'speech-source',
  Pdf = 'pdf',
  Archive = 'archive',
  Image = 'image',
  NoRendition = 'no-rendition',
}

export function preparationKindOf({ mime, size }: { mime: string; size: number }): PreparationKind {
  if (mime.startsWith(VIDEO_MIME_PREFIX)) return PreparationKind.Video;
  if (mime === GIF_MIME) return PreparationKind.Gif;
  const isSpeechConverted = SPEECH_CONVERTED_MIMES.includes(mime.toLowerCase());
  const isOversizedAudio = mime.startsWith(AUDIO_MIME_PREFIX) && size > MEDIA_AUDIO_MAX_BYTES;
  if (isSpeechConverted || isOversizedAudio) return PreparationKind.SpeechSource;
  if (mime === PDF_MIME) return PreparationKind.Pdf;
  if (mime === ZIP_MIME) return PreparationKind.Archive;
  const isConvertibleImage = CONVERTIBLE_IMAGE_MIMES.includes(mime);
  const isOversizedImage = mime.startsWith(IMAGE_MIME_PREFIX) && size > MEDIA_IMAGE_MAX_BYTES;
  if (isConvertibleImage || isOversizedImage) return PreparationKind.Image;
  return PreparationKind.NoRendition;
}
