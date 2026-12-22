import { MEDIA_PDF_TEXT_CEILING_BYTES } from '@akasha/core';

export enum MediaMime {
  Mp3 = 'audio/mpeg',
  Png = 'image/png',
  Gif = 'image/gif',
  Jpeg = 'image/jpeg',
  Pdf = 'application/pdf',
  Heic = 'image/heic',
  Heif = 'image/heif',
  Tiff = 'image/tiff',
  Webp = 'image/webp',
  Wav = 'audio/wav',
  Mp4Audio = 'audio/mp4',
  Text = 'text/plain',
  Zip = 'application/zip',
  Ogg = 'audio/ogg',
  Aac = 'audio/aac',
  Opus = 'audio/opus',
  Quicktime = 'video/quicktime',
  Mp4Video = 'video/mp4',
}

export type ImageStep = { maxWidth: number; quality: number };

export const CONVERTIBLE_IMAGE_MIMES: string[] = [MediaMime.Heic, MediaMime.Heif, MediaMime.Tiff];
export const IMAGE_MIME_PREFIX = 'image/';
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
export const SPEECH_CHUNK_SECONDS = 10 * 60;
export const SPEECH_SAMPLE_RATE = 16_000;
export const SPEECH_BITRATE = '32k';
export const SPEECH_CHANNELS = 1;
export const SPEECH_CHUNK_NAME_PATTERN = 'speech-%03d.mp3';
export const VIDEO_MIME_PREFIX = 'video/';
export const AUDIO_MIME_PREFIX = 'audio/';
export const PDF_RENDER_DPI = 150;
export const PDF_TEXT_FILE_NAME = 'text.txt';
export const PDF_TEXT_ENCODING = 'UTF-8';
export const PDF_PAGE_BREAK = '\f';
export const PDF_SINGLE_FILE_FLAG = '-singlefile';
export const PDF_TEXT_STDOUT = '-';
export const PDF_MAX_PAGES = 100;
export const ARCHIVE_MAX_ENTRIES = 1000;
export const ARCHIVE_MAX_UNCOMPRESSED_BYTES = 256 * 1024 * 1024;
export const ARCHIVE_READER_TOOL = 'zip';
export const ARCHIVE_REJECTED_REASON_PREFIX = 'the archive was rejected:';
export const ARCHIVE_TEXT_NAME_PREFIX = 'archive-text';
export const ARCHIVE_TEXT_EXTENSION = '.txt';
export const ARCHIVE_ENTRY_DIRECTORY_PREFIX = 'archive-entry';
export const ARCHIVE_NO_RENDITION_REASON = 'no rendition';
export const ARCHIVE_PASSTHROUGH_MIMES: string[] = [
  MediaMime.Png,
  MediaMime.Jpeg,
  MediaMime.Webp,
  MediaMime.Mp3,
  MediaMime.Wav,
  MediaMime.Mp4Audio,
];
export const ARCHIVE_ENTRY_FILE_NAME = 'entry';
export const ARCHIVE_RENDITION_NAME_PREFIX = 'archive-rendition';
export const ARCHIVE_MEDIA_MIMES: Partial<Record<string, string>> = {
  '.jpg': MediaMime.Jpeg,
  '.jpeg': MediaMime.Jpeg,
  '.png': MediaMime.Png,
  '.webp': MediaMime.Webp,
  '.heic': MediaMime.Heic,
  '.heif': MediaMime.Heif,
  '.tif': MediaMime.Tiff,
  '.tiff': MediaMime.Tiff,
  '.pdf': MediaMime.Pdf,
  '.mp3': MediaMime.Mp3,
  '.wav': MediaMime.Wav,
  '.m4a': MediaMime.Mp4Audio,
  '.opus': MediaMime.Opus,
  '.ogg': MediaMime.Ogg,
  '.mp4': MediaMime.Mp4Video,
  '.mov': MediaMime.Quicktime,
};
export const ARCHIVE_PAGES_NOT_INDEXED_REASON = 'pages not indexed:';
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
export const NO_PAGE_COUNT_REASON = 'no page count';
export const PDF_PAGE_COUNT_PATTERN = /^Pages:\s+(\d+)$/mu;
export const VIDEO_STREAM_SELECTOR = 'v';
export const PDF_PAGE_NAME_PREFIX = 'page';
export const PDF_SCANNED_PAGE_NAME_PREFIX = 'scanned-page';
export const JPEG_NAME = 'converted.jpg';
export const KEYFRAME_INTERVAL_SECONDS = 30;
export const KEYFRAME_END_MARGIN_SECONDS = 1;
export const KEYFRAME_MAX_COUNT = 40;
export const KEYFRAME_MAX_WIDTH = 1280;
export const KEYFRAME_NAME_PREFIX = 'frame';
export const KEYFRAME_NAME_DIGITS = 3;
export const KEYFRAME_QUALITY = 4;
export const SPEECH_NAME_PREFIX = 'speech-';
export const FFPROBE_FLAGS = ['-v', 'error'];
export const VIDEO_DURATION_PROBE_ENTRY = 'stream=duration';
export const STREAM_PROBE_ENTRY = 'stream=index';
export const CSV_VALUE_ONLY = 'csv=p=0';
export const FFMPEG_FLAGS = ['-hide_banner', '-loglevel', 'error', '-y'];
export const SUCCESS_STATUS = 0;
export const COMMAND_TIMEOUT_MILLISECONDS = 10 * 60 * 1000;
export const COMMAND_KILL_GRACE_MILLISECONDS = 1_000;
export const COMMAND_OUTPUT_MAX_BYTES = MEDIA_PDF_TEXT_CEILING_BYTES;
export const COMMAND_TIMED_OUT_REASON = 'timed out';
export const COMMAND_ABORTED_REASON = 'was aborted';
export const COMMAND_STOPPED_BY_SIGNAL_REASON_PREFIX = 'was stopped by';
export const LOCAL_PROTOCOL_FLAGS = ['-protocol_whitelist', 'file'];
export const TRANSPORT_PACKET_BYTES = 188;
export const TRANSPORT_PACKETS_CHECKED = 3;
export const SIGNATURE_READ_BYTES = TRANSPORT_PACKET_BYTES * (TRANSPORT_PACKETS_CHECKED - 1) + 1;
export const MEDIA_TYPE_CHECK_TOOL = 'media type check';
export const MEDIA_TYPE_CHECK_REASON_PREFIX = 'the bytes are not';

export const GIF_MAX_FRAMES = 12;
export const GIF_FRAME_COUNT_PROBE_ENTRY = 'stream=nb_read_frames';
export const GIF_FRAMES_READ_NOTE_SUFFIX = 'frames read';
