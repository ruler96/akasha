import type { ImageStep } from './types/constants.types';

export const IMAGE_STEPS: ImageStep[] = [
  { maxWidth: 6000, quality: 90 },
  { maxWidth: 4096, quality: 85 },
  { maxWidth: 3072, quality: 80 },
  { maxWidth: 2048, quality: 75 },
  { maxWidth: 1536, quality: 70 },
  { maxWidth: 1024, quality: 60 },
];
export const PIXEL_WIDTH_PATTERN = /pixelWidth:\s*(\d+)/;
export const IMAGE_SIZE_PATTERN = /^(\d+) (\d+)/;
export const BAND_NAME_PREFIX = 'band-';
export const BAND_NAME_DIGITS = 2;
export const BAND_IDENTIFY_FORMAT = '%w %h';
export const VIDEO_MIME_PREFIX = 'video/';
export const PDF_TEXT_FILE_NAME = 'text.txt';
export const PDF_TEXT_READ_ENCODING = 'utf8';
export const PDF_PAGE_BREAK = '\f';
export const PDF_TEXT_PART_NAME_PREFIX = 'text-part';
export const ARCHIVE_MAX_ENTRIES = 1000;
export const ARCHIVE_MAX_UNCOMPRESSED_BYTES = 256 * 1024 * 1024;
export const ARCHIVE_READER_TOOL = 'zip';
export const ARCHIVE_REJECTED_REASON_PREFIX = 'the archive was rejected:';
export const ARCHIVE_ENTRY_NAME_PREFIX = 'archive-entry';
export const ARCHIVE_NOT_INDEXED_NOTE_PREFIX = 'archive entries not indexed:';
export const PDF_BATCH_PAGES = 100;
export const PDF_RENDERED_PAGE_NUMBER_PATTERN = /-(\d+)\.png$/u;
export const PDF_FIRST_PAGE = 1;
export const MEDIA_TOOL_DIAGNOSTIC_LINE_COUNT = 3;
export const COMMAND_ERROR_OUTPUT_MAX_BYTES = 8_192;
export const MEDIA_TOOL_DIAGNOSTIC_MAX_CHARACTERS = 300;
export const NO_AUDIO_STREAM_REASON = 'no audio stream';
export const NO_AUDIO_OR_VIDEO_STREAM_REASON = 'no audio or video stream';
export const NO_PAGES_RENDERED_REASON = 'no pages rendered';
export const NO_IMAGE_SIZE_FITS_REASON = 'no size fits the image limit';
export const NO_PAGE_COUNT_REASON = 'no page count';
export const PDF_PAGE_COUNT_PATTERN = /^Pages:\s+(\d+)$/mu;
export const PDF_PAGE_NAME_PREFIX = 'page';
export const PDF_SCANNED_PAGE_NAME_PREFIX = 'scanned-page';
export const JPEG_NAME = 'converted.jpg';
export const KEYFRAME_NAME_PREFIX = 'frame';
export const KEYFRAME_NAME_DIGITS = 3;
export const SPEECH_NAME_PREFIX = 'speech-';
export const SUCCESS_STATUS = 0;
export const COMMAND_TIMEOUT_MILLISECONDS = 10 * 60 * 1000;
export const COMMAND_KILL_GRACE_MILLISECONDS = 1_000;
export const TRANSPORT_PACKET_BYTES = 188;
export const TRANSPORT_PACKETS_CHECKED = 3;
export const SIGNATURE_READ_BYTES = TRANSPORT_PACKET_BYTES * (TRANSPORT_PACKETS_CHECKED - 1) + 1;
export const MEDIA_TYPE_CHECK_TOOL = 'media type check';
export const MEDIA_TYPE_CHECK_REASON_PREFIX = 'the bytes are not';

export const GIF_MAX_FRAMES = 12;
export const GIF_FRAMES_READ_NOTE_SUFFIX = 'frames read';

export enum RenditionStepKind {
  SpeechChunks = 'speech-chunks',
  Keyframe = 'keyframe',
  GifFrames = 'gif-frames',
  PdfPages = 'pdf-pages',
  PdfText = 'pdf-text',
  ScannedPage = 'scanned-page',
}

export enum ProbeKind {
  Audio = 'audio',
  Video = 'video',
  DurationSeconds = 'duration-seconds',
  GifFrameCount = 'gif-frame-count',
  PdfPageCount = 'pdf-page-count',
}

export enum RefusalKind {
  NoAudioOrVideo = 'no-audio-or-video',
  NoAudio = 'no-audio',
  NoPagesRendered = 'no-pages-rendered',
  NoTextPagesRendered = 'no-text-pages-rendered',
  TextOverCeiling = 'text-over-ceiling',
  NoImageSizeFits = 'no-image-size-fits',
}

export enum ArchiveSkipReason {
  UnsafePath = 'unsafe_path',
  Symlink = 'symlink',
  UnsupportedMethod = 'unsupported_method',
  CorruptEntry = 'corrupt_entry',
  UnsupportedType = 'unsupported_type',
}
